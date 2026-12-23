/** Violet, teal, pink and lime: far from the amber, blue, red and green that mean a state. */
const HUES = [295, 200, 335, 118];

/** One color per project. A repo keeps its color between launches, unless a new one before it takes it. */
export function projectHues(repos: string[]): Map<string, number> {
  const used = HUES.map(() => 0);
  const hues = new Map<string, number>();
  for (const repo of [...repos].sort()) {
    const start = [...repo].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 0);
    const order = HUES.map((_, i) => (start + i) % HUES.length);
    const least = Math.min(...used);
    const slot = order.find((i) => used[i] === least) ?? 0;
    used[slot] = least + 1;
    hues.set(repo, HUES[slot] ?? 0);
  }
  return hues;
}
