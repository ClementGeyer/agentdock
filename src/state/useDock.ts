import { useEffect, useRef, useState } from "react";
import { isMoving } from "../domain/fold";
import type { Project } from "../domain/model";
import { buildProject, sortProjects } from "../domain/stage";
import { asGitHubError, discover, fetchLive, type GitHubError, type RepoChoice } from "../github/client";
import { type Budget, dueRepos, nextDelay, type Watched } from "../github/schedule";
import type { RepoData } from "../github/types";
import { inApp } from "../platform";
import { SAMPLE_VIEWER, sampleData } from "./sample";
import type { Settings } from "./settings";

const DISCOVER_EVERY = 5 * 60_000;
const SAMPLE_EVERY = 1_000;
/** A browser has no Rust to ask GitHub: it shows a pretend team, for design work. The installed app never does. */
const sample = !inApp;

export interface DockState {
  /** Null until the first answer. */
  projects: Project[] | null;
  repos: RepoChoice[];
  syncedAt: number | null;
  error: GitHubError | null;
  /** The login of who uses the app, once GitHub told it. */
  viewer: string | null;
}

const EMPTY: DockState = { projects: null, repos: [], syncedAt: null, error: null, viewer: null };

export const isFollowed = (choice: RepoChoice, follow: Settings["follow"]) =>
  follow[choice.repo] ?? choice.auto;

/** What GitHub last said about a repo. Not all of them are read in each refresh. */
interface Known {
  /** Null when this account cannot see it. */
  data: RepoData | null;
  /** Null when it has to be read again. */
  readAt: number | null;
  active: boolean;
}

export function useDock(settings: Settings) {
  const [state, setState] = useState<DockState>(EMPTY);
  const [attempt, setAttempt] = useState(0);
  const follow = useRef(settings.follow);
  follow.current = settings.follow;
  const followKey = JSON.stringify(settings.follow);
  const known = useRef(new Map<string, Known>()).current;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new choice of repos or a manual retry restarts the loop
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;

    if (sample) {
      const startedAt = Date.now();
      const tick = () => {
        const now = Date.now();
        const projects = sortProjects(
          sampleData(now, startedAt).map((d) => buildProject(d, now, SAMPLE_VIEWER)),
        );
        setState((old) => ({ ...old, projects, syncedAt: now, error: null, viewer: SAMPLE_VIEWER }));
        timer = setTimeout(tick, SAMPLE_EVERY);
      };
      tick();
      return () => clearTimeout(timer);
    }

    let repos: RepoChoice[] = [];
    let viewer: string | null = null;
    let discoveredAt = 0;
    let failures = 0;
    let budget: Budget | null = null;
    // A new start reads everything. Until then, and if that fails, what was known still holds.
    for (const repo of known.values()) repo.readAt = null;
    const watch = (): Watched[] =>
      repos
        .filter((r) => isFollowed(r, follow.current))
        .map(({ repo }) => ({ repo, active: false, readAt: null, ...known.get(repo) }));

    const tick = async () => {
      try {
        if (Date.now() - discoveredAt > DISCOVER_EVERY) {
          ({ login: viewer, repos } = await discover());
          discoveredAt = Date.now();
        }
        const due = dueRepos({ watched: watch(), budget, now: Date.now() });
        const live = await fetchLive(due);
        if (stopped) return;
        const now = Date.now();
        for (const repo of due.filter((r) => !live.failed.includes(r))) {
          const data = live.data.find((d) => d.repo === repo) ?? null;
          known.set(repo, { data, readAt: now, active: false });
        }
        budget = live.budget ?? budget;
        if (live.error && live.data.length === 0) throw live.error;
        // The time alone changes a line, such as "no progress for 2h": all of them are drawn again.
        const projects = watch().flatMap(({ repo }) => {
          const last = known.get(repo);
          if (!last?.data) return [];
          const project = buildProject(last.data, now, viewer);
          last.active = isMoving(project, now);
          return [project];
        });
        failures = live.error ? failures + 1 : 0;
        setState((old) => ({
          projects: sortProjects(projects),
          repos,
          syncedAt: live.error ? old.syncedAt : now,
          error: live.error,
          viewer,
        }));
      } catch (e) {
        if (stopped) return;
        failures += 1;
        setState((old) => ({ ...old, repos, error: asGitHubError(e) }));
      }
      timer = setTimeout(tick, nextDelay({ watched: watch(), budget, failures, now: Date.now() }));
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [followKey, attempt]);

  return { ...state, sample, refresh: () => setAttempt((n) => n + 1) };
}
