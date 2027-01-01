import type { RawActor, RawCommit, RawIssue, RawPull, RepoData } from "../github/types";
import { accountKey, toolByLogin } from "./agent";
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

/** What is left of a repo without its maintenance bots and its merge queue. Nothing on screen says that it was there. */
export function withoutNoise(data: RepoData): RepoData {
  const isNoisy = (pull: RawPull) => isNoiseBot(pull.author?.login) || isMergeQueueBranch(pull.headRefName);
  const byPerson = (issue: RawIssue) => !isNoiseBot(issue.author?.login);
  // A rerun of their checks is triggered by someone else, so the branch tells too.
  const branches = new Set(
    [...data.openPulls, ...data.closedPulls].filter(isNoisy).map((p) => p.headRefName),
  );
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
        !branches.has(r.head_branch ?? ""),
    ),
    branches: data.branches.map((b) => ({
      ...b,
      commits: b.commits.filter((c) => !isNoiseBot(c.author?.user?.login)),
    })),
  };
}

function isPerson(actor: RawActor | null | undefined): actor is RawActor {
  if (!actor?.login || actor.login.endsWith("[bot]")) return false;
  if (actor.__typename === "Bot" || actor.type === "Bot") return false;
  return !toolByLogin(actor.login) && !isNoiseBot(actor.login);
}

const personIn = (actors: (RawActor | null | undefined)[]) => actors.find(isPerson) ?? null;
const latestFirst = (commits: RawCommit[]) => [...commits].reverse();

/** The person who wrote a commit, when GitHub links its email to their account. */
export const commitAuthor = (commit: RawCommit): RawActor | null => personIn([commit.author?.user]);

/**
 * The commits that tell who made a pull request: its own. A squash merge leaves a single other one on the base branch,
 * which can have lost the trailers.
 */
export const pullCommits = (pull: RawPull): RawCommit[] =>
  (pull.signatures?.nodes ?? []).map((n) => n.commit);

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
  pull?: RawPull;
  /** Who the pull request is assigned to, and whose review it asks for: a cloud agent names who called it there. */
  assignees?: RawActor[];
  reviewers?: RawActor[];
  /** The commits of a branch, oldest first. Ignored with a `pull`, which has its own. */
  commits?: RawCommit[];
}

/** Who launched the work. Bots never count, and the first answer wins. */
export function launchedBy(signals: LaunchSignals): RawActor | null {
  const { triggeringActor, events = [], pull, assignees = [], reviewers = [] } = signals;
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
    personIn(commits.map(commitAuthor))
  );
}

/** The names of the accounts seen in a repo. Actions and trailers only give the login. */
export function knownNames(data: RepoData): Map<string, string> {
  const pulls = [...data.openPulls, ...data.closedPulls];
  const actors = [
    ...data.openIssues.flatMap((i) => i.comments?.nodes ?? []).map((c) => c.author),
    ...pulls.map((p) => p.author),
    ...[...pulls.flatMap(pullCommits), ...data.branches.flatMap((b) => b.commits)].map((c) => c.author?.user),
  ];
  return new Map(actors.flatMap((a) => (a?.name ? [[accountKey(a.login), a.name]] : [])));
}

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
