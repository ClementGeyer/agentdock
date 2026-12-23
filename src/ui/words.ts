import { isJustDone } from "../domain/fold";
import type { Agent, Item, Project, Stage } from "../domain/model";

/** 45s, 12m, 3h, 2d. Seconds are only useful while something runs. */
export function elapsed(since: string, now: number, seconds = false): string {
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  if (s < 60) return seconds ? `${s}s` : "now";
  const m = Math.floor(s / 60);
  if (m < 60) return seconds ? `${m}m ${String(s % 60).padStart(2, "0")}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** The headline of the panel, most important first. */
export function summary(projects: Project[], now: number): string {
  const count = (stage: Stage) => projects.flatMap((p) => p.items).filter((i) => i.stage === stage).length;
  const attention = count("attention");
  const parts = [
    attention > 0 && `${attention} need${attention === 1 ? "s" : ""} you`,
    count("coding") > 0 && `${count("coding")} coding`,
    count("review") > 0 && `${count("review")} in review`,
  ].filter((p) => p !== false);
  if (parts.length > 0) return parts.join(", ");
  const done = projects.flatMap((p) => p.items).filter((i) => isJustDone(i, now)).length;
  const rest = [done > 0 && `${done} just done`, count("queued") > 0 && `${count("queued")} queued`];
  return rest.filter(Boolean).join(", ") || "All quiet";
}

/** Two letters that stand for a project on the bar: "velo-noir" gives VN. */
export function monogram(name: string): string {
  const words = name.split(/[-_. ]+/).filter((w) => /[a-z]/i.test(w));
  const letters = words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? name);
  return letters.slice(0, 2).toUpperCase();
}

export const agentName = (agent: Agent) => [agent.name, agent.model].filter(Boolean).join(" ");

/** The number of the page a click opens: the PR once it exists, the issue before. */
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
