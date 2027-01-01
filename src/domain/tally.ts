import { isJustDone } from "./fold";
import type { Item, Project } from "./model";

/** What a mark stands for, in front of a task and on the bar. */
export type MarkKind = "coding" | "review" | "queued" | "done";

export interface Tally {
  kind: MarkKind;
  count: number;
  /** All of them are stuck, or live agents that do not work, so their icon must not move. */
  still: boolean;
}

/** In the order of the bar. */
const ORDER: MarkKind[] = ["coding", "review", "done"];

function kindOf(item: Item, now: number): MarkKind | null {
  if (item.stage === "merged") return isJustDone(item, now) ? "done" : null;
  return item.stage === "backlog" ? null : item.stage;
}

const isStill = (item: Item) => item.stuck || (item.live !== undefined && item.live.state !== "working");

/**
 * The whole team in a few numbers, for the bar and the top of the panel. A stuck task counts in its stage, and the queue
 * only when there is nothing else to say.
 */
export function tally(projects: Project[], now: number): Tally[] {
  const items = projects.flatMap((p) => p.items);
  const count = (kind: MarkKind): Tally => {
    const own = items.filter((i) => kindOf(i, now) === kind);
    return { kind, count: own.length, still: own.every(isStill) };
  };
  const marks = ORDER.map(count).filter((m) => m.count > 0);
  return marks.length > 0 ? marks : [count("queued")].filter((m) => m.count > 0);
}
