import type { RawActor, RawBranch, RawBranchCommit, RepoData } from "../github/types";
import { commitAgent, commitSession } from "./agent";
import { commitAuthor, launchedBy } from "./attribution";
import type { Agent, HandCommits, Item, Person, Pushed } from "./model";

/** Commits pushed straight to a branch: the sessions of the AI tools, and what people push by hand. */

/** A session is over after this long without a new commit. The next one opens another session. */
export const SESSION_QUIET_MS = 60 * 60_000;

/**
 * The branches where people push directly, the default one first. GitHub does not say which others are active, so there is
 * one more at most: where most pull requests are merged, like `debug` when `main` only gets the releases.
 */
export function workBranches({ defaultBranch, openPulls, closedPulls }: RepoData): string[] {
  const merges = new Map<string, number>();
  for (const { mergedAt, baseRefName } of [...openPulls, ...closedPulls]) {
    if (mergedAt !== null) merges.set(baseRefName, (merges.get(baseRefName) ?? 0) + 1);
  }
  const [busiest] = [...merges].sort(([, a], [, b]) => b - a).map(([branch]) => branch);
  return [...new Set([defaultBranch, busiest])].filter((b) => typeof b === "string");
}

/** A commit that no pull request brought. */
interface DirectCommit extends RawBranchCommit {
  branch: RawBranch;
  /** Null for a person. */
  agent: Agent | null;
}

const time = (commit: RawBranchCommit) => Date.parse(commit.committedDate);

/**
 * A merged pull request of the branch itself, like `debug` into `main`, only takes elsewhere what was pushed there. The
 * `main` of a fork is another branch.
 */
const cameByPull = (commit: RawBranchCommit, branch: string) =>
  (commit.associatedPullRequests?.nodes ?? []).some(
    (p) => p.state === "MERGED" && (p.isCrossRepository || p.headRefName !== branch),
  );

/** What people and their AI pushed without a pull request, newest first. The other bots are left out. */
export function directCommits({ branches }: RepoData): DirectCommit[] {
  const seen = new Set<string>();
  // Work goes to the default branch from the other one, so a commit that is on both belongs to the other one.
  const commits = [...branches].reverse().flatMap((branch) =>
    branch.commits.flatMap((commit): DirectCommit[] => {
      if (seen.has(commit.oid) || cameByPull(commit, branch.name)) return [];
      seen.add(commit.oid);
      const agent = commitAgent(commit);
      // Without an account behind its email, a commit still looks like the one of a person, whom nobody can name.
      const isWork = agent || commitAuthor(commit) || !commit.author?.user;
      return isWork ? [{ ...commit, branch, agent }] : [];
    }),
  );
  return commits.sort((a, b) => time(b) - time(a));
}

/** The commits of each key that is still going: all those since its last hour of quiet, newest first. */
function ongoing(commits: DirectCommit[], keyOf: (commit: DirectCommit) => string, now: number) {
  const groups = new Map<string, DirectCommit[]>();
  for (const commit of commits) groups.set(keyOf(commit), [...(groups.get(keyOf(commit)) ?? []), commit]);
  return [...groups].flatMap(([key, [latest, ...earlier]]) => {
    if (!latest || now - time(latest) >= SESSION_QUIET_MS) return [];
    const quiet = earlier.findIndex((c, i) => time(earlier[i - 1] ?? latest) - time(c) >= SESSION_QUIET_MS);
    const before = quiet < 0 ? earlier : earlier.slice(0, quiet);
    return [{ key, latest, commits: [latest, ...before] }];
  });
}

/** Older commits can only be missing when the last one that was read is less than an hour before these. */
function pushed(commits: DirectCommit[]): Pushed {
  const first = commits.at(-1);
  const read = first?.branch.commits.at(-1);
  const more = first && read && first.branch.hasOlder && time(first) - time(read) < SESSION_QUIET_MS;
  return { count: commits.length, more: Boolean(more) };
}

/** An email without an account names nobody, but it still tells two authors apart. */
const authorKey = (actor: RawActor | null, commit: DirectCommit) =>
  (actor?.login ?? commit.author?.email ?? "").toLowerCase();

const branchUrl = (repo: string, branch: string) =>
  `${repo}/commits/${branch.split("/").map(encodeURIComponent).join("/")}`;

/** The work of the AI tools that is still going: by session, or by person and tool when the commits name no session. */
function ongoingSessions(data: RepoData, now: number) {
  const keyOf = (c: DirectCommit) =>
    commitSession(c.message) ??
    [c.branch.name, authorKey(launchedBy({ commits: [c] }), c), c.agent?.name].join(" ");
  return ongoing(
    directCommits(data).filter((c) => c.agent),
    keyOf,
    now,
  );
}

/** The ids of all the commits of the sessions. */
export const sessionCommits = (data: RepoData, now: number): string[] =>
  ongoingSessions(data, now).flatMap(({ commits }) => commits.map((c) => c.oid));

/** The work of an AI on a branch, one line per session. */
export function sessionItems(
  data: RepoData,
  now: number,
  toPerson: (actor: RawActor | null) => Person | null,
): Item[] {
  return ongoingSessions(data, now).map(({ key, latest, commits }) => ({
    key: `${data.repo}@${key}`,
    repo: data.repo,
    number: null,
    title: latest.message.split("\n")[0]?.trim() ?? "",
    url: commits.length > 1 ? branchUrl(data.url, latest.branch.name) : latest.url,
    stage: "coding",
    stuck: false,
    stuckReason: null,
    stale: false,
    status: "Pushed",
    detail: null,
    since: latest.committedDate,
    agent: commits.find((c) => c.agent?.model)?.agent ?? latest.agent,
    progress: null,
    pull: null,
    ref: latest.branch.name,
    runUrl: null,
    person: toPerson(launchedBy({ commits: [...commits].reverse() })),
    pushed: pushed(commits),
    files: new Set(commits.flatMap((c) => c.files ?? [])),
    branch: latest.branch.name,
    sessions: [...new Set(commits.flatMap((c) => commitSession(c.message) ?? []))],
  }));
}

/** What was last pushed by hand, by one person on one branch. Null after an hour of quiet. */
export function handCommits(
  data: RepoData,
  now: number,
  toPerson: (actor: RawActor | null) => Person | null,
): HandCommits | null {
  const keyOf = (c: DirectCommit) => `${c.branch.name} ${authorKey(commitAuthor(c), c)}`;
  // The groups keep the order of the commits.
  const [last] = ongoing(
    directCommits(data).filter((c) => !c.agent),
    keyOf,
    now,
  );
  if (!last) return null;
  const { latest, commits } = last;
  return {
    ...pushed(commits),
    person: toPerson(commitAuthor(latest)),
    branch: latest.branch.name,
    since: latest.committedDate,
  };
}
