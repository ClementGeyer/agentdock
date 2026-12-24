import { isJustDone } from "./fold";
import type { Item, Project } from "./model";

export type MarkKind = "broken" | "answer" | "coding" | "review" | "done" | "queued";

export interface Tally {
  kind: MarkKind;
  count: number;
}

/** Most urgent first. */
const ORDER: MarkKind[] = ["broken", "answer", "coding", "review", "done"];

function kindOf(item: Item, now: number): MarkKind | null {
  if (item.stage === "attention") return item.broken ? "broken" : "answer";
  if (item.stage === "merged") return isJustDone(item, now) ? "done" : null;
  return item.stage === "backlog" ? null : item.stage;
}

/** The whole team in a few numbers. The queue only counts when there is nothing else to say. */
export function tally(projects: Project[], now: number): Tally[] {
  const kinds = projects.flatMap((p) => p.items).map((i) => kindOf(i, now));
  const count = (kind: MarkKind) => ({ kind, count: kinds.filter((k) => k === kind).length });
  const marks = ORDER.map(count).filter((m) => m.count > 0);
  return marks.length > 0 ? marks : [count("queued")].filter((m) => m.count > 0);
}

export type BarState = "input" | "working" | "done";

export interface Segment {
  state: BarState;
  count: number;
  /** What the count adds up, for the words. */
  marks: Tally[];
}

const SEGMENTS: [BarState, MarkKind[]][] = [
  ["input", ["broken", "answer"]],
  ["working", ["coding", "review", "queued"]],
  ["done", ["done"]],
];

/** The closed bar says less than the panel: three states at most, and only those with a count. */
export const segments = (marks: Tally[]): Segment[] =>
  SEGMENTS.map(([state, kinds]) => {
    const own = marks.filter((m) => kinds.includes(m.kind));
    return { state, count: own.reduce((sum, m) => sum + m.count, 0), marks: own };
  }).filter((s) => s.count > 0);
