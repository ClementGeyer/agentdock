import { accountKey, agentBranch, claudeModel, liveAgent, liveTool, toolByName } from "./agent";
import type { Changes, Item, LiveState, Person, Project } from "./model";
import { byStage, sortProjects } from "./stage";

/** The agents seen at work before they push, and how they join what GitHub tells. */

export type LiveSource = "claude" | "codex" | "grok-build";

/** What a reader of `src-tauri/src/live/` tells about a session. Nothing else leaves Rust. */
export interface LiveSession {
  changes?: Changes;
  model?: string | null;
  effort?: string | null;
  source: LiveSource;
  id: string;
  /** "owner/name" on GitHub. */
  repo: string;
  branch: string | null;
  title: string | null;
  /** Is a turn under way? Null when the source does not say. */
  busy: boolean | null;
  /** In milliseconds. */
  lastActivityAt: number;
  /** Whether its branch is known to be on GitHub. A local session never knows. */
  pushed: boolean;
  pullUrl: string | null;
  /** Its own page, for a cloud agent. */
  url: string | null;
}

const MINUTE = 60_000;
/** Without a source that says so, a session works while its file moved this recently. */
export const LIVE_ACTIVE_MS = 2 * MINUTE;
/** One that says it works, and where nothing moves for this long, may have crashed or wait for something. */
export const LIVE_STALE_MS = 10 * MINUTE;
/** One that is this quiet is over, whatever it says. */
export const LIVE_GONE_MS = 30 * MINUTE;

export function liveState({ busy, lastActivityAt }: LiveSession, now: number): LiveState | "ended" {
  const quiet = now - lastActivityAt;
  if (quiet >= LIVE_GONE_MS) return "ended";
  if (busy === true) return quiet < LIVE_STALE_MS ? "working" : "stale";
  return busy === null && quiet < LIVE_ACTIVE_MS ? "working" : "idle";
}

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
/** A trailer can hold an address, "https://claude.ai/code/session_01", and the id is its end. */
const sessionId = (named: string) => (named.split("/").pop() ?? named).toLowerCase();

/** Is this line of GitHub the work of a live session? */
function isSame(item: Item, session: LiveSession, state: LiveState, viewer: string | null): boolean {
  // After a merge, an agent that works again is on something else.
  if (item.stage === "merged" && state === "working") return false;
  if (session.pullUrl && item.pull?.url === session.pullUrl) return true;

  const ids = (item.sessions ?? []).map(sessionId);
  const id = session.id.toLowerCase();
  if (ids.includes(id)) return true;
  // The cloud names its sessions another way, so only two ids of the same kind tell two sessions apart.
  if (item.pushed && UUID.test(id) && ids.length > 0 && ids.every((other) => UUID.test(other))) return false;

  // A cloud agent that did not push only has the branch it started from.
  if (session.branch === null || (session.source === "grok-build" && !session.pushed)) return false;
  const tool = liveTool(session.source);
  if (item.agent && toolByName(item.agent.name) !== tool) return false;
  if (item.branch !== undefined) {
    if (item.branch !== session.branch) return false;
    // Someone else can push to the same branch with the same AI, or have a pull request that this session only looks at.
    const isMine = !item.person || !viewer || accountKey(item.person.login) === accountKey(viewer);
    return isMine || session.source === "grok-build" || (item.pull !== null && item.agent !== null);
  }
  // An Actions run, before its pull request: its branch names the issue.
  const named = item.pull ? null : agentBranch(session.branch);
  return named?.tool === tool && named?.issue !== null && named?.issue === item.number;
}

function sessionAgent(session: LiveSession) {
  return { ...liveAgent(session.source), model: session.model ?? null, effort: session.effort ?? null };
}

