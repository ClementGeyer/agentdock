import type { Item, Project } from "./model";

const JUST_DONE = 30 * 60_000;
const DONE_SHOWN = 3;
/** After a merge, the queue often starts the next task within minutes. */
const JUST_PUSHED = 5 * 60_000;

/** Finished work stays readable for half an hour before it leaves the panel. */
export const isJustDone = (item: Item, now: number) =>
  item.stage === "merged" && now - Date.parse(item.since) < JUST_DONE;

/** Under way, stuck or not. */
export const isActive = (item: Item) => item.stage !== "queued" && item.stage !== "merged";

export interface Folded {
  /** Always in full. */
  active: Item[];
  /** Behind a counter, in a drawer. */
  queued: Item[];
  /** The latest ones that just finished. */
  done: Item[];
}

export function fold(project: Project, now: number): Folded {
  return {
    active: project.items.filter(isActive),
    queued: project.items.filter((i) => i.stage === "queued"),
    done: project.items.filter((i) => isJustDone(i, now)).slice(0, DONE_SHOWN),
  };
}

/** Something is being coded or reviewed, and is not stuck, or was just pushed: worth a quick refresh. */
export const isMoving = (project: Project, now: number) =>
  project.items.some((i) => isActive(i) && !i.stuck) ||
  (project.pushedAt !== null && now - Date.parse(project.pushedAt) < JUST_PUSHED);

/** Nothing active, queued or just finished: one row is enough. */
export const isIdle = (project: Project, now: number) =>
  project.items.every((i) => i.stage === "merged" && !isJustDone(i, now));
