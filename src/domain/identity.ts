/** Muted in the styles and away from the amber, blue, red and green that mean a state. */
export const PROJECT_COLORS = ["indigo", "violet", "pink", "lime", "teal", "grey"] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];
export type ProjectColors = Record<string, ProjectColor>;

/** Grey only by choice: next to the others it looks switched off. */
const RANDOM = PROJECT_COLORS.filter((c) => c !== "grey");

/** Gives each new project a random color, among the least used ones. Returns the same object when none is new. */
export function colorNewProjects(
  repos: string[],
  colors: ProjectColors,
  random = Math.random,
): ProjectColors {
  // Saved settings can hold a color that no longer exists.
  const isKnown = (repo: string) => PROJECT_COLORS.includes(colors[repo] as ProjectColor);
  const fresh = repos.filter((r) => !isKnown(r));
  if (fresh.length === 0) return colors;
  const next = { ...colors };
  const used = repos.filter(isKnown).map((r) => colors[r]);
  for (const repo of fresh) {
    const uses = (color: ProjectColor) => used.filter((c) => c === color).length;
    const least = Math.min(...RANDOM.map(uses));
    const free = RANDOM.filter((c) => uses(c) === least);
    const color = free[Math.floor(random() * free.length)] ?? "indigo";
    next[repo] = color;
    used.push(color);
  }
  return next;
}
