/** At most one check in the background per period. */
const CHECK_EVERY = 6 * 60 * 60_000;

/** What is remembered from one start to the next. */
export interface Checked {
  /** When GitHub was last asked, whatever it answered. */
  at: number | null;
  /** The latest version known. Null when the last check failed. */
  latest: string | null;
}

export type UpdateState =
  /** In a browser or on sample data: nothing to update. */
  | { step: "off" }
  | { step: "unknown" }
  | { step: "checking" }
  | { step: "current" }
  | { step: "available"; version: string; failed?: boolean }
  /** The percentage is null when GitHub does not say the size. */
  | { step: "downloading"; percent: number | null }
  | { step: "installing" };

const isNewer = (version: string, than: string) => version.localeCompare(than, "en", { numeric: true }) > 0;

export function parseChecked(saved: string | null): Checked {
  try {
    const { at, latest } = JSON.parse(saved ?? "{}") as Record<keyof Checked, unknown>;
    return {
      at: typeof at === "number" ? at : null,
      latest: typeof latest === "string" ? latest : null,
    };
  } catch {
    return { at: null, latest: null };
  }
}

/** A last check in the future means that the clock was changed since. */
export const isCheckDue = (at: number | null, now: number) =>
  at === null || at > now || now - at >= CHECK_EVERY;

/** To remember before asking: a failed check counts too. It forgets "up to date", but not an update already found. */
export const startCheck = ({ latest }: Checked, running: string, now: number): Checked => ({
  at: now,
  latest: latest && isNewer(latest, running) ? latest : null,
});

/** What can be said without asking GitHub. "current" is only believed until the next check is due. */
export function known({ at, latest }: Checked, running: string, now: number): UpdateState {
  if (latest && isNewer(latest, running)) return { step: "available", version: latest };
  return { step: latest && !isCheckDue(at, now) ? "current" : "unknown" };
}

export const downloading = (received: number, size: number): UpdateState => ({
  step: "downloading",
  percent: size > 0 ? Math.min(100, Math.floor((100 * received) / size)) : null,
});

export interface UpdateRow {
  words?: string;
  /** Under the version. */
  hint?: string;
  action?: { label: string; does: "check" | "install" };
}

const CHECK: UpdateRow = { action: { label: "Check for updates", does: "check" } };

/**
 * What the settings say next to the version: words or a button, never both.
 * "Up to date" only answers a check asked by hand. Otherwise there is always a way to check again.
 */
export function updateRow(state: UpdateState, running: string, asked = false): UpdateRow {
  switch (state.step) {
    case "off":
      return {};
    case "unknown":
      return CHECK;
    case "checking":
      return { words: "Checking for updates" };
    case "current":
      return asked ? { words: `Up to date (v${running})` } : CHECK;
    case "available":
      return {
        hint: state.failed ? "The update did not install" : "agentdock restarts by itself",
        action: { label: `Update to ${state.version}`, does: "install" },
      };
    case "downloading":
      return { words: state.percent === null ? "Downloading" : `Downloading ${state.percent}%` };
    case "installing":
      return { words: "Installing, then restarting" };
  }
}
