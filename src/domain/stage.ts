import type { RawCheck, RawIssue, RawPull, RawRun, RawStep, RepoData } from "../github/types";
import { agentBranch, isClaude, isCodingWorkflow, pullAgent, workflowAgent } from "./agent";
import { knownNames, launchedBy, toPerson } from "./attribution";
import { lastWorkAt } from "./lastWork";
import type { Agent, Check, Item, Progress, Project, Stage } from "./model";

const DAY = 24 * 60 * 60 * 1000;
/** A run that waits this long for a runner gets a warning. Under it, the wait is a normal pickup. */
const STUCK_QUEUED_MS = 2 * 60_000;
const STAGE_ORDER: Stage[] = ["attention", "coding", "review", "queued", "merged", "backlog"];

const hasLabel = (issue: RawIssue, name: string) => issue.labels.nodes.some((l) => l.name === name);
const isRecent = (at: string | null, now: number) => at !== null && now - Date.parse(at) < DAY;

/** Claude's coding workflow, not its review or auto-merge ones. Skipped runs are comments that did not call Claude. */
const isCodingRun = (run: RawRun) => isCodingWorkflow(run.name) && run.conclusion !== "skipped";

const FAILURES = ["failure", "timed_out", "startup_failure", "cancelled"];
const isFailed = (run: RawRun) => run.status === "completed" && FAILURES.includes(run.conclusion ?? "");

const newestFirst = (runs: RawRun[]) =>
  [...runs].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

/** Claude's last run on each open issue in progress, when it failed: the only runs whose jobs are worth a request. */
export function failedRuns(data: RepoData): RawRun[] {
  const codingRuns = newestFirst(data.runs).filter(isCodingRun);
  const last = data.openIssues
    .filter((issue) => hasLabel(issue, "in-progress"))
    .flatMap((issue) => codingRuns.find((r) => r.display_title === issue.title) ?? []);
  return [...new Set(last)].filter(isFailed);
}

/** Issues a pull request belongs to. GitHub only links them when the PR targets the default branch. */
export function linkedIssues(pull: RawPull): number[] {
  const numbers = new Set(pull.closingIssuesReferences.nodes.map((n) => n.number));
  const named = agentBranch(pull.headRefName)?.issue;
  if (named) numbers.add(named);
  for (const match of pull.body.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)/gi)) {
    numbers.add(Number(match[1]));
  }
  return [...numbers];
}

export function readProgress(body: string): Progress | null {
  const steps = [...body.matchAll(/^\s*[-*] \[([ xX])\] (.+)$/gm)];
  if (steps.length === 0) return null;
  const next = steps.find((s) => s[1] === " ");
  return {
    done: steps.filter((s) => s[1] !== " ").length,
    total: steps.length,
    current: next?.[2] ? plain(next[2]) : null,
  };
}

const plain = (markdown: string) =>
  markdown
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

function readCheck(raw: RawCheck): Check {
  if (raw.__typename === "StatusContext") {
    const state = raw.state === "SUCCESS" ? "passed" : raw.state === "PENDING" ? "running" : "failed";
    return { name: raw.context, state, url: raw.targetUrl };
  }
  const ok = ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(raw.conclusion ?? "");
  return {
    name: raw.name,
    state: raw.status !== "COMPLETED" ? "running" : ok ? "passed" : "failed",
    url: raw.detailsUrl,
  };
}

type State = Pick<Item, "stage" | "status" | "detail" | "since"> & { broken?: boolean; runUrl?: string };

/** When the run was queued. A rerun keeps its old `created_at` and would look stuck at once: only `run_started_at` moves. */
const queuedAt = (run: RawRun) => run.run_started_at ?? run.created_at;

/** Whatever the workflow: `Next issue` and `CI` wait for a runner like `Claude Code` does. */
const isStuck = (run: RawRun, now: number) =>
  run.status === "queued" && now - Date.parse(queuedAt(run)) >= STUCK_QUEUED_MS;

/**
 * The warning for a stuck run. It replaces every other state of a task, except, most important first:
 * 1. Claude already at work on it, in a run that did get a runner.
 * 2. "Blocked", a question only Clément can answer. A `Claude Code` run after it means that he did.
 * 3. A failed check or a merge conflict on its pull request, which a runner would not fix.
 */
const stuckState = (run: RawRun): State => ({
  stage: "attention",
  status: "Waiting for runner",
  detail: `${run.name} still queued`,
  since: queuedAt(run),
  broken: true,
  runUrl: run.html_url,
});

const names = (checks: Check[]) => checks.map((c) => c.name).join(", ");

