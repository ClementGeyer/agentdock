import { describe, expect, test } from "vitest";
import type { RawActor, RepoData } from "../github/types";
import { ago, branch, check, commit, issue, NOW, pull, repo, run } from "./fixtures";
import { isIdle } from "./fold";
import {
  LIVE_ACTIVE_MS,
  LIVE_GONE_MS,
  LIVE_STALE_MS,
  type LiveSession,
  type LiveSource,
  liveState,
  withLive,
} from "./live";
import type { Item } from "./model";
import { buildProject } from "./stage";
import { tally } from "./tally";

const YOU = "ClementGeyer";
const you: RawActor = { login: YOU, name: "Clément Geyer" };
const sarah: RawActor = { login: "sarahc", name: "Sarah Chen" };
const A = "aaaaaaaa-1111-4222-8333-444444444444";
const B = "bbbbbbbb-1111-4222-8333-444444444444";
const CLAUDE = "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>";
const signed = (id?: string) => `Work\n\n${id ? `Claude-Session: ${id}\n` : ""}${CLAUDE}`;

const live = (more: Partial<LiveSession> = {}): LiveSession => ({
  source: "claude",
  id: A,
  repo: "o/app",
  branch: "main",
  title: "Fix the login",
  busy: true,
  lastActivityAt: NOW - 1000,
  pushed: false,
  pullUrl: null,
  url: null,
  ...more,
});

const show = (sessions: LiveSession[], data: Partial<RepoData> = {}, viewer: string | null = YOU) => {
  const [project] = withLive([buildProject(repo(data), NOW, viewer)], sessions, viewer, NOW);
  if (!project) throw new Error("no project");
  return project;
};
const kinds = (items: Item[]) => items.map((i) => (i.live ? "live" : i.pushed ? "pushed" : i.ref));
const lines = (...args: Parameters<typeof show>) => kinds(show(...args).items);
const onMain = (...commits: Parameters<typeof commit>[]) => ({
  branches: [
    branch(
      "main",
      commits.map((c) => commit(...c)),
    ),
  ],
});

describe("the state of a session", () => {
  const quietFor = (ms: number, busy: boolean | null) =>
    liveState(live({ busy, lastActivityAt: NOW - ms }), NOW);

  test("one in a turn works, is stale once nothing moves, then is over", () => {
    expect(quietFor(0, true)).toBe("working");
    expect(quietFor(LIVE_STALE_MS - 1, true)).toBe("working");
    expect(quietFor(LIVE_STALE_MS, true)).toBe("stale");
    expect(quietFor(LIVE_GONE_MS - 1, true)).toBe("stale");
    expect(quietFor(LIVE_GONE_MS, true)).toBe("ended");
  });

  test("one whose last turn finished is idle at once, then is over", () => {
    expect(quietFor(0, false)).toBe("idle");
    expect(quietFor(LIVE_GONE_MS - 1, false)).toBe("idle");
    expect(quietFor(LIVE_GONE_MS, false)).toBe("ended");
  });

  test("one that does not say works while its file moves", () => {
    expect(quietFor(LIVE_ACTIVE_MS - 1, null)).toBe("working");
    expect(quietFor(LIVE_ACTIVE_MS, null)).toBe("idle");
    expect(quietFor(LIVE_GONE_MS, null)).toBe("ended");
  });

  test("a clock that is a little behind changes nothing", () => {
    expect(quietFor(-5000, null)).toBe("working");
  });
});

