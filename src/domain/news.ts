import type { Item, Project } from "./model";

const JUST_NOW = 15 * 60 * 1000;

/**
 * Lines worth a notification: newly blocked, failed, waiting for a runner or merged since the previous refresh. Not the
 * `stale` ones, where nothing happened.
 */
export function newsworthy(before: Project[], after: Project[], now: number): Item[] {
  const known = new Map(before.flatMap((p) => p.items).map((i) => [i.key, i]));
  const repos = new Set(before.map((p) => p.repo));
  return after
    .filter((p) => repos.has(p.repo))
    .flatMap((p) => p.items)
    .filter((i) => (i.stuck ? !i.stale : i.status === "Merged" && now - Date.parse(i.since) < JUST_NOW))
    .filter((i) => {
      const old = known.get(i.key);
      return !old || (i.stuck ? old.status !== i.status : old.stage !== i.stage);
    });
}
