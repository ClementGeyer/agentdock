import { useCallback, useState } from "react";
import type { ProjectColors } from "../domain/identity";
import { type Position, parsePosition } from "../domain/position";

export interface Settings {
  /** Null is the default: bottom right, unlocked. */
  position: Position | null;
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
  position: null,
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
    // Older versions saved a side of the screen.
    const { side: _side, ...kept } = JSON.parse(saved ?? "{}") as Partial<Settings> & { side?: unknown };
    return { ...DEFAULTS, ...kept, position: parsePosition(kept.position) };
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
