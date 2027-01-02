import type { RawActor, RawCheck, RawIssue, RawPull, RawRun, RawStep, RepoData } from "../github/types";
import { commentAgent, commitSession, isClaude, isCodingWorkflow, pullAgent, workflowAgent } from "./agent";
import {
  branchIssue,
  isOnHead,
  isOwnWork,
  knownNames,
  launchedBy,
  nameInside,
  pullCommits,
  queuedBy,
  toPerson,
  withoutNoise,
} from "./attribution";
import { lastWorkAt } from "./lastWork";
import type { Agent, Check, Item, Progress, Project, Stage } from "./model";
import { canOverlap, isSharedBranch, pullFiles, withOverlaps } from "./overlap";
import { handCommits, sessionCommits, sessionItems, workBranches } from "./sessions";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** A run that waits this long for a runner is stuck. Under it, the wait is a normal pickup. */
const STUCK_QUEUED_MS = 2 * 60_000;
/** So is a task being coded where nothing moves for this long. A review can take longer: it waits for people. */
const STUCK_NO_PROGRESS_MS = 2 * HOUR;
/** And a draft pull request this old. */
const STUCK_DRAFT_MS = 3 * DAY;
const STAGE_ORDER: Stage[] = ["coding", "review", "queued", "merged", "backlog"];

const hasLabel = (issue: RawIssue, name: string) => (issue.labels?.nodes ?? []).some((l) => l.name === name);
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

/** The commits whose files are worth a request: those of the sessions, when someone else has work under way too. */
export const sharedCommits = (data: RepoData, now: number): string[] =>
  canOverlap(buildProject(data, now).items) ? sessionCommits(withoutNoise(data), now) : [];

