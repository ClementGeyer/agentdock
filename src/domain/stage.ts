import type { RawCheck, RawIssue, RawPull, RawRun, RepoData } from "../github/types";
import { pullAgent, workflowAgent } from "./agent";
import { lastWorkAt } from "./lastWork";
import type { Agent, Check, Item, Progress, Project, Stage } from "./model";

const DAY = 24 * 60 * 60 * 1000;
const STAGE_ORDER: Stage[] = ["attention", "coding", "review", "queued", "merged", "backlog"];

const hasLabel = (issue: RawIssue, name: string) => issue.labels.nodes.some((l) => l.name === name);
const isRecent = (at: string | null, now: number) => at !== null && now - Date.parse(at) < DAY;

/** Claude's coding workflow, not its review or auto-merge ones. Skipped runs are comments that did not call Claude. */
const isCodingRun = (run: RawRun) => /^claude( code)?$/i.test(run.name) && run.conclusion !== "skipped";

/** The branches of the AI agents, with the number of the issue when they name one. */
const AGENT_BRANCH = /^(?:claude|codex|copilot|cursor|devin)\/(?:issue-(\d+)-)?/;

/** Issues a pull request belongs to. GitHub only links them when the PR targets the default branch. */
export function linkedIssues(pull: RawPull): number[] {
  const numbers = new Set(pull.closingIssuesReferences.nodes.map((n) => n.number));
  const named = AGENT_BRANCH.exec(pull.headRefName)?.[1];
  if (named) numbers.add(Number(named));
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

type State = Pick<Item, "stage" | "status" | "detail" | "since"> & { broken?: boolean };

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
    return AGENT_BRANCH.test(pull.headRefName)
      ? at("attention", "Draft, waiting for you")
      : at("review", "Draft");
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

function issueState(issue: RawIssue, run: RawRun | undefined): State {
  if (run && run.status !== "completed") {
    const status = run.status === "in_progress" ? "Coding" : "Starting";
    return { stage: "coding", status, detail: null, since: run.run_started_at ?? run.created_at };
  }
  const since = issue.updatedAt;
  if (hasLabel(issue, "in-progress")) {
    if (run && ["failure", "timed_out", "startup_failure"].includes(run.conclusion ?? "")) {
      const detail = "Often a usage limit, retried later";
      return { stage: "attention", status: "Run failed", detail, since: run.updated_at, broken: true };
    }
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

export function buildProject(data: RepoData, now: number): Project {
  const codingRuns = data.runs
    .filter(isCodingRun)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  // Runs started by a comment carry the title of the issue or pull request, not its number.
  const runFor = (title: string, branch?: string) =>
    codingRuns.find((r) => r.display_title === title || (branch !== undefined && r.head_branch === branch));

  const checksOf = (pull: RawPull) =>
    (pull.commits?.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? [])
      .map(readCheck)
      .filter((c) => c.name !== "auto-merge");

  const started = workflowAgent(data.workflow);
  // Only the workflow knows the effort, wherever the rest of the agent comes from.
  const withEffort = (agent: Agent | null): Agent | null =>
    agent?.name === started.name ? { ...agent, effort: started.effort } : agent;

  const claimed = new Set<number>();
  const pullFor = (issue: RawIssue, pulls: RawPull[]) => {
    const linked = pulls.filter((p) => linkedIssues(p).includes(issue.number));
    for (const p of linked) claimed.add(p.number);
    return linked.sort((a, b) => b.number - a.number)[0];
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

  const items: Item[] = [];

  for (const issue of data.openIssues) {
    const pull = pullFor(issue, data.openPulls);
    const issueRun = runFor(issue.title);
    const pullRun = pull && runFor(pull.title, pull.headRefName);
    const checks = pull ? checksOf(pull) : [];
    const running = [pullRun, issueRun].find((r) => r && r.status !== "completed");
    let state = pull ? pullState(pull, checks, running) : issueState(issue, issueRun);
    if (hasLabel(issue, "blocked") && !running) {
      state = {
        stage: "attention",
        status: "Blocked",
        detail: blockedReason(issue),
        since: issue.updatedAt,
      };
    }
    const claude = (issue.comments?.nodes ?? []).filter((c) =>
      /^claude(\[bot\])?$/.test(c.author?.login ?? ""),
    );
    const last = claude.at(-1);
    items.push({
      ...base(issue),
      ...state,
      // A run or a comment is Claude's, even before there is a commit to sign.
      agent: withEffort(
        (pull && pullAgent(pull)) ?? ((issueRun || last) && state.stage !== "queued" ? started : null),
      ),
      progress: state.stage === "coding" && !pull && last ? readProgress(last.body) : null,
      checks,
      pull: pull ? { number: pull.number, url: pull.url } : null,
      runUrl: running?.html_url ?? null,
    });
  }

  for (const issue of data.closedIssues) {
    const pull = pullFor(issue, data.closedPulls);
    if (!isRecent(issue.closedAt, now)) continue;
    const merged = pull?.mergedAt ? pull : undefined;
    items.push({
      ...base(issue),
      stage: "merged",
      status: merged ? "Merged" : "Closed",
      detail: merged ? `into ${merged.baseRefName}` : null,
      since: issue.closedAt ?? issue.updatedAt,
      agent: merged ? withEffort(pullAgent(merged)) : null,
      pull: merged ? { number: merged.number, url: merged.url } : null,
    });
  }

  for (const pull of [...data.openPulls, ...data.closedPulls]) {
    if (claimed.has(pull.number)) continue;
    const self = { number: pull.number, url: pull.url };
    if (pull.state === "OPEN") {
      const checks = checksOf(pull);
      const run = runFor(pull.title, pull.headRefName);
      const running = run && run.status !== "completed" ? run : undefined;
      items.push({
        ...base(pull),
        ...pullState(pull, checks, running),
        agent: withEffort(pullAgent(pull) ?? (running ? started : null)),
        checks,
        pull: self,
        runUrl: running?.html_url ?? null,
      });
    } else if (pull.mergedAt && isRecent(pull.mergedAt, now)) {
      const detail = `into ${pull.baseRefName}`;
      items.push({
        ...base(pull),
        stage: "merged",
        status: "Merged",
        detail,
        since: pull.mergedAt,
        agent: withEffort(pullAgent(pull)),
        pull: self,
      });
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
