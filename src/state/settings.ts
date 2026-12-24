import { useCallback, useState } from "react";
import type { ProjectColors } from "../domain/identity";
import type { Side } from "../platform";

export interface Settings {
  /** Saved, but it no longer moves the dock: it is always at the top center. */
  side: Side;
  /** Screens are counted from left to right. Null is the main one. */
  screen: number | null;
  pinned: boolean;
  notifications: boolean;
  sample: boolean;
  /** Repos switched on or off by hand. The others follow the workflow labels. */
  follow: Record<string, boolean>;
  /** Random when a project first appears, then changed by hand. */
  colors: ProjectColors;
}

export const DEFAULTS: Settings = {
  side: "right",
  screen: null,
  pinned: false,
  notifications: true,
  sample: false,
  follow: {},
  colors: {},
};

const KEY = "agentdock:settings";

export function parseSettings(saved: string | null): Settings {
  try {
    return { ...DEFAULTS, ...(JSON.parse(saved ?? "{}") as Partial<Settings>) };
  } catch {
    return DEFAULTS;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(() => parseSettings(localStorage.getItem(KEY)));
  const update = useCallback((change: Partial<Settings>) => {
    setSettings((old) => {
      const next = { ...old, ...change };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return [settings, update] as const;
}
