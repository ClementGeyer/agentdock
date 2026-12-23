export interface RateLimit {
  cost: number;
  remaining: number;
  resetAt: string;
}

const ACTIVE = 10_000;
const IDLE = 30_000;
const SLOWEST = 5 * 60_000;
/** Left for gh and the other tools that share the same limit. */
const RESERVE = 1_000;

/** How long to wait before the next refresh, in milliseconds. */
export function nextDelay(o: {
  active: boolean;
  failures: number;
  rate: RateLimit | null;
  now: number;
}): number {
  if (o.failures > 0) return Math.min(ACTIVE * 2 ** (o.failures - 1), SLOWEST);
  const wanted = o.active ? ACTIVE : IDLE;
  if (!o.rate) return wanted;
  const untilReset = Date.parse(o.rate.resetAt) - o.now;
  if (untilReset <= 0) return wanted;
  const refreshesLeft = (o.rate.remaining - RESERVE) / Math.max(o.rate.cost, 1);
  if (refreshesLeft < 1) return Math.min(untilReset, SLOWEST);
  return Math.min(Math.max(wanted, untilReset / refreshesLeft), SLOWEST);
}