describe("a live session in its repo", () => {
  test("is a line with its title, its branch, who and which AI, that opens the repo", () => {
    expect(show([live()]).items).toMatchObject([
      {
        title: "Fix the login",
        ref: "main",
        stage: "coding",
        stuck: false,
        number: null,
        url: "https://github.com/o/app",
        person: { name: "You" },
        agent: { name: "Claude Code" },
        live: { state: "working", pushed: false },
      },
    ]);
  });

  test("a cloud agent opens its own page", () => {
    const url = "https://cursor.com/agents/bc-1";
    expect(show([live({ source: "grok-build", url })]).items).toMatchObject([
      { url, agent: { name: "Grok Build" } },
    ]);
  });

  test("without a title nor a branch, it says which AI it is", () => {
    const [item] = show([live({ source: "codex", title: null, branch: null })]).items;
    expect(item).toMatchObject({ title: "Codex session", ref: "" });
  });

  test("wakes its repo up, which then comes first, until it is over", () => {
    const projects = [repo({ repo: "o/a" }), repo()].map((r) => buildProject(r, NOW));
    const at = (ms: number) => withLive(projects, [live({ repo: "O/App" })], YOU, NOW + ms);
    expect(at(0).map((p) => p.repo)).toEqual(["o/app", "o/a"]);
    expect(at(0).map((p) => isIdle(p, NOW))).toEqual([false, true]);
    expect(at(0)[0]?.lastWorkAt).toBe(new Date(NOW - 1000).toISOString());
    expect(at(LIVE_GONE_MS).every((p) => isIdle(p, NOW))).toBe(true);
  });

  test("outside the followed repos, it is not shown", () => {
    expect(lines([live({ repo: "o/other" })])).toEqual([]);
  });

  test("the icon of the bar only moves while one works", () => {
    const still = (...busy: boolean[]) =>
      tally([show(busy.map((b, i) => live({ id: `${i}`, busy: b })))], NOW)[0]?.still;
    expect(still(false, false)).toBe(true);
    expect(still(false, true)).toBe(false);
  });
});

