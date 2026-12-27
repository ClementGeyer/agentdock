import type { Item, Project } from "./model";

const JUST_NOW = 15 * 60 * 1000;

/** Lines worth a Windows notification: newly blocked, failed, stuck or merged since the previous refresh. */
export function newsworthy(before: Project[], after: Project[], now: number): Item[] {
  const known = new Map(before.flatMap((p) => p.items).map((i) => [i.key, i]));
  const repos = new Set(before.map((p) => p.repo));
  return after
    .filter((p) => repos.has(p.repo))
    .flatMap((p) => p.items)
    .filter((i) => i.stage === "attention" || (i.status === "Merged" && now - Date.parse(i.since) < JUST_NOW))
    .filter((i) => {
      const old = known.get(i.key);
      return !old || old.stage !== i.stage || (i.stage === "attention" && old.status !== i.status);
    });
}
