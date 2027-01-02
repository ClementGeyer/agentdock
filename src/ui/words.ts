import type { HandCommits, Item, Pushed } from "../domain/model";
import type { MarkKind } from "../domain/tally";
import { liveWords } from "./liveLook";

/** 45s, 12m, 3h, 2d. Without `seconds`, less than a minute is "now". */
export function elapsed(since: string, now: number, seconds = false): string {
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  if (s < 60) return seconds ? `${s}s` : "now";
  const m = Math.floor(s / 60);
  if (m < 60) return seconds ? `${m}m ${String(s % 60).padStart(2, "0")}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

const MARK_WORDS: Record<MarkKind, [one: string, many: string]> = {
  coding: ["task being coded", "tasks being coded"],
  review: ["task in review", "tasks in review"],
  done: ["task just finished", "tasks just finished"],
  queued: ["task in queue", "tasks in queue"],
};

export const markLabel = (kind: MarkKind, count: number) =>
  `${count} ${MARK_WORDS[kind][count === 1 ? 0 : 1]}`;

/** `os` is from `systemName`. */
export const autostartLabel = (os: string) =>
  os === "macos" || os === "linux" ? "Start at login" : "Start with Windows";

/** The projects with nothing to show. They are never called idle on screen. */
export const asleepLabel = (count: number) => (count > 0 ? `${count} asleep` : "All asleep");

/** The words of the crescent alone, when nothing else is going on: "All asleep, 3 asleep" */
export const allAsleepLabel = (count: number) =>
  count > 0 ? `All asleep, ${asleepLabel(count)}` : "All asleep";

/** "3h ago": the last real work on a project, or the end of a task. */
export function lastWorkLabel(at: string | null, now: number): string {
  if (at === null) return "No agent runs yet";
  const time = elapsed(at, now);
  return time === "now" ? "just now" : `${time} ago`;
}

/** The full title and both numbers, for the tooltip. */
export const fullTitle = (item: Item) =>
  item.pull && item.pull.number !== item.number ? `${item.title} (issue #${item.number})` : item.title;

const commitsLabel = ({ count, more }: Pushed) =>
  more ? `${count}+ commits` : `${count} ${count === 1 ? "commit" : "commits"}`;

/** "You pushed 2 commits to main", or without the person when nobody knows who it is. */
export const handCommitsLabel = (commits: HandCommits) =>
  commits.person
    ? `${commits.person.name} pushed ${commitsLabel(commits)} to ${commits.branch}`
    : `${commitsLabel(commits)} pushed to ${commits.branch}`;

const pushedLabel = (item: Item, now: number) => `pushed ${lastWorkLabel(item.since, now)}`;

const alsoEdited = ({ overlapWith }: Item) => (overlapWith ? `also edited by ${overlapWith}` : null);

/** The end of the second row, "also edited by Sarah". Not on a stuck task, whose line only says why it is stuck. */
export const overlapLabel = (item: Item) => (item.stuck ? null : alsoEdited(item));

/** What is happening on a task, or why nothing is. */
function happening(item: Item, now: number): string {
  if (item.live) return liveWords(item.live);
  const status = item.status.charAt(0).toLowerCase() + item.status.slice(1);
  if (item.stage === "merged") return `${status} ${lastWorkLabel(item.since, now)}`;
  if (item.pushed) {
    const commits = commitsLabel(item.pushed);
    return overlapLabel(item) ? commits : `${commits} · ${pushedLabel(item, now)}`;
  }
  return item.stuckReason ?? item.progress?.current ?? status;
}

export function desktopWords(d: NonNullable<Item["desktop"]>, pull?: string) {
  const state = { working: "Working", idle: "Asleep", stale: "No recent activity" }[d.state];
  const delta = d.changes ? `+${d.changes.additions} −${d.changes.deletions}` : "Diff unavailable";
  return { state, delta, tail: ` → ${d.target} · ${pull ?? "No PR"}` };
}

export const workLabel = (item: Item, now: number) =>
  [item.person?.name, item.agent?.name, happening(item, now)].filter(Boolean).join(" · ");

/** The tooltip of a line: what its two rows cut, then what they leave out. An effort says nothing without its model. */
export function fullLine(item: Item, now: number): string {
  const d = item.desktop;
  if (d) {
    const { state, delta, tail } = desktopWords(d, item.pullTitle);
    const c = d.changes;
    return [
      d.title,
      d.model,
      `${state} · ${delta}${tail}`,
      d.branch,
      c && `${c.files} files · ${c.ahead} ahead · ${c.behind} behind`,
    ]
      .filter(Boolean)
      .join("\n");
  }
  const { model, effort } = item.agent ?? {};
  const ai = model && [model, effort].filter(Boolean).join(" · ");
  const overlap = overlapLabel(item);
  const row = [workLabel(item, now), overlap].filter(Boolean).join(" · ");
  // What the row had no room for.
  const rest = overlap ? item.pushed && pushedLabel(item, now) : alsoEdited(item);
  return [fullTitle(item), row, rest, item.detail, ai].filter(Boolean).join("\n");
}

/** The number of tasks under way, on the page of a project. */
export const activeLabel = (count: number) =>
  count === 0 ? "No active runs" : `${count} active ${count === 1 ? "run" : "runs"}`;
