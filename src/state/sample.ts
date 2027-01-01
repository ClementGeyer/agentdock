import type { LiveSession } from "../domain/live";
import type {
  RawActor,
  RawBranch,
  RawBranchCommit,
  RawComment,
  RawIssue,
  RawPull,
  RawRun,
  RepoData,
} from "../github/types";

/** A pretend solo developer and their team. The issue of `agentdock` goes from coded to queued again every LOOP seconds. */
const LOOP = 80;
const REVIEW_AT = 32;
const MERGED_AT = 54;
const QUEUED_AT = 72;
const STEPS = [
  "reading the brief",
  "comparing the files of each run",
  "running unit tests",
  "running lint and build",
  "opening the pull request",
];

const WORKFLOW = "--model claude-opus-5-6 --effort medium";
const CLAUDE = "Co-Authored-By: Claude Opus 5.6 <sample>";
const DAY = 24 * 60;

/** Who uses the app, in this pretend world. */
export const SAMPLE_VIEWER = "clement";
const you: RawActor = { login: SAMPLE_VIEWER, name: "Clément" };
const sarah: RawActor = { login: "sarahc", name: "Sarah Chen" };
const tom: RawActor = { login: "tomb", name: "Tom Berg" };

const site = (name: string) => `https://github.com/sample/${name}`;

