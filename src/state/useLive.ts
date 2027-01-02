import { useCallback, useEffect, useState } from "react";
import type { LiveSession } from "../domain/live";
import { inApp, type KeyProblem, readGrokBuildAgents, readLocalAgents, saveGrokBuildKey } from "../platform";
import { sampleLive } from "./sample";

/** Reading a few files costs little. */
const LOCAL_EVERY = 5_000;
/** Rust asks Grok Build no more often than this, whatever the page does. */
const CLOUD_EVERY = 30_000;

export interface GrokBuildKey {
  hasKey: boolean;
  problem: KeyProblem | null;
  /** Null takes the key out. Says what went wrong, or null. */
  save: (key: string | null) => Promise<KeyProblem | null>;
}

const NO_CLOUD = { hasKey: false, problem: null as KeyProblem | null, sessions: [] as LiveSession[] };

/** Calls `read` now, then again some time after each answer. */
function useEvery(read: () => Promise<void>, every: number, on: boolean) {
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const tick = async () => {
      // What was known still holds without an answer, and gets older.
      await read().catch(() => {});
      if (!stopped) timer = setTimeout(tick, every);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [read, every, on]);
}

const problemOf = (e: unknown): KeyProblem => (typeof e === "string" ? (e as KeyProblem) : "keychain");

/** The agents at work before they push, on timers of their own, apart from the one of GitHub. */
const EMPTY_TARGETS = {};
export function useLive(targets: Record<string, string> = EMPTY_TARGETS) {
  const [local, setLocal] = useState<LiveSession[]>([]);
  const [cloud, setCloud] = useState(NO_CLOUD);
  const [readAt, setReadAt] = useState(Date.now);

  const readLocal = useCallback(async () => {
    try {
      setLocal(await readLocalAgents(targets));
    } finally {
      // The time alone ends a session, while the closed dock has no other clock.
      setReadAt(Date.now());
    }
  }, [targets]);
  const readCloud = useCallback(async () => setCloud(await readGrokBuildAgents()), []);
  useEvery(readLocal, LOCAL_EVERY, inApp);
  useEvery(readCloud, CLOUD_EVERY, inApp);

  const save = useCallback(async (key: string | null) => {
    if (!inApp) return "keychain";
    try {
      await saveGrokBuildKey(key);
    } catch (e) {
      return problemOf(e);
    }
    const answer = await readGrokBuildAgents().catch(() => null);
    if (answer) setCloud(answer);
    return answer?.problem ?? null;
  }, []);

  const [sample] = useState(() => (inApp ? [] : sampleLive(Date.now())));
  const grokBuild: GrokBuildKey = { hasKey: cloud.hasKey, problem: cloud.problem, save };
  return { sessions: inApp ? [...local, ...cloud.sessions] : sample, readAt, grokBuild };
}
