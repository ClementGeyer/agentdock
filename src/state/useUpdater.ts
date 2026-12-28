import { check } from "@tauri-apps/plugin-updater";
import { useCallback, useEffect, useRef, useState } from "react";
import { version } from "../../package.json";
import {
  type Checked,
  downloading,
  isCheckDue,
  known,
  parseChecked,
  startCheck,
  type UpdateState,
} from "../domain/update";
import { restartApp } from "../platform";

const KEY = "agentdock:update";
/** How often to see if a check is due. One long timer would stop while the computer sleeps. */
const LOOK_EVERY = 10 * 60_000;
/** The plugin has no limit of its own, and a silent server would block the row for good. */
const ANSWER_WITHIN = 30_000;
const DOWNLOAD_WITHIN = 10 * 60_000;

type Show = (state: UpdateState) => void;

const read = () => parseChecked(localStorage.getItem(KEY));
const save = (checked: Checked) => localStorage.setItem(KEY, JSON.stringify(checked));
const remembered = () => known(read(), version, Date.now());

/** Asks GitHub Releases, without the gh token, and remembers the answer. */
async function ask() {
  const started = startCheck(read(), version, Date.now());
  save(started);
  const update = await check({ timeout: ANSWER_WITHIN });
  save({ ...started, latest: update?.version ?? version });
  return update;
}

export async function lookForUpdate(show: Show) {
  show({ step: "checking" });
  try {
    await (await ask())?.close();
  } catch {
    // Offline, no release yet, rate limit: not worth a word, a later check will tell.
  }
  show(remembered());
}

/** Asks again first: the update may have been found days ago, by another start of the app. */
export async function installUpdate(show: Show) {
  show(downloading(0, 0));
  try {
    const update = await ask();
    if (!update) return show(remembered());
    let size = 0;
    let received = 0;
    // On Windows this never returns: the app makes way for the installer, which starts the new version. On macOS and
    // Linux, the new version is in place when it returns, but the old one still runs.
    await update.downloadAndInstall(
      (e) => {
        if (e.event === "Started") size = e.data.contentLength ?? 0;
        if (e.event === "Progress") received += e.data.chunkLength;
        show(e.event === "Finished" ? { step: "installing" } : downloading(received, size));
      },
      { timeout: DOWNLOAD_WITHIN },
    );
    await restartApp();
  } catch {
    const state = remembered();
    show(state.step === "available" ? { ...state, failed: true } : state);
  }
}

export interface Updater {
  version: string;
  state: UpdateState;
  check: () => void;
  install: () => void;
}

export function useUpdater(enabled: boolean): Updater {
  const [state, setState] = useState(remembered);
  const busy = useRef(false);

  const run = useCallback(async (task: (show: Show) => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    await task(setState);
    busy.current = false;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const look = () => {
      if (busy.current || !isCheckDue(read().at, Date.now())) return;
      // Windows often starts the app before the network is there. That must not use up the check.
      if (navigator.onLine) void run(lookForUpdate);
      else setState(remembered());
    };
    look();
    const timer = setInterval(look, LOOK_EVERY);
    return () => clearInterval(timer);
  }, [enabled, run]);

  return {
    version,
    state: enabled ? state : { step: "off" },
    check: () => void run(lookForUpdate),
    install: () => void run(installUpdate),
  };
}