export function sampleData(now: number, startedAt: number): RepoData[] {
  // Some seconds more: the page can draw with a time a little before this one, and "4m ago" would be 3.
  const at = (minutes: number) => new Date(now - minutes * 60_000 - 5_000).toISOString();
  const second = Math.floor((now - startedAt) / 1000) % LOOP;
  const since = (from: number) => new Date(now - (second - from) * 1000).toISOString();

  const repo = (name: string, more: Partial<RepoData> = {}): RepoData => ({
    repo: `sample/${name}`,
    url: site(name),
    pushedAt: null,
    openIssues: [],
    closedIssues: [],
    openPulls: [],
    closedPulls: [],
    defaultBranch: "main",
    branches: [],
    runs: [],
    workflow: null,
    ...more,
  });
  const issue = (name: string, number: number, title: string, more: Partial<RawIssue>): RawIssue => ({
    number,
    title,
    url: `${site(name)}/issues/${number}`,
    createdAt: at(200),
    updatedAt: at(12),
    closedAt: null,
    labels: { nodes: [] },
    comments: { nodes: [] },
    ...more,
  });
  const labels = (...names: string[]) => ({ nodes: names.map((name) => ({ name })) });
  const comment = (author: RawActor, minutes: number, body: string): RawComment => ({
    author,
    body,
    createdAt: at(minutes),
  });
  const pull = (name: string, number: number, title: string, more: Partial<RawPull>): RawPull => ({
    number,
    title,
    url: `${site(name)}/pull/${number}`,
    author: null,
    state: "OPEN",
    isDraft: false,
    createdAt: at(90),
    updatedAt: at(30),
    mergedAt: null,
    headRefName: `sample-${number}`,
    headRepository: { nameWithOwner: `sample/${name}` },
    baseRefName: "main",
    body: "",
    mergeable: "MERGEABLE",
    closingIssuesReferences: { nodes: [] },
    ...more,
  });
  /** A cloud agent opens the pull request, and assigns who called it. */
  const byAgent = (login: string, person: RawActor, ...paths: string[]): Partial<RawPull> => ({
    author: { login },
    assignees: { nodes: [person] },
    files: { nodes: paths.map((path) => ({ path })) },
  });
  const commit = (
    name: string,
    user: RawActor,
    minutes: number,
    message: string,
    files: string[] = [],
  ): RawBranchCommit => {
    const oid = `${user.login}-${minutes}`;
    return {
      oid,
      url: `${site(name)}/commit/${oid}`,
      message,
      author: { user },
      committedDate: at(minutes),
      associatedPullRequests: null,
      files,
    };
  };
  /** The commits of a local agent, one every `every` minutes, the last one `minutes` ago. */
  const session = (
    name: string,
    subject: string,
    count: number,
    minutes: number,
    every: number,
    path: string,
  ) =>
    Array.from({ length: count }, (_, i) =>
      commit(name, you, minutes + i * every, `${subject}\n\n${CLAUDE}`, [path]),
    );
  const main = (...commits: RawBranchCommit[]): RawBranch[] => {
    const newestFirst = commits.sort((a, b) => b.committedDate.localeCompare(a.committedDate));
    return [{ name: "main", commits: newestFirst, hasOlder: false }];
  };

  const homeflix = repo("homeflix", {
    pushedAt: at(4),
    branches: main(
      ...session("homeflix", "Player subtitles & Jellyfin sync", 12, 4, 4, "src/player.ts"),
      commit("homeflix", you, 18, "Fix a typo in the settings"),
      commit("homeflix", you, 23, "Update the poster sizes"),
    ),
  });

  const queue = "src/workers/playback-queue.ts";
  const studio = repo("studio-api", {
    pushedAt: at(11),
    branches: main(...session("studio-api", "Refactor playback queue worker", 6, 11, 7, queue)),
    openIssues: [
      issue("studio-api", 199, "Backfill monthly invoice export job", {
        createdAt: at(3 * DAY),
        updatedAt: at(130),
        labels: labels("in-progress"),
        comments: {
          nodes: [
            comment(sarah, 150, "@devin-ai-integration can you take this one?"),
            comment({ login: "devin-ai-integration" }, 130, "On it."),
          ],
        },
      }),
    ],
    openPulls: [
      pull("studio-api", 208, "Add retry backoff to playback queue", {
        ...byAgent("copilot-swe-agent", sarah, queue, "src/workers/backoff.ts"),
        updatedAt: at(25),
        mergeable: "CONFLICTING",
      }),
      pull("studio-api", 204, "Migrate auth tokens to Ed25519", {
        ...byAgent("cursor", tom, "src/auth/tokens.ts"),
        createdAt: at(300),
        updatedAt: at(40),
      }),
      pull("studio-api", 187, "Add OpenTelemetry trace exporter", {
        ...byAgent("google-labs-jules", tom, "src/telemetry/exporter.ts"),
        isDraft: true,
        createdAt: at(6.2 * DAY),
        updatedAt: at(5 * DAY),
      }),
    ],
  });

  const title = "Show who else edits the same file";
  const task = (more: Partial<RawIssue>) => issue("agentdock", 114, title, more);
  const ownPull = (more: Partial<RawPull>) =>
    pull("agentdock", 115, title, {
      author: { login: "claude" },
      headRefName: "claude/issue-114-sample",
      baseRefName: "debug",
      body: "Closes #114",
      createdAt: since(REVIEW_AT),
      updatedAt: since(REVIEW_AT),
      assignees: { nodes: [you] },
      signatures: { nodes: [{ commit: { message: CLAUDE } }] },
      ...more,
    });
  const coding: RawRun = {
    id: 901,
    run_attempt: 1,
    name: "Claude Code",
    display_title: title,
    head_branch: "debug",
    head_repository: { full_name: "sample/agentdock" },
    event: "issue_comment",
    triggering_actor: you,
    status: "in_progress",
    conclusion: null,
    created_at: at(6),
    run_started_at: at(6),
    updated_at: at(0),
    html_url: `${site("agentdock")}/actions/runs/901`,
  };
  const done = 2 + Math.floor(second / 11);
  const checklist = STEPS.map((step, i) => `- [${i < done ? "x" : " "}] ${step}`).join("\n");
  const inProgress = task({
    labels: labels("in-progress"),
    comments: { nodes: [comment({ login: "claude" }, 6, checklist)] },
  });
  const byPhase = (): Partial<RepoData> => {
    if (second < REVIEW_AT) return { openIssues: [inProgress], runs: [coding] };
    if (second < MERGED_AT) return { openIssues: [inProgress], openPulls: [ownPull({})] };
    if (second < QUEUED_AT) {
      const mergedAt = since(MERGED_AT);
      return {
        closedIssues: [task({ closedAt: mergedAt })],
        closedPulls: [ownPull({ state: "MERGED", mergedAt })],
      };
    }
    return { openIssues: [task({ labels: labels("ready") })] };
  };
  const agentdock = repo("agentdock", { pushedAt: at(6), workflow: WORKFLOW, ...byPhase() });

  const asleep = (name: string, days: number) =>
    repo(name, {
      pushedAt: at(days * DAY),
      branches: main(commit(name, you, days * DAY, "Update the packages")),
    });
  return [
    homeflix,
    studio,
    agentdock,
    asleep("agentdock-web", 1),
    asleep("freelance-hub", 2),
    asleep("greffon", 5),
    repo("portfolio_2026"),
  ];
}

/** Agents that did not push yet: one that works, one that waits and one that went quiet. */
export function sampleLive(now: number): LiveSession[] {
  const session = (minutes: number, more: Partial<LiveSession>): LiveSession => ({
    source: "claude",
    id: `sample-${minutes}`,
    repo: "sample/agentdock-web",
    branch: "main",
    title: null,
    busy: true,
    lastActivityAt: now - minutes * 60_000,
    pushed: false,
    pullUrl: null,
    url: null,
    ...more,
  });
  return [
    session(0, {
      source: "grok-build",
      title: "Rewrite the landing page",
      url: "https://cursor.com/agents/sample",
    }),
    session(1, { source: "codex", branch: "pricing", title: "Compare the plans", busy: false }),
    session(11, { title: "Compress the screenshots" }),
  ];
}
