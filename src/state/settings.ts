import { useCallback, useState } from "react";
import type { ProjectColors } from "../domain/identity";
import { type Position, parsePosition } from "../domain/position";

export interface Settings {
  /** Null is the default: bottom right, or bottom left in the dev build. */
  position: Position | null;
  /** Screens are counted from left to right. Null is the main one. */
  screen: number | null;
  pinned: boolean;
  notifications: boolean;
  /** Repos switched on or off by hand. The others follow the workflow labels. */
  follow: Record<string, boolean>;
  /** Random when a project first appears, then changed by hand. */
  colors: ProjectColors;
  targets: Record<string, string>;
}

export const DEFAULTS: Settings = {
  position: null,
  screen: null,
  pinned: false,
  notifications: true,
  follow: {},
  colors: {},
  targets: {},
};

const KEY = "agentdock:settings";

export function parseSettings(saved: string | null): Settings {
  try {
    // Older versions saved a side of the screen, and could show sample data in the installed app.
    const {
      side: _side,
      sample: _sample,
      ...kept
    } = JSON.parse(saved ?? "{}") as Partial<Settings> & Partial<Record<"side" | "sample", unknown>>;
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
