import type { Item, Project } from "./model";

const JUST_DONE = 30 * 60_000;
const DONE_SHOWN = 3;
const ROOMY = 3;

/** Finished work stays readable for half an hour before it folds into "done today". */
export const isJustDone = (item: Item, now: number) =>
  item.stage === "merged" && now - Date.parse(item.since) < JUST_DONE;

const isActive = (item: Item) => item.stage !== "queued" && item.stage !== "merged";

export interface Folded {
  /** Always in full. */
  active: Item[];
  /** Behind a counter. */
  queued: Item[];
  /** The latest ones that just finished. */
  done: Item[];
  /** The rest of the day, behind a counter. */
  moreDone: Item[];
}

export function fold(project: Project, now: number): Folded {
  const merged = project.items.filter((i) => i.stage === "merged");
  const done = merged.filter((i) => isJustDone(i, now)).slice(0, DONE_SHOWN);
  return {
    active: project.items.filter(isActive),
    queued: project.items.filter((i) => i.stage === "queued"),
    done,
    moreDone: merged.filter((i) => !done.includes(i)),
  };
}

/** Nothing active, queued or just finished: a name on the shared line is enough. */
export const isIdle = (project: Project, now: number) =>
  project.items.every((i) => i.stage === "merged" && !isJustDone(i, now));

/** Many tasks at once take one row each, so that they all fit. */
export const isCrowded = (projects: Project[]) =>
  projects.flatMap((p) => p.items).filter(isActive).length > ROOMY;
