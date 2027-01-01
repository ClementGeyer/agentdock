/** What GitHub says of its limit with each GraphQL answer. */
export interface RateLimit {
  cost: number;
  remaining: number;
  resetAt: string;
}

/** What is left of the limit, and the points that one repo takes each time it is read. */
export interface Budget {
  remaining: number;
  resetAt: string;
  perRepo: number;
}

/** A followed repo, as the refresh loop sees it. */
export interface Watched {
  repo: string;
  /** Something moves there: see `isMoving`. */
  active: boolean;
  /** When GitHub last answered for it. Null until then. */
  readAt: number | null;
}

const ACTIVE = 10_000;
/** For a quiet repo while another one is active. */
const ASLEEP = 2 * 60_000;
/** For all of them when none is active. */
const IDLE = 30_000;
const SLOWEST = 5 * 60_000;
/** Left for gh and the other tools that share the same limit. */
const RESERVE = 1_000;

interface Moment {
  watched: Watched[];
  budget: Budget | null;
  now: number;
}

/** How long a repo waits between two reads. All of them slow down alike when the limit would not last until its reset. */
function paceOf({ watched, budget, now }: Moment): (repo: Watched) => number {
  const busy = watched.some((w) => w.active);
  const wanted = (w: Watched) => (w.active ? ACTIVE : busy ? ASLEEP : IDLE);
  const untilReset = budget ? Date.parse(budget.resetAt) - now : 0;
  if (!budget || untilReset <= 0) return wanted;
  const needed = watched.reduce((sum, w) => sum + (budget.perRepo * untilReset) / wanted(w), 0);
  const slowdown = Math.max(needed / Math.max(budget.remaining - RESERVE, 1), 1);
  // Once the limit is reset, there is nothing left to wait for.
  return (w) => Math.min(wanted(w) * slowdown, Math.max(untilReset, wanted(w)), SLOWEST);
}

/** How long to wait before the next refresh, in milliseconds. It follows the repo that is read most often. */
export function nextDelay({ failures, ...moment }: Moment & { failures: number }): number {
  if (failures > 0) return Math.min(ACTIVE * 2 ** (failures - 1), SLOWEST);
  return moment.watched.length > 0 ? Math.min(...moment.watched.map(paceOf(moment))) : IDLE;
}

/** The repos to read in this refresh. Those that set its pace always are, and the others when their own time has come. */
export function dueRepos(moment: Moment): string[] {
  const pace = paceOf(moment);
  const fastest = Math.min(...moment.watched.map(pace));
  const isDue = (w: Watched) => w.readAt === null || pace(w) <= fastest || moment.now - w.readAt >= pace(w);
  return moment.watched.filter(isDue).map((w) => w.repo);
}
