import { useCallback, useState } from "react";
import type { ProjectColor } from "../domain/identity";
import type { Side } from "../platform";

export interface Settings {
  side: Side;
  /** Screens are counted from left to right. Null is the main one. */
  screen: number | null;
  pinned: boolean;
  notifications: boolean;
  sample: boolean;
  /** Repos switched on or off by hand. The others follow the workflow labels. */
  follow: Record<string, boolean>;
  /** Colors picked by hand. The other projects get one automatically. */
  colors: Record<string, ProjectColor>;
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
