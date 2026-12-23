import type { RepoData } from "../github/types";
import type { FeedEvent, Item, Project } from "./model";
import { isCodingRun, linkedIssues } from "./stage";

const LIMIT = 60;
const JUST_NOW = 15 * 60 * 1000;

/** What happened lately, read from timestamps so it is complete even after the app was closed. */
export function buildFeed(repos: RepoData[]): FeedEvent[] {
  const events: FeedEvent[] = [];
  for (const data of repos) {
    const add = (
      kind: FeedEvent["kind"],
      id: string,
      at: string | null,
      text: string,
      title: string,
      url: string,
    ) => {
      if (at) events.push({ id: `${data.repo}:${kind}:${id}`, at, repo: data.repo, kind, text, title, url });
    };
    const mergedIssues = new Set(data.closedPulls.filter((p) => p.mergedAt).flatMap(linkedIssues));
    for (const i of [...data.openIssues, ...data.closedIssues]) {
      add("issue", `${i.number}`, i.createdAt, `Issue #${i.number} created`, i.title, i.url);
      if (i.closedAt && !mergedIssues.has(i.number)) {
        add("closed", `${i.number}`, i.closedAt, `Issue #${i.number} closed`, i.title, i.url);
      }
    }
    for (const p of [...data.openPulls, ...data.closedPulls]) {
      add("pull", `${p.number}`, p.createdAt, `PR #${p.number} opened`, p.title, p.url);
      add(
        "merged",
        `${p.number}`,
        p.mergedAt,
        `PR #${p.number} merged into ${p.baseRefName}`,
        p.title,
        p.url,
      );
    }
    for (const r of data.runs.filter(isCodingRun)) {
      add(
        "coding",
        `${r.id}`,
        r.run_started_at ?? r.created_at,
        "Claude started",
        r.display_title,
        r.html_url,
      );
      if (r.conclusion === "failure" || r.conclusion === "timed_out") {
        add("failed", `${r.id}`, r.updated_at, "Claude's run failed", r.display_title, r.html_url);
      }
    }
  }
  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, LIMIT);
}

/** Lines worth a Windows notification: newly blocked, failed or merged since the previous refresh. */
export function newsworthy(before: Project[], after: Project[], now: number): Item[] {
  const known = new Map(before.flatMap((p) => p.items).map((i) => [i.key, i]));
  const repos = new Set(before.map((p) => p.repo));
  return after
    .filter((p) => repos.has(p.repo))
    .flatMap((p) => p.items)
    .filter((i) => i.stage === "attention" || (i.status === "Merged" && now - Date.parse(i.since) < JUST_NOW))
    .filter((i) => {
      const old = known.get(i.key);
      return !old || old.stage !== i.stage || (i.stage === "attention" && old.status !== i.status);
    });
}
