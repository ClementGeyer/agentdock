import type { Item, Project } from "./model";

const QUEUE_SHOWN = 2;
const JUST_DONE = 30 * 60_000;

/** Finished work stays readable for half an hour before it folds into "done today". */
export const isJustDone = (item: Item, now: number) =>
  item.stage === "merged" && now - Date.parse(item.since) < JUST_DONE;

/** The lines a project shows before it is expanded, and words for the ones it hides. */
export function fold(project: Project, now: number): { shown: Item[]; hidden: string } {
  const queued = project.items.filter((i) => i.stage === "queued");
  const merged = project.items.filter((i) => i.stage === "merged");
  const fresh = merged.filter((i) => isJustDone(i, now));
  const live = project.items.filter((i) => i.stage !== "queued" && i.stage !== "merged");
  const moreQueued = queued.length - QUEUE_SHOWN;
  const moreDone = merged.length - fresh.length;
  return {
    shown: [...live, ...queued.slice(0, QUEUE_SHOWN), ...fresh],
    hidden: [
      moreQueued > 0 && `${moreQueued} more queued`,
      moreDone > 0 && `${moreDone}${fresh.length > 0 ? " more" : ""} done today`,
    ]
      .filter(Boolean)
      .join(", "),
  };
}