function desktop(session: LiveSession, state: LiveState, target: string): Item["desktop"] {
  if (session.source === "grok-build") return;
  const raw = session.model;
  const model = raw ? (claudeModel(raw) ?? raw.replace(/^gpt-([\d.]+)-astra$/i, "Astra $1")) : null;
  return {
    state,
    target,
    title: session.title ?? "Local session",
    branch: session.branch,
    model: model ? [model, session.effort].filter(Boolean).join(" ") : "Model unknown",
    changes: session.changes?.target === target ? session.changes : undefined,
  };
}

function liveItem(
  session: LiveSession,
  state: LiveState,
  project: Project,
  viewer: string | null,
  target: string,
): Item {
  const agent = sessionAgent(session);
  return {
    key: `${project.repo}@live ${session.source} ${session.id}`,
    repo: project.repo,
    number: null,
    title: session.title ?? `${agent.name} session`,
    url: session.url ?? project.url,
    stage: "coding",
    stuck: false,
    stuckReason: null,
    stale: false,
    status: "Live",
    detail: null,
    since: new Date(session.lastActivityAt).toISOString(),
    agent,
    progress: null,
    pull: null,
    ref: session.branch ?? "",
    runUrl: null,
    // These are the sessions of this computer, and the agents of the user's own key.
    person: viewer === null ? null : ({ login: viewer, name: "You" } satisfies Person),
    desktop: desktop(session, state, target),
    live: { state, pushed: session.pushed },
  };
}

const later = (a: string | null, b: string) => (a !== null && Date.parse(a) > Date.parse(b) ? a : b);

/** A project with its live sessions, each on one line: its own, or the one that GitHub already gives it. */
function joinLive(
  project: Project,
  sessions: LiveSession[],
  viewer: string | null,
  now: number,
  target: string,
): Project {
  const states = sessions.flatMap((session) => {
    const state = liveState(session, now);
    const isHere = session.repo.toLowerCase() === project.repo.toLowerCase();
    return state === "ended" || !isHere ? [] : [{ session, state }];
  });
  if (states.length === 0) return project;

  // Two agents are two lines, so a line of GitHub stands for one session at most, the surest first.
  const taken = new Map<Item, (typeof states)[number]>();
  const isSure = (item: Item, { id, pullUrl }: LiveSession) =>
    item.sessions?.some((named) => sessionId(named) === id.toLowerCase()) ||
    (pullUrl !== null && item.pull?.url === pullUrl);
  const pairs = states.flatMap(({ session, state }) =>
    project.items
      .filter((item) => isSame(item, session, state, viewer))
      .map((item) => ({ item, session, state, rank: Number(!isSure(item, session)) })),
  );
  const found = new Set<LiveSession>();
  for (const { item, session, state } of pairs.sort((a, b) => a.rank - b.rank)) {
    if (taken.has(item) || found.has(session)) continue;
    taken.set(item, { session, state });
    found.add(session);
  }

  const items = project.items.map((item) => {
    const match = taken.get(item);
    if (!match) return item;
    const { session, state } = match;
    const agent = item.agent ?? liveAgent(session.source);
    // Keep Actions and finished work on their existing rows.
    if (
      !item.runUrl &&
      item.stage !== "merged" &&
      (item.pull || item.pushed) &&
      session.source !== "grok-build"
    ) {
      return { ...item, agent, desktop: desktop(session, state, target) };
    }
    return item.agent ? item : { ...item, agent };
  });
  const own = states
    .filter(({ session }) => !found.has(session))
    .map(({ session, state }) => liveItem(session, state, project, viewer, target));
  return {
    ...project,
    items: [...items, ...own].sort(byStage),
    lastWorkAt: own.reduce((last, { since }) => later(last, since), project.lastWorkAt),
  };
}

/** Adds the live sessions to the followed repos. One that is anywhere else is left out. */
export const withLive = (
  projects: Project[],
  sessions: LiveSession[],
  viewer: string | null,
  now: number,
  targets: Record<string, string> = {},
): Project[] =>
  sortProjects(
    projects.map((project) =>
      joinLive(
        project,
        sessions,
        viewer,
        now,
        targets[project.repo.toLowerCase()] ?? project.targets?.[0] ?? "main",
      ),
    ),
  );