function pullState(pull: RawPull, checks: Check[], run: RawRun | undefined): State {
  const at = (stage: Stage, status: string, detail: string | null = null, since = pull.updatedAt): State => ({
    stage,
    status,
    detail,
    since,
  });
  if (run && run.status !== "completed") {
    return at("coding", "Fixing the PR", null, run.run_started_at ?? run.created_at);
  }
  if (pull.isDraft) {
    return agentBranch(pull.headRefName) ? at("attention", "Draft, waiting for you") : at("review", "Draft");
  }
  const failed = checks.filter((c) => c.state === "failed");
  if (failed.length > 0) return { ...at("attention", "Checks failed", names(failed)), broken: true };
  if (pull.mergeable === "CONFLICTING") {
    return { ...at("attention", "Merge conflict", `with ${pull.baseRefName}`), broken: true };
  }
  const running = checks.filter((c) => c.state === "running");
  if (running.length > 0) return at("review", "Checks running", names(running));
  const open = (pull.reviewThreads?.nodes ?? []).filter((t) => !t.isResolved && !t.isOutdated).length;
  if (open > 0) return at("review", "Review comments", `${open} to address`);
  return at("review", "Ready to merge", `into ${pull.baseRefName}`);
}

const claudeComments = (issue: RawIssue) =>
  (issue.comments?.nodes ?? []).filter((c) => isClaude(c.author?.login));

/**
 * Does Claude's last comment since the run started report a limit? The action writes its error above a `---` line.
 * Under it, or next to a checklist, are Claude's own words, which can talk about a limit that was never reached.
 */
function reportsLimit(issue: RawIssue, run: RawRun): boolean {
  const last = claudeComments(issue).at(-1);
  if (!last || Date.parse(last.createdAt) < Date.parse(queuedAt(run))) return false;
  const [report = ""] = last.body.split(/^---\s*$/m);
  return /\b(usage|rate)[ _]limit|\bcredit balance/i.test(report) && readProgress(report) === null;
}

/** The warning for a failed run. It only says what GitHub or the action reported, and never guesses a cause. */
function failedState(run: RawRun, issue: RawIssue): State {
  const at = (status: string, detail: string): State => ({
    stage: "attention",
    status,
    detail,
    since: run.updated_at,
    broken: true,
    runUrl: run.html_url,
  });
  // A rerun keeps the id of the run, so the jobs in memory can be those of an earlier try.
  const jobs = (run.jobs ?? []).filter((j) => j.run_attempt === run.run_attempt);

  if (run.conclusion === "timed_out") {
    const stopped = (s: RawStep) =>
      s.status === "in_progress" || s.conclusion === "timed_out" || s.conclusion === "cancelled";
    const step = jobs.flatMap((j) => j.steps ?? []).find(stopped);
    return at("Run timed out", step ? `Timed out at "${step.name}"` : "Timed out");
  }
  if (run.conclusion === "cancelled") return at("Run cancelled", "Cancelled");
  if (run.conclusion === "startup_failure") return at("Run failed", "Workflow failed to start");

  const job = jobs.find((j) => j.conclusion === "failure");
  const steps = job?.steps ?? [];
  if (job && (steps.length === 0 || steps.some((s) => s.status === "in_progress"))) {
    return at("Run failed", "Runner disconnected");
  }
  if (reportsLimit(issue, run)) return at("Run failed", "Usage limit reached");
  const step = steps.find((s) => s.conclusion === "failure");
  return at("Run failed", step ? `Failed at "${step.name}"` : "Check run logs");
}

function issueState(issue: RawIssue, run: RawRun | undefined): State {
  if (run && run.status !== "completed") {
    const status = run.status === "in_progress" ? "Coding" : "Starting";
    return { stage: "coding", status, detail: null, since: run.run_started_at ?? run.created_at };
  }
  const since = issue.updatedAt;
  if (hasLabel(issue, "in-progress")) {
    if (run && isFailed(run)) return failedState(run, issue);
    return { stage: "coding", status: "In progress", detail: null, since };
  }
  if (hasLabel(issue, "ready")) return { stage: "queued", status: "Queued", detail: null, since };
  return { stage: "backlog", status: "Not started", detail: null, since };
}

function blockedReason(issue: RawIssue): string | null {
  const last = issue.comments?.nodes.at(-1);
  const text = last ? plain(last.body) : "";
  return text.length > 140 ? `${text.slice(0, 139).trimEnd()}…` : text || null;
}

