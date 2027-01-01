import type { RawRun, RepoData } from "../github/types";
import { directCommits } from "./sessions";

/** The only workflows that are work. The others also run on a schedule, after every workflow, or for a commit that only
    changes a workflow. */
const WORK_RUNS = new Set(["Claude Code", "Claude Code Review"]);

const isWork = (run: RawRun) =>
  WORK_RUNS.has(run.name) && run.event !== "schedule" && run.conclusion !== "skipped";

/** When someone last worked on the repo, in what was fetched. Null when nothing there is real work. */
export function lastWorkAt(data: RepoData): string | null {
  const times = [
    ...data.runs
      .filter(isWork)
      .map((r) => (r.status === "completed" ? r.updated_at : (r.run_started_at ?? r.created_at))),
    // Never `updatedAt`: the labels that "Next issue" changes move it.
    ...[...data.openIssues, ...data.closedIssues].flatMap((i) => [i.createdAt, i.closedAt]),
    ...[...data.openPulls, ...data.closedPulls].flatMap((p) => [p.createdAt, p.mergedAt]),
    // A push or a review. Once closed, `updatedAt` also moves without work.
    ...data.openPulls.map((p) => p.updatedAt),
    // The others came by a pull request, which already counts.
    ...directCommits(data).map((c) => c.committedDate),
  ];
  return times.reduce<string | null>(
    (last, at) => (at !== null && (last === null || Date.parse(at) > Date.parse(last)) ? at : last),
    null,
  );
}
