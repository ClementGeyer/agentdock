import type { RawActor, RawCommit, RawIssue, RawPull, RawRun, RepoData } from "../github/types";
import { accountKey, agentBranch, toolByLogin } from "./agent";
import { AGENT_TOOLS, MERGE_QUEUE_PREFIX, NOISE_BOTS, TRIGGER_LABELS } from "./agents.config";
import type { Person } from "./model";

/**
 * Who did a piece of work, or launched the AI on it. Two things never count, whatever they say:
 * - the committer of a commit, which is GitHub itself (`web-flow`) after a merge, a rebase or a squash on the web.
 * - a name or an email in a commit that GitHub links to no account: anyone can write any.
 */

/** A bot that only keeps a repo up to date, like Dependabot. */
export const isNoiseBot = (login: string | null | undefined) =>
  NOISE_BOTS.some((known) => accountKey(known) === accountKey(login ?? ""));

/** A temporary branch of GitHub's merge queue. */
export const isMergeQueueBranch = (ref: string | null | undefined) =>
  (ref ?? "").replace(/^refs\/heads\//, "").startsWith(MERGE_QUEUE_PREFIX);

/** Is a run on the branch of a pull request? A fork often has one with the name of a branch here, such as `main`. */
export const isOnHead = (run: RawRun, pull: RawPull) =>
  run.head_branch === pull.headRefName &&
  run.head_repository?.full_name === pull.headRepository?.nameWithOwner;

/** What is left of a repo without its maintenance bots and its merge queue. Nothing on screen says that it was there. */
export function withoutNoise(data: RepoData): RepoData {
  const isNoisy = (pull: RawPull) => isNoiseBot(pull.author?.login) || isMergeQueueBranch(pull.headRefName);
  const byPerson = (issue: RawIssue) => !isNoiseBot(issue.author?.login);
  const noisy = [...data.openPulls, ...data.closedPulls].filter(isNoisy);
  return {
    ...data,
    openIssues: data.openIssues.filter(byPerson),
    closedIssues: data.closedIssues.filter(byPerson),
    openPulls: data.openPulls.filter((p) => !isNoisy(p)),
    closedPulls: data.closedPulls.filter((p) => !isNoisy(p)),
    runs: data.runs.filter(
      (r) =>
        !isNoiseBot(r.triggering_actor?.login) &&
        !isMergeQueueBranch(r.head_branch) &&
        // A rerun of their checks is triggered by someone else, so the branch tells too.
        !noisy.some((p) => isOnHead(r, p)),
    ),
    branches: data.branches.map((b) => ({
      ...b,
      commits: b.commits.filter((c) => !isNoiseBot(c.author?.user?.login)),
    })),
  };
}

function isPerson(actor: Partial<RawActor> | null | undefined): actor is RawActor {
  if (!actor?.login || actor.login.endsWith("[bot]")) return false;
  if (actor.__typename === "Bot" || actor.type === "Bot") return false;
  return !toolByLogin(actor.login) && !isNoiseBot(actor.login);
}

const personIn = (actors: (Partial<RawActor> | null | undefined)[]): RawActor | null =>
  actors.find(isPerson) ?? null;
const latestFirst = (commits: RawCommit[]) => [...commits].reverse();

/** The person who wrote a commit, when GitHub links its email to their account. */
export const commitAuthor = (commit: RawCommit): RawActor | null => personIn([commit.author?.user]);

/**
 * The commits that tell who made a pull request: its own. A squash merge leaves a single other one on the base branch,
 * which can have lost the trailers.
 */
export const pullCommits = (pull: RawPull): RawCommit[] =>
  (pull.signatures?.nodes ?? []).map((n) => n.commit);

/** The issue that the branch of a pull request names, like "claude/issue-12-x". In a fork, it is one of the fork. */
export const branchIssue = (pull: RawPull, repo: string): number | null =>
  pull.headRepository?.nameWithOwner === repo ? (agentBranch(pull.headRefName)?.issue ?? null) : null;

/**
 * A pull request that a person opened from a branch of their own, with a local agent or by hand. It is theirs, even when
 * someone else gave its issue to an AI. The branch of an Actions agent is not: a person only clicked "Create PR".
 */
export const isOwnWork = (pull: RawPull, repo: string) =>
  isPerson(pull.author) && branchIssue(pull, repo) === null;

/**
 * Who put a pull request in the merge queue. GitHub tells while it waits there, and then only by the runs on its
 * temporary branch, "gh-readonly-queue/main/pr-12-3f2a". So it has to be asked before `withoutNoise`.
 */
export function queuedBy(pull: RawPull, runs: RawRun[]): RawActor | null {
  const own = new RegExp(`/pr-${pull.number}-\\w+$`);
  const queued = runs.filter((r) => isMergeQueueBranch(r.head_branch) && own.test(r.head_branch ?? ""));
  return personIn([pull.mergeQueueEntry?.enqueuer, ...queued.map((r) => r.triggering_actor)]);
}

/** "Co-authored-by: Ann <12+ann@users.noreply.github.com>". GitHub made this address for an account. */
const CO_AUTHOR = /^co-authored-by:[^<\n]*<(?:\d+\+)?([^\s@<>]+)@users\.noreply\.github\.com>/gim;

const coAuthors = (commit: RawCommit): RawActor[] =>
  [...commit.message.matchAll(CO_AUTHOR)].map((match) => ({ login: match[1] ?? "" }));

/** Something that happened on an issue: a label that was added, or a comment. */
export interface IssueEvent {
  actor: RawActor | null;
  createdAt: string;
  label?: string;
  body?: string;
}

const MENTIONS = AGENT_TOOLS.flatMap((t) => t.mentions).map(
  // Not in an email address, a path or a longer name.
  (mention) => new RegExp(`(?<![\\w./-])${mention}(?![\\w-])`, "i"),
);

const callsAnAgent = ({ label, body }: IssueEvent) =>
  (label !== undefined && TRIGGER_LABELS.includes(label)) ||
  (body !== undefined && MENTIONS.some((mention) => mention.test(body)));

/** What GitHub says about a piece of work. Each part can be missing. */
export interface LaunchSignals {
  /** The `triggering_actor` of the Actions run. */
  triggeringActor?: RawActor | null;
  /** The labels and comments of the issue, in any order. */
  events?: IssueEvent[];
  /** With who it is assigned to, and whose review it asks for: a cloud agent names who called it there. */
  pull?: RawPull;
  /** The commits of a branch, oldest first. Ignored with a `pull`, which has its own. */
  commits?: RawCommit[];
  /** Who put the pull request in the merge queue. */
  queuedBy?: RawActor | null;
}

/** Who launched the work. Bots never count, and the first answer wins. */
export function launchedBy(signals: LaunchSignals): RawActor | null {
  const { triggeringActor, events = [], pull } = signals;
  const assignees = pull?.assignees?.nodes ?? [];
  const reviewers = (pull?.reviewRequests?.nodes ?? []).map((r) => r.requestedReviewer);
  const commits = latestFirst(pull ? pullCommits(pull) : (signals.commits ?? []));
  const calls = events
    .filter(callsAnAgent)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((e) => e.actor);
  return (
    personIn([triggeringActor]) ??
    personIn(calls) ??
    // Someone who opens a pull request did the work, whoever it is assigned to.
    personIn([pull?.author, ...assignees, ...reviewers]) ??
    personIn(commits.flatMap(coAuthors)) ??
    personIn(commits.map(commitAuthor)) ??
    // Someone else may have launched it, but they wanted it.
    personIn([signals.queuedBy])
  );
}

/** The names of the accounts seen in a repo. Actions and trailers only give the login. */
export function knownNames(data: RepoData): Map<string, string> {
  const pulls = [...data.openPulls, ...data.closedPulls];
  const issues = [...data.openIssues, ...data.closedIssues];
  const actors = [
    ...issues.flatMap((i) => i.comments?.nodes ?? []).map((c) => c.author),
    ...issues.flatMap((i) => i.labelEvents?.nodes ?? []).map((e) => e.actor),
    ...pulls.flatMap((p) => [p.author, p.mergeQueueEntry?.enqueuer, ...(p.assignees?.nodes ?? [])]),
    ...[...pulls.flatMap(pullCommits), ...data.branches.flatMap((b) => b.commits)].map((c) => c.author?.user),
  ];
  return new Map(actors.flatMap((a) => (a?.name ? [[accountKey(a.login), a.name]] : [])));
}

/** The name of a person inside a sentence: "also edited by you". */
export const nameInside = ({ name }: Person) => (name === "You" ? "you" : name);

/** "You" for the `viewer`, the login of who uses the app. Else the first name, or the login without one. */
export function toPerson(
  actor: RawActor | null,
  viewer: string | null,
  names: Map<string, string> = new Map(),
): Person | null {
  if (!actor) return null;
  const { login } = actor;
  if (viewer && accountKey(viewer) === accountKey(login)) return { login, name: "You" };
  const name = actor.name ?? names.get(accountKey(login)) ?? "";
  return { login, name: name.trim().split(/\s+/)[0] || login };
}
