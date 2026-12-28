import type { Agent, Item, Stage } from "../domain/model";
import type { MarkKind } from "../domain/tally";

/** 45s, 12m, 3h, 2d. Seconds are only useful while something runs. */
export function elapsed(since: string, now: number, seconds = false): string {
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  if (s < 60) return seconds ? `${s}s` : "now";
  const m = Math.floor(s / 60);
  if (m < 60) return seconds ? `${m}m ${String(s % 60).padStart(2, "0")}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

const MARK_WORDS: Record<MarkKind, [one: string, many: string]> = {
  broken: ["task failed", "tasks failed"],
  answer: ["task needs you", "tasks need you"],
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

/** "3h ago": the last real work on a project. */
export function lastWorkLabel(at: string | null, now: number): string {
  if (at === null) return "No agent runs yet";
  const time = elapsed(at, now);
  return time === "now" ? "just now" : `${time} ago`;
}

/** "Claude Opus 5.6 · xhigh". An effort says nothing without its model. */
export const agentName = ({ name, model, effort }: Agent) =>
  model ? `${name} ${model}${effort ? ` · ${effort}` : ""}` : name;

/** The number of the task: the PR once it exists, the issue before. */
export const reference = (item: Item) => (item.pull ? `PR #${item.pull.number}` : `#${item.number}`);

/** The full title and both numbers, for the tooltip. */
export const fullTitle = (item: Item) =>
  item.pull && item.pull.number !== item.number ? `${item.title} (issue #${item.number})` : item.title;

const TRACK: Stage[] = ["queued", "coding", "review", "merged"];

/** How full each of the four steps of the track is, from 0 to 1. */
export function trackFill(item: Item): number[] {
  // Attention interrupts a step: after the PR exists it is the review, before it is the coding.
  const stage = item.stage === "attention" ? (item.pull ? "review" : "coding") : item.stage;
  const current = TRACK.indexOf(stage);
  const passed = item.checks.filter((c) => c.state === "passed").length;
  const partial =
    stage === "coding" && item.progress
      ? item.progress.done / item.progress.total
      : stage === "review" && item.checks.length > 0
        ? passed / item.checks.length
        : 0;
  return TRACK.map((_, i) => {
    if (i < current || stage === "merged") return 1;
    return i === current ? partial : 0;
  });
}

/** Which of the four steps the item is at. */
export const trackStep = (item: Item) => {
  if (item.stage === "attention") return item.pull ? 2 : 1;
  return TRACK.indexOf(item.stage);
};
