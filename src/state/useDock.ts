import { useEffect, useRef, useState } from "react";
import { buildFeed } from "../domain/feed";
import type { FeedEvent, Project } from "../domain/model";
import { buildProject, sortProjects } from "../domain/stage";
import { asGitHubError, discover, fetchLive, type GitHubError, type RepoChoice } from "../github/client";
import { nextDelay } from "../github/schedule";
import type { RepoData } from "../github/types";
import { inApp } from "../platform";
import { sampleData } from "./sample";
import type { Settings } from "./settings";

const DISCOVER_EVERY = 5 * 60_000;
const SAMPLE_EVERY = 1_000;

export interface DockState {
  /** Null until the first answer. */
  projects: Project[] | null;
  feed: FeedEvent[];
  repos: RepoChoice[];
  syncedAt: number | null;
  error: GitHubError | null;
}

const EMPTY: DockState = { projects: null, feed: [], repos: [], syncedAt: null, error: null };

export const isFollowed = (choice: RepoChoice, follow: Settings["follow"]) =>
  follow[choice.repo] ?? choice.auto;

const read = (data: RepoData[], now: number) => ({
  projects: sortProjects(data.map((d) => buildProject(d, now))),
  feed: buildFeed(data),
  syncedAt: now,
  error: null,
});

export function useDock(settings: Settings) {
  const [state, setState] = useState<DockState>(EMPTY);
  const [attempt, setAttempt] = useState(0);
  const follow = useRef(settings.follow);
  follow.current = settings.follow;
  const sample = settings.sample || !inApp;
  const followKey = JSON.stringify(settings.follow);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new choice of repos or a manual retry restarts the loop
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;

    if (sample) {
      const startedAt = Date.now();
      const tick = () => {
        const now = Date.now();
        setState((old) => ({ ...old, ...read(sampleData(now, startedAt), now) }));
        timer = setTimeout(tick, SAMPLE_EVERY);
      };
      setState((old) => ({ ...EMPTY, repos: old.repos }));
      tick();
      return () => clearTimeout(timer);
    }

    let repos: RepoChoice[] = [];
    let discoveredAt = 0;
    let failures = 0;
    const tick = async () => {
      let active = false;
      let rate = null;
      try {
        if (Date.now() - discoveredAt > DISCOVER_EVERY) {
          repos = (await discover()).repos;
          discoveredAt = Date.now();
        }
        const live = await fetchLive(repos.filter((r) => isFollowed(r, follow.current)).map((r) => r.repo));
        if (stopped) return;
        const next = read(live.data, Date.now());
        rate = live.rate;
        failures = 0;
        active = next.projects.some((p) => p.items.some((i) => i.stage === "coding" || i.stage === "review"));
        setState({ ...next, repos });
      } catch (e) {
        if (stopped) return;
        failures += 1;
        setState((old) => ({ ...old, repos, error: asGitHubError(e) }));
      }
      timer = setTimeout(tick, nextDelay({ active, failures, rate, now: Date.now() }));
    };
    setState((old) => (old.projects?.some((p) => p.repo.startsWith("sample/")) ? EMPTY : old));
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [sample, followKey, attempt]);

  return { ...state, sample, refresh: () => setAttempt((n) => n + 1) };
}
