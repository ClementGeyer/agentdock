/** Muted in the styles and away from the amber, blue, red and green that mean a state. */
export const PROJECT_COLORS = ["indigo", "violet", "pink", "lime", "teal", "grey"] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

/** Grey only by choice: it looks like nothing was chosen. */
const AUTOMATIC = PROJECT_COLORS.filter((c) => c !== "grey");

/** One color per project: the chosen one, or the least used so far. Stable while the list of repos is. */
export function projectColors(
  repos: string[],
  chosen: Record<string, ProjectColor> = {},
): Map<string, ProjectColor> {
  const colors = new Map<string, ProjectColor>();
  for (const repo of repos) {
    const color = chosen[repo];
    // Saved settings can hold a color that no longer exists.
    if (color && PROJECT_COLORS.includes(color)) colors.set(repo, color);
  }
  const uses = (color: ProjectColor) => [...colors.values()].filter((c) => c === color).length;
  for (const repo of repos.filter((r) => !colors.has(r)).sort()) {
    const start = [...repo].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 0) % AUTOMATIC.length;
    const order = [...AUTOMATIC.slice(start), ...AUTOMATIC.slice(0, start)];
    colors.set(
      repo,
      order.reduce((best, c) => (uses(c) < uses(best) ? c : best)),
    );
  }
  return colors;
}