describe("once an agent pushes, it is one line", () => {
  test("live Claude, then its commits, by the id of the session", () => {
    for (const id of [A, `https://claude.ai/code/${A}`, A.toUpperCase()]) {
      // On another branch by now.
      expect(lines([live({ branch: "next" })], onMain(["a", 3, you, signed(id)]))).toEqual(["pushed"]);
    }
  });

  test("live Claude, then its commits, by the branch when they name no session or one of the cloud", () => {
    expect(lines([live()], onMain(["a", 3, you, signed()]))).toEqual(["pushed"]);
    expect(lines([live()], onMain(["a", 3, you, signed("https://claude.ai/code/session_01")]))).toEqual([
      "pushed",
    ]);
  });

  test("two agents on one repo stay two lines", () => {
    expect(lines([live(), live({ id: B })])).toEqual(["live", "live"]);
    expect(lines([live(), live({ id: B })], onMain(["a", 3, you, signed(A)]))).toEqual(["live", "pushed"]);
    // Without an id, one line of GitHub still stands for one of them only.
    expect(lines([live(), live({ id: B })], onMain(["a", 3, you, signed()]))).toEqual(["live", "pushed"]);
    expect(lines([live({ source: "codex" })], onMain(["a", 3, you, signed()]))).toEqual(["live", "pushed"]);
  });

  test("the session that a line names has it before another one on the same branch", () => {
    const items = show(
      [live({ id: "other", title: "Other" }), live()],
      onMain(["a", 3, you, signed(A)]),
    ).items;
    expect(items.find((i) => i.live)?.title).toBe("Other");
  });

  test("the commits of someone else with the same AI are not its own", () => {
    expect(lines([live()], onMain(["a", 3, sarah, signed()]))).toEqual(["live", "pushed"]);
    expect(lines([live()], onMain(["a", 3, sarah, signed()]), null)).toEqual(["pushed"]);
  });

  test("live Codex, then its pull request, which takes its name when nothing else tells", () => {
    const data = { openPulls: [pull(7, [check("ci", null)], { author: { ...you, __typename: "User" } })] };
    const { items } = show([live({ source: "codex", branch: "feature" })], data);
    expect(items).toMatchObject([{ ref: "PR #7", agent: { name: "Codex" } }]);
    expect(items[0]?.live).toBeUndefined();
    expect(items[0]?.desktop?.title).toBe("Fix the login");
    expect(items[0]?.pullTitle).toBe(data.openPulls[0]?.title);
  });

  test("looking at the pull request of someone else does not put an AI on it", () => {
    const data = { openPulls: [pull(7, [], { author: { ...sarah, __typename: "User" } })] };
    const { items } = show([live({ branch: "feature" })], data);
    expect(kinds(items)).toEqual(["live", "PR #7"]);
    expect(items[1]?.agent).toBeNull();
  });

  test("Grok Build, then its pull request, by its address or its branch", () => {
    const data = { openPulls: [pull(7, [], { author: { login: "cursor", __typename: "Bot" } })] };
    const cloud = (more: Partial<LiveSession>) => lines([live({ source: "grok-build", ...more })], data);
    expect(cloud({ pullUrl: "https://github.com/o/app/pull/7" })).toEqual(["PR #7"]);
    expect(cloud({ branch: "feature", pushed: true })).toEqual(["PR #7"]);
    // It only started from that branch.
    expect(cloud({ branch: "feature" })).toEqual(["live", "PR #7"]);
  });

  test("Grok Build, then its commits on a branch", () => {
    const message = "Work\n\nCo-Authored-By: Cursor <cursoragent@cursor.com>";
    const cloud = live({ source: "grok-build", pushed: true });
    expect(lines([cloud], onMain(["a", 3, you, message]))).toEqual(["pushed"]);
  });

  test("an Actions run, by the issue that its branch names", () => {
    const data = { openIssues: [issue(12, ["in-progress"])], runs: [run(1, "Issue 12")] };
    expect(show([live({ branch: "claude/issue-12-20270101" })], data).items[0]?.desktop).toBeUndefined();
    expect(lines([live({ branch: "claude/issue-12-20270101" })], data)).toEqual(["#12"]);
    expect(lines([live({ branch: "claude/issue-13-20270101" })], data).sort()).toEqual(["#12", "live"]);
  });

  test("a branch of a fork, or one where everybody pushes, is not its own", () => {
    const fork = { openPulls: [pull(7, [], { headRepository: { nameWithOwner: "x/app" } })] };
    expect(lines([live({ branch: "feature" })], fork)).toEqual(["live", "PR #7"]);
    const release = { openPulls: [pull(7, [], { headRefName: "main" })] };
    expect(lines([live()], release)).toEqual(["live", "PR #7"]);
  });

  test("after a merge it stays one line, until it works again", () => {
    const merged = pull(7, [], {
      author: { ...you, __typename: "User" },
      state: "MERGED",
      mergedAt: ago(4),
    });
    const mergedThen = (busy: boolean) =>
      lines([live({ branch: "feature", busy })], { closedPulls: [merged] });
    expect(mergedThen(false)).toEqual(["PR #7"]);
    expect(mergedThen(true)).toEqual(["live", "PR #7"]);
  });
});

test("every source has the name of its tool", () => {
  const sources: LiveSource[] = ["claude", "codex", "grok-build"];
  const names = sources.map((source) => show([live({ source })]).items[0]?.agent?.name);
  expect(names).toEqual(["Claude Code", "Codex", "Grok Build"]);
});

test("changing the target never relabels counts from the previous branch", () => {
  const project = buildProject(
    repo({ closedPulls: [pull(1, [], { state: "MERGED", mergedAt: ago(2), baseRefName: "debug" })] }),
    NOW,
  );
  expect(project.targets?.[0]).toBe("debug");
  const changes = { target: "debug", additions: 6, deletions: 2, files: 1, ahead: 2, behind: 1 };
  const row = (target: string) =>
    withLive([project], [live({ changes })], YOU, NOW, { "o/app": target })[0]?.items.find((i) => i.desktop)
      ?.desktop;
  expect(row("debug")?.changes).toEqual(changes);
  expect(row("main")?.target).toBe("main");
  expect(row("main")?.changes).toBeUndefined();
});