/** The issues of its `repo` that a pull request closes. GitHub only links them when it targets the default branch. */
export function linkedIssues(pull: RawPull, repo: string): number[] {
  const references = pull.closingIssuesReferences?.nodes ?? [];
  const numbers = new Set(references.filter((n) => n.repository.nameWithOwner === repo).map((n) => n.number));
  const named = branchIssue(pull, repo);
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

/** Stuck when it has a `stuckReason`. */
type State = Pick<Item, "stage" | "status" | "detail" | "since"> & { stuckReason?: string; runUrl?: string };

/** When the run was queued. A rerun keeps its old `created_at` and would look stuck at once: only `run_started_at` moves. */
const queuedAt = (run: RawRun) => run.run_started_at ?? run.created_at;

/** Whatever the workflow: `Next issue` and `CI` wait for a runner like `Claude Code` does. */
const isStuck = (run: RawRun, now: number) =>
  run.status === "queued" && now - Date.parse(queuedAt(run)) >= STUCK_QUEUED_MS;

/** The stage of a task that does not move: where its work is. Even a queued one, once a run is there for it. */
const stoppedStage = (pull: RawPull | undefined): Stage => (pull ? "review" : "coding");

/**
 * A task whose run waits for a runner. It replaces every other state of the task, except, most important first:
 * 1. Claude already at work on it, in a run that did get a runner.
 * 2. "Blocked", a question only Clément can answer. A `Claude Code` run after it means that he did.
 * 3. A failed check or a merge conflict on its pull request, which a runner would not fix.
 */
const waitingState = (run: RawRun, pull: RawPull | undefined): State => ({
  stage: stoppedStage(pull),
  status: "Waiting for runner",
  detail: `${run.name} still queued`,
  stuckReason: "waiting for runner",
  since: queuedAt(run),
  runUrl: run.html_url,
});

/** What time alone makes stuck, in the words of the line. `movedAt` is the last sign of work on the task. */
function staleReason(stage: Stage, pull: RawPull | undefined, movedAt: number, now: number): string | null {
  const quiet = now - movedAt;
  if (stage === "coding" && quiet >= STUCK_NO_PROGRESS_MS) {
    const hours = Math.floor(quiet / HOUR);
    return `no progress for ${hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`}`;
  }
  const age = pull?.isDraft ? now - Date.parse(pull.createdAt) : 0;
  return stage === "review" && age >= STUCK_DRAFT_MS ? `draft for ${Math.floor(age / DAY)} days` : null;
}

const names = (checks: Check[]) => checks.map((c) => c.name).join(", ");

/** `queuer` is who put it in the merge queue, when GitHub names someone. */
function pullState(
  pull: RawPull,
  checks: Check[],
  run: RawRun | undefined,
  queuer: string | undefined,
): State {
  const at = (stage: Stage, status: string, detail: string | null = null, since = pull.updatedAt): State => ({
    stage,
    status,
    detail,
    since,
  });
  if (run && run.status !== "completed") {
    return at("coding", "Fixing the PR", null, run.run_started_at ?? run.created_at);
  }
  if (pull.isDraft) return at("review", "Draft");
  // GitHub only takes it there once it can be merged, so a check that failed is not one that it waits for.
  if (pull.mergeQueueEntry) {
    const detail = queuer ? `queued by ${queuer}` : null;
    return at("review", "In merge queue", detail, pull.mergeQueueEntry.enqueuedAt);
  }
  const failed = checks.filter((c) => c.state === "failed");
  if (failed.length > 0) {
    // A line cuts a long list, and with it the word that matters. Its tooltip has all the names.
    const stuckReason = failed.length === 1 ? `${names(failed)} failed` : `${failed.length} checks failed`;
    return { ...at("review", "Checks failed", names(failed)), stuckReason };
  }
  if (pull.mergeable === "CONFLICTING") {
    return { ...at("review", "Merge conflict", `with ${pull.baseRefName}`), stuckReason: "merge conflict" };
  }
  const running = checks.filter((c) => c.state === "running");
  if (running.length > 0) return at("review", "Checks running", names(running));
  const open = (pull.reviewThreads?.nodes ?? []).filter((t) => !t.isResolved && !t.isOutdated).length;
  if (open > 0) return at("review", `${open} review ${open === 1 ? "comment" : "comments"}`);
  return at("review", "In review", `into ${pull.baseRefName}`);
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

/** A task whose run failed. It only says what GitHub or the action reported, and never guesses a cause. */
function failedState(run: RawRun, issue: RawIssue): State {
  const at = (status: string, detail: string, stuckReason = detail): State => ({
    stage: "coding",
    status,
    detail,
    stuckReason: stuckReason.charAt(0).toLowerCase() + stuckReason.slice(1),
    since: run.updated_at,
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
  if (run.conclusion === "cancelled") return at("Run cancelled", "Cancelled", "run cancelled");
  if (run.conclusion === "startup_failure") return at("Run failed", "Workflow failed to start");

  const job = jobs.find((j) => j.conclusion === "failure");
  const steps = job?.steps ?? [];
  if (job && (steps.length === 0 || steps.some((s) => s.status === "in_progress"))) {
    return at("Run failed", "Runner disconnected");
  }
  if (reportsLimit(issue, run)) return at("Run failed", "Usage limit reached");
  const step = steps.find((s) => s.conclusion === "failure");
  return step
    ? at("Run failed", `Failed at "${step.name}"`)
    : at("Run failed", "Check run logs", "run failed");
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

/** The queue takes the lowest issue number first. */
const byNumber = (a: Item, b: Item) => (a.number ?? 0) - (b.number ?? 0);

/** The order of the lines of a project: by stage, then the latest first. */
export function byStage(a: Item, b: Item): number {
  const stages = STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage);
  if (stages !== 0) return stages;
  if (a.stage === "queued") return byNumber(a, b);
  return Date.parse(b.since) - Date.parse(a.since);
}

/** `viewer` is the login of who uses the app, and null until GitHub told it. */
export function buildProject(fetched: RepoData, now: number, viewer: string | null = null): Project {
  const data = withoutNoise(fetched);
  const runs = newestFirst(data.runs);
  const codingRuns = runs.filter(isCodingRun);
  const stuckRuns = runs.filter((r) => isStuck(r, now));

  /** The runs of a task: Claude's last one on the issue, its `live` one, and the newest `stuck` one of any workflow. */
  const runsOf = (pull: RawPull | undefined, issue?: RawIssue) => {
    // Runs started by a comment carry the title of the issue or pull request, not its number.
    const onIssue = (r: RawRun) => r.display_title === issue?.title;
    const onPull = (r: RawRun) => pull !== undefined && (r.display_title === pull.title || isOnHead(r, pull));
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
  const named = (actor: RawActor | null) => toPerson(actor, viewer, names);
  const queuer = (pull: RawPull) => queuedBy(pull, fetched.runs);
  const stateOf = (pull: RawPull, run: RawRun | undefined) => {
    const person = named(queuer(pull));
    return pullState(pull, checksOf(pull), run, person ? nameInside(person) : undefined);
  };
  /** Who launched a task: with its live run, or else with what last happened on the issue. */
  const personOn = (pull: RawPull | undefined, issue?: RawIssue) => {
    const { live, issueRun } = runsOf(pull, issue);
    const source = pull && isOwnWork(pull, data.repo) ? undefined : issue;
    const triggeringActor = (live ?? (source && issueRun))?.triggering_actor;
    const events = [
      ...(source?.labelEvents?.nodes ?? []).map((e) => ({ ...e, label: e.label.name })),
      ...(source?.comments?.nodes ?? []).map(({ author, ...comment }) => ({ actor: author, ...comment })),
    ];
    return named(launchedBy({ triggeringActor, events, pull, queuedBy: pull && queuer(pull) }));
  };

  const claimed = new Set<number>();
  const linkedTo = (issue: RawIssue, pulls: RawPull[]) =>
    pulls
      .filter((p) => linkedIssues(p, data.repo).includes(issue.number))
      .sort((a, b) => b.number - a.number);
  const pullFor = (issue: RawIssue, pulls: RawPull[]) => {
    const linked = linkedTo(issue, pulls);
    for (const p of linked) claimed.add(p.number);
    return linked[0];
  };

  const base = (source: RawIssue | RawPull, pull?: RawPull) => ({
    key: `${data.repo}#${source.number}`,
    repo: data.repo,
    number: source.number,
    title: source.title,
    url: source.url,
    stuck: false,
    stuckReason: null as string | null,
    stale: false,
    agent: null as Item["agent"],
    progress: null,
    pull: pull ? { number: pull.number, url: pull.url } : null,
    ref: pull ? `PR #${pull.number}` : `#${source.number}`,
    runUrl: null as string | null,
    ...(pull && {
      pullTitle: pull.title,
      files: new Set(pullFiles(pull, data)),
      sessions: pullCommits(pull).flatMap((c) => commitSession(c.message) ?? []),
      // A branch of a fork is not the one with the same name here.
      ...(pull.headRepository?.nameWithOwner === data.repo &&
        !isSharedBranch(pull, data) && { branch: pull.headRefName }),
    }),
  });

  /** What the state of a task puts on its line, once the time had its say. `moves` are the last signs of work. */
  const shown = (state: State, pull: RawPull | undefined, moves: (string | null | undefined)[]) => {
    const movedAt = Math.max(...moves.flatMap((at) => (at ? [Date.parse(at)] : [])));
    const late = state.stuckReason ? null : staleReason(state.stage, pull, movedAt, now);
    const stuckReason = state.stuckReason ?? late;
    return { ...state, stuck: stuckReason !== null, stuckReason, stale: late !== null };
  };

  /** Merged work, under the number and title of its issue when it has one. */
  const mergedItem = (issue: RawIssue | undefined, pull: RawPull, since: string): Item => ({
    ...base(issue ?? pull, pull),
    stage: "merged",
    status: "Merged",
    detail: `into ${pull.baseRefName}`,
    since,
    agent: withEffort(pullAgent(pull)),
    person: personOn(pull, issue),
  });

  const items: Item[] = sessionItems(data, now, named);
  const mergedPulls = data.closedPulls.filter((p) => p.mergedAt !== null);

  for (const issue of data.openIssues) {
    const pull = pullFor(issue, data.openPulls);
    const { issueRun, live, stuck } = runsOf(pull, issue);
    const lastRun = live ?? issueRun;
    // After a merge into another branch than the default one, the issue stays open until a workflow closes it.
    const merged = pull ? [] : linkedTo(issue, mergedPulls);
    const [newest] = merged;
    if (newest?.mergedAt && !isReopened(issue, lastRun, newest.mergedAt)) {
      for (const p of merged) claimed.add(p.number);
      if (isRecent(newest.mergedAt, now)) items.push(mergedItem(issue, newest, newest.mergedAt));
      continue;
    }
    const running = stuck ? undefined : live;
    let usual = pull ? stateOf(pull, running) : issueState(issue, lastRun);
    const blocked = hasLabel(issue, "blocked") && !live;
    if (blocked) {
      usual = {
        stage: stoppedStage(pull),
        status: "Blocked",
        detail: blockedReason(issue),
        stuckReason: "blocked",
        since: issue.updatedAt,
      };
    }
    const state = stuck && !blocked && !(pull && usual.stuckReason) ? waitingState(stuck, pull) : usual;
    const last = claudeComments(issue).at(-1);
    // A run or a comment is Claude's, even before there is a commit to sign. Any other AI only leaves a comment.
    const atWork = issueRun || last ? started : pull ? null : commentAgent(issue.comments?.nodes ?? []);
    const moves = [state.since, issue.updatedAt, last?.updatedAt, lastRun?.updated_at, pull?.updatedAt];
    items.push({
      ...base(issue, pull),
      runUrl: running?.html_url ?? null,
      ...shown(state, pull, moves),
      // Nobody is at work in the queue, stuck or not.
      agent: withEffort((pull && pullAgent(pull)) ?? (usual.stage !== "queued" ? atWork : null)),
      person: personOn(pull, issue),
      progress: state.stage === "coding" && !pull && last ? readProgress(last.body) : null,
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
    if (pull.state === "OPEN") {
      const { live, stuck } = runsOf(pull);
      const running = stuck ? undefined : live;
      const usual = stateOf(pull, running);
      const state = stuck && !usual.stuckReason ? waitingState(stuck, pull) : usual;
      items.push({
        ...base(pull, pull),
        runUrl: running?.html_url ?? null,
        ...shown(state, pull, [state.since, pull.updatedAt, live?.updated_at]),
        agent: withEffort(pullAgent(pull) ?? (live ? started : null)),
        person: personOn(pull),
      });
    } else if (pull.mergedAt && isRecent(pull.mergedAt, now)) {
      items.push(mergedItem(undefined, pull, pull.mergedAt));
    }
  }

  const queued = items.filter((i) => i.stage === "queued").sort(byNumber);
  queued.forEach((item, index) => {
    item.status = index === 0 ? "Next" : `Queued, ${index + 1} in line`;
  });

  items.sort(byStage);

  return {
    repo: data.repo,
    targets: [
      ...new Set([
        ...workBranches(data).reverse(),
        ...data.openPulls.map((p) => p.baseRefName),
        ...data.closedPulls.map((p) => p.baseRefName),
      ]),
    ],
    name: data.repo.split("/")[1] ?? data.repo,
    url: data.url,
    items: withOverlaps(items.filter((i) => i.stage !== "backlog")),
    backlog: items.filter((i) => i.stage === "backlog").length,
    handCommits: handCommits(data, now, named),
    lastWorkAt: lastWorkAt(data),
    pushedAt: data.pushedAt,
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

/** What is being coded comes first, then reviews, the queue, finished work and the quiet projects. */
export function sortProjects(projects: Project[]): Project[] {
  const rank = (p: Project) =>
    Math.min(STAGE_ORDER.length, ...p.items.map((i) => STAGE_ORDER.indexOf(i.stage)));
  return [...projects].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