/**
 * Is there work on an open issue that its merged pull request did not finish? `run` is Claude's last run on the issue.
 * A merge leaves the "in-progress" label, so that one says nothing. "ready" does: the queue will start the issue again.
 * "blocked" only counts with a comment after the merge, because merging can be the answer to an older question.
 */
function isReopened(issue: RawIssue, run: RawRun | undefined, mergedAt: string): boolean {
  const afterMerge = (at: string) => Date.parse(at) > Date.parse(mergedAt);
  if (run && (run.status !== "completed" || afterMerge(queuedAt(run)))) return true;
  if (hasLabel(issue, "ready")) return true;
  return hasLabel(issue, "blocked") && (issue.comments?.nodes ?? []).some((c) => afterMerge(c.createdAt));
}

/** `viewer` is the login of who uses the app, and null until GitHub told it. */
export function buildProject(data: RepoData, now: number, viewer: string | null = null): Project {
  const runs = newestFirst(data.runs);
  const codingRuns = runs.filter(isCodingRun);
  const stuckRuns = runs.filter((r) => isStuck(r, now));

  /** The runs of a task: Claude's last one on the issue, its `live` one, and the newest `stuck` one of any workflow. */
  const runsOf = (pull: RawPull | undefined, issue?: RawIssue) => {
    // Runs started by a comment carry the title of the issue or pull request, not its number.
    const onIssue = (r: RawRun) => r.display_title === issue?.title;
    const onPull = (r: RawRun) =>
      pull !== undefined && (r.display_title === pull.title || r.head_branch === pull.headRefName);
    const onTask = (r: RawRun) => onPull(r) || onIssue(r);
    const issueRun = codingRuns.find(onIssue);
    const working = codingRuns.find((r) => onTask(r) && r.status === "in_progress");
    const live = working ?? [codingRuns.find(onPull), issueRun].find((r) => r && r.status !== "completed");
    return { issueRun, live, stuck: working ? undefined : stuckRuns.find(onTask) };
  };

  const checksOf = (pull: RawPull) =>
    (pull.commits?.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? [])
      .map(readCheck)
      .filter((c) => c.name !== "auto-merge");

  const started = workflowAgent(data.workflow);
  // Only the workflow knows the effort, wherever the rest of the agent comes from.
  const withEffort = (agent: Agent | null): Agent | null =>
    agent?.name === started.name ? { ...agent, effort: started.effort } : agent;

  const names = knownNames(data);
  /** Who launched a task: with its live run, or else with the last one on the issue. */
  const personOn = (pull: RawPull | undefined, issue?: RawIssue) => {
    const { live, issueRun } = runsOf(pull, issue);
    const triggeringActor = (live ?? issueRun)?.triggering_actor;
    const events = (issue?.comments?.nodes ?? []).map(({ author, ...comment }) => ({
      actor: author,
      ...comment,
    }));
    return toPerson(launchedBy({ triggeringActor, events, pull }), viewer, names);
  };

  const claimed = new Set<number>();
  const linkedTo = (issue: RawIssue, pulls: RawPull[]) =>
    pulls.filter((p) => linkedIssues(p).includes(issue.number)).sort((a, b) => b.number - a.number);
  const pullFor = (issue: RawIssue, pulls: RawPull[]) => {
    const linked = linkedTo(issue, pulls);
    for (const p of linked) claimed.add(p.number);
    return linked[0];
  };

  const base = (source: RawIssue | RawPull) => ({
    key: `${data.repo}#${source.number}`,
    repo: data.repo,
    number: source.number,
    title: source.title,
    url: source.url,
    broken: false,
    agent: null as Item["agent"],
    progress: null,
    checks: [] as Check[],
    pull: null as Item["pull"],
    runUrl: null as string | null,
  });

  /** Merged work, under the number and title of its issue when it has one. */
  const mergedItem = (issue: RawIssue | undefined, pull: RawPull, since: string): Item => ({
    ...base(issue ?? pull),
    stage: "merged",
    status: "Merged",
    detail: `into ${pull.baseRefName}`,
    since,
    agent: withEffort(pullAgent(pull)),
    person: personOn(pull, issue),
    pull: { number: pull.number, url: pull.url },
  });

  const items: Item[] = [];
  const mergedPulls = data.closedPulls.filter((p) => p.mergedAt !== null);

  for (const issue of data.openIssues) {
    const pull = pullFor(issue, data.openPulls);
    const { issueRun, live, stuck } = runsOf(pull, issue);
    // After a merge into another branch than the default one, the issue stays open until a workflow closes it.
    const merged = pull ? [] : linkedTo(issue, mergedPulls);
    const [newest] = merged;
    if (newest?.mergedAt && !isReopened(issue, live ?? issueRun, newest.mergedAt)) {
      for (const p of merged) claimed.add(p.number);
      if (isRecent(newest.mergedAt, now)) items.push(mergedItem(issue, newest, newest.mergedAt));
      continue;
    }
    const checks = pull ? checksOf(pull) : [];
    const running = stuck ? undefined : live;
    let usual = pull ? pullState(pull, checks, running) : issueState(issue, live ?? issueRun);
    const blocked = hasLabel(issue, "blocked") && !live;
    if (blocked) {
      usual = {
        stage: "attention",
        status: "Blocked",
        detail: blockedReason(issue),
        since: issue.updatedAt,
      };
    }
    const state = stuck && !blocked && !(pull && usual.broken) ? stuckState(stuck) : usual;
    const last = claudeComments(issue).at(-1);
    items.push({
      ...base(issue),
      runUrl: running?.html_url ?? null,
      ...state,
      // A run or a comment is Claude's, even before there is a commit to sign. Not in the queue, stuck or not.
      agent: withEffort(
        (pull && pullAgent(pull)) ?? ((issueRun || last) && usual.stage !== "queued" ? started : null),
      ),
      person: personOn(pull, issue),
      progress: state.stage === "coding" && !pull && last ? readProgress(last.body) : null,
      checks,
      pull: pull ? { number: pull.number, url: pull.url } : null,
    });
  }

  for (const issue of data.closedIssues) {
    const pull = pullFor(issue, data.closedPulls);
    if (!isRecent(issue.closedAt, now)) continue;
    const since = issue.closedAt ?? issue.updatedAt;
    items.push(
      pull?.mergedAt
        ? mergedItem(issue, pull, since)
        : { ...base(issue), stage: "merged", status: "Closed", detail: null, since },
    );
  }

  for (const pull of [...data.openPulls, ...data.closedPulls]) {
    if (claimed.has(pull.number)) continue;
    const self = { number: pull.number, url: pull.url };
    if (pull.state === "OPEN") {
      const checks = checksOf(pull);
      const { live, stuck } = runsOf(pull);
      const running = stuck ? undefined : live;
      const usual = pullState(pull, checks, running);
      items.push({
        ...base(pull),
        runUrl: running?.html_url ?? null,
        ...(stuck && !usual.broken ? stuckState(stuck) : usual),
        agent: withEffort(pullAgent(pull) ?? (live ? started : null)),
        person: personOn(pull),
        checks,
        pull: self,
      });
    } else if (pull.mergedAt && isRecent(pull.mergedAt, now)) {
      items.push(mergedItem(undefined, pull, pull.mergedAt));
    }
  }

  // The queue takes the lowest issue number first.
  const queued = items.filter((i) => i.stage === "queued").sort((a, b) => a.number - b.number);
  queued.forEach((item, index) => {
    item.status = index === 0 ? "Next" : `Queued, ${index + 1} in line`;
  });

  items.sort((a, b) => {
    const byStage = STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage);
    if (byStage !== 0) return byStage;
    if (a.stage === "queued") return a.number - b.number;
    return Date.parse(b.since) - Date.parse(a.since);
  });

  return {
    repo: data.repo,
    name: data.repo.split("/")[1] ?? data.repo,
    url: data.url,
    items: items.filter((i) => i.stage !== "backlog"),
    backlog: items.filter((i) => i.stage === "backlog").length,
    lastWorkAt: lastWorkAt(data),
  };
}

/** What each project is called on screen, by repo: its name, with the owner only when another owner's has the same. */
export function projectLabels(projects: Project[]): Map<string, string> {
  const sameName = (a: Project, b: Project) => a.name.toLowerCase() === b.name.toLowerCase();
  return new Map(
    projects.map((p) => {
      const shared = projects.some((other) => other.repo !== p.repo && sameName(other, p));
      return [p.repo, shared ? p.repo : p.name];
    }),
  );
}

const URGENCY: Stage[] = ["attention", "coding", "review", "queued", "merged"];

/** The one state that sums a project up, for the bar. */
export const leadStage = (project: Project): Stage | null =>
  URGENCY.find((s) => project.items.some((i) => i.stage === s)) ?? null;

/** Projects with something to look at first, then by most recent movement. */
export function sortProjects(projects: Project[]): Project[] {
  const rank = (p: Project) => {
    const lead = leadStage(p);
    return lead ? URGENCY.indexOf(lead) : URGENCY.length;
  };
  return [...projects].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
