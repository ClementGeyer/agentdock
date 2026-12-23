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
