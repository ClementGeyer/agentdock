import type { Item, Project } from "./model";

const JUST_DONE = 30 * 60_000;
const ROOMY = 3;

/** Finished work stays readable for half an hour before it folds into "done today". */
export const isJustDone = (item: Item, now: number) =>
  item.stage === "merged" && now - Date.parse(item.since) < JUST_DONE;

/** How much of that half hour is left, from 1 to 0. */
export const timeLeft = (item: Item, now: number) =>
  Math.min(1, Math.max(0, 1 - (now - Date.parse(item.since)) / JUST_DONE));

const isActive = (item: Item) => item.stage !== "queued" && item.stage !== "merged";

export interface Folded {
  /** Always in full. */
  active: Item[];
  /** Behind a counter. */
  queued: Item[];
  fresh: Item[];
  /** Behind a counter. */
  older: Item[];
}

export function fold(project: Project, now: number): Folded {
  const merged = project.items.filter((i) => i.stage === "merged");
  return {
    active: project.items.filter(isActive),
    queued: project.items.filter((i) => i.stage === "queued"),
    fresh: merged.filter((i) => isJustDone(i, now)),
    older: merged.filter((i) => !isJustDone(i, now)),
  };
}

/** Nothing active, queued or just finished: a name on the shared line is enough. */
export const isIdle = (project: Project, now: number) =>
  project.items.every((i) => i.stage === "merged" && !isJustDone(i, now));

/** Many tasks at once take one row each, so that they all fit. */
export const isCrowded = (projects: Project[]) =>
  projects.flatMap((p) => p.items).filter(isActive).length > ROOMY;
