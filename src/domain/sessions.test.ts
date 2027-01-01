import { describe, expect, test } from "vitest";
import type { RawActor, RawBranch, RawPull, RepoData } from "../github/types";
import { AGENT_TOOLS } from "./agents.config";
import { ago, branch, commit, NOW, pull, repo } from "./fixtures";
import { isIdle, isMoving } from "./fold";
import { SESSION_QUIET_MS, workBranches } from "./sessions";
import { buildProject } from "./stage";
import { tally } from "./tally";

const you: RawActor = { login: "ClementGeyer", name: "Clément Geyer" };
const sarah: RawActor = { login: "sarahc", name: "Sarah Chen" };
const CLAUDE = "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>";
const signed = (subject: string, ...trailers: string[]) => `${subject}\n\n${trailers.join("\n") || CLAUDE}`;
const inSession = (id: string) => signed("x", `Claude-Session: https://claude.ai/code/${id}`, CLAUDE);

const build = (branches: RawBranch[], now = NOW, more: Partial<RepoData> = {}) =>
  buildProject(repo({ ...more, branches }), now, "ClementGeyer");
/** The sessions and the last line of a repo where everything is on `main`. */
const onMain = (...commits: RawBranch["commits"]) => build([branch("main", commits)]);
const sessions = (...commits: RawBranch["commits"]) =>
  onMain(...commits).items.map((i) => [i.person?.name, i.agent?.name, i.pushed?.count]);

describe("a direct-commit session", () => {
  test("is one line with the latest subject, the branch, the person, the AI and its commits", () => {
    const { items, handCommits } = onMain(
      commit("c", 4, you, signed("Player subtitles & Jellyfin sync")),
      commit("b", 30, you, signed("Player subtitles")),
      commit("a", 50, you, signed("Player")),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: "Player subtitles & Jellyfin sync",
      ref: "main",
      number: null,
      stage: "coding",
      stuck: false,
      since: ago(4),
      person: { login: "ClementGeyer", name: "You" },
      agent: { name: "Claude Code", model: "Opus 5.6" },
      pushed: { count: 3, more: false },
      url: "https://github.com/o/app/commits/main",
    });
    expect(handCommits).toBeNull();
  });

  test("opens its commit when there is only one, and a branch whatever its name", () => {
    const url = (name: string, count: number) =>
      build([
        branch(name, [commit("b", 4, you, signed("x")), commit("a", 5, you, signed("x"))].slice(0, count)),
      ]).items[0]?.url;
    expect(url("main", 1)).toBe("https://github.com/o/app/commit/b");
    expect(url("release/a#1", 2)).toBe("https://github.com/o/app/commits/release/a%231");
  });

  test("closes after exactly 60 minutes of quiet, and the project is asleep again", () => {
    expect(SESSION_QUIET_MS).toBe(60 * 60_000);
    const branches = [branch("main", [commit("a", 0, you, signed("x"))])];
    const state = (ms: number) => {
      const project = build(branches, NOW + ms);
      return [project.items.length, isMoving(project, NOW + ms), isIdle(project, NOW + ms)];
    };
    expect(state(0)).toEqual([1, true, false]);
    expect(state(SESSION_QUIET_MS - 1)).toEqual([1, true, false]);
    expect(state(SESSION_QUIET_MS)).toEqual([0, false, true]);
  });

  test("starts again after an hour of quiet, without the commits from before", () => {
    const at = (...minutes: number[]) =>
      sessions(...minutes.map((m) => commit(`c${m}`, m, you, signed("x"))))[0]?.[2];
    // Three hours of work, and never an hour without a commit.
    expect(at(10, 69, 128, 187)).toBe(4);
    expect(at(10, 69, 129, 130)).toBe(2);
    // The same session id does not keep it open.
    expect(sessions(commit("b", 5, you, inSession("s1")), commit("a", 65, you, inSession("s1")))).toEqual([
      ["You", "Claude Code", 1],
    ]);
  });

  test("is one per person, tool and branch, even when their commits alternate", () => {
    const codex = signed("x", "Co-authored-by: Codex <codex@openai.com>");
    expect(
      sessions(
        commit("f", 1, you, signed("x")),
        commit("e", 2, sarah, signed("x")),
        commit("d", 3, you, signed("x")),
        commit("c", 4, you, codex),
        commit("b", 5, you),
        commit("a", 6, sarah, signed("x")),
      ),
    ).toEqual([
      ["You", "Claude Code", 2],
      ["Sarah", "Claude Code", 2],
      ["You", "Codex", 1],
    ]);
    const { items } = build([
      branch("main", [commit("b", 1, you, signed("x"))]),
      branch("debug", [commit("a", 2, you, signed("x"))]),
    ]);
    expect(items.map((i) => i.ref)).toEqual(["main", "debug"]);
    expect(new Set(items.map((i) => i.key)).size).toBe(2);
  });

  test("is told by its Claude-Session when the commits have one", () => {
    expect(
      sessions(
        commit("d", 1, you, inSession("s1")),
        commit("c", 2, you, inSession("s2")),
        commit("b", 3, you, inSession("s1")),
        commit("a", 4, you, signed("x")),
      ),
    ).toEqual([
      ["You", "Claude Code", 2],
      ["You", "Claude Code", 1],
      ["You", "Claude Code", 1],
    ]);
    // On two branches, it is still one session, where it pushed last.
    const { items } = build([
      branch("main", [commit("b", 1, you, inSession("s1"))]),
      branch("debug", [commit("a", 2, you, inSession("s1"))]),
    ]);
    expect(items.map((i) => [i.ref, i.pushed?.count])).toEqual([["main", 2]]);
  });

  test.each(AGENT_TOOLS.flatMap((t) => [...t.botLogins, ...t.appSlugs].map((login) => [login, t.name])))(
    "the account %s does not have to sign its commits",
    (login, name) => {
      expect(sessions(commit("a", 1, { login: `${login}[bot]` }))).toEqual([[undefined, name, 1]]);
    },
  );

  test("has the person of a commit without an account only when a co-author tells, and mixes up nobody", () => {
    const by = (email: string) => ({ author: { user: null, email } });
    const ann = "Co-authored-by: Ann <12+ann-o@users.noreply.github.com>";
    expect(
      sessions(
        commit("d", 1, null, signed("x"), by("a@studio.dev")),
        commit("c", 2, null, signed("x"), by("b@studio.dev")),
        commit("b", 3, null, signed("x"), by("A@studio.dev")),
        commit("a", 4, null, signed("x", CLAUDE, ann), by("c@studio.dev")),
      ),
    ).toEqual([
      [undefined, "Claude Code", 2],
      [undefined, "Claude Code", 1],
      ["ann-o", "Claude Code", 1],
    ]);
  });

  test("never has the effort of the Actions workflow, which did not run it", () => {
    const workflow = "claude_args: --model claude-opus-5-6 --effort max";
    const { items } = build([branch("main", [commit("a", 1, you, signed("x"))])], NOW, { workflow });
    expect(items[0]?.agent).toEqual({ name: "Claude Code", model: "Opus 5.6", effort: null });
  });

  test("counts as coding, and is never stuck", () => {
    const project = onMain(commit("a", 59, you, signed("x")));
    expect(tally([project], NOW)).toEqual([{ kind: "coding", count: 1, still: false }]);
  });

  test("says that there can be more commits than what was read, and only then", () => {
    const more = (hasOlder: boolean, ...older: RawBranch["commits"]) =>
      build([branch("main", [commit("b", 1, you, signed("x")), ...older], hasOlder)]).items[0]?.pushed;
    expect(more(true, commit("a", 30, you, signed("x")))).toEqual({ count: 2, more: true });
    expect(more(false, commit("a", 30, you, signed("x")))).toEqual({ count: 2, more: false });
    // What is older belongs to an earlier session.
    expect(more(true, commit("a", 90, sarah))).toEqual({ count: 1, more: false });
  });
});

describe("what came by a pull request", () => {
  const via = (headRefName: string, state: RawPull["state"] = "MERGED", isCrossRepository = false) => ({
    associatedPullRequests: { nodes: [{ state, headRefName, isCrossRepository }] },
  });
  const seen = (branches: RawBranch[]) => {
    const { items, handCommits } = build(branches);
    return [...items.map((i) => i.ref), handCommits && `by hand on ${handCommits.branch}`];
  };

  test("is neither a session nor a push by hand, signed or not", () => {
    for (const message of [signed("x (#2)"), "x (#2)"]) {
      expect(seen([branch("main", [commit("a", 1, you, message, via("feature"))])])).toEqual([null]);
      // Merged into debug, then brought to main with it. Also from the `main` of a fork, which is not the one here.
      for (const from of [via("feature"), via("main", "MERGED", true)]) {
        const merged = commit("a", 1, you, message, from);
        expect(seen([branch("main", [merged])])).toEqual([null]);
        expect(seen([branch("main", [merged]), branch("debug", [merged])])).toEqual([null]);
      }
    }
  });

  test("is not what was pushed to a branch that a pull request then takes elsewhere", () => {
    for (const state of ["OPEN", "MERGED"] as const) {
      const direct = commit("a", 1, you, signed("x"), via("debug", state));
      const promoted = state === "MERGED" ? [direct] : [];
      expect(seen([branch("main", promoted), branch("debug", [direct])])).toEqual(["debug", null]);
    }
    expect(seen([branch("main", [commit("a", 1, you, "x", { associatedPullRequests: null })])])).toEqual([
      "by hand on main",
    ]);
  });

  test("a commit on both branches counts once, where it was pushed first", () => {
    const both = commit("a", 1, you, signed("x"));
    const { items } = build([branch("main", [both]), branch("debug", [both])]);
    expect(items.map((i) => [i.ref, i.pushed?.count])).toEqual([["debug", 1]]);
  });
});

describe("what a person pushes by hand", () => {
  const byHand = (...commits: RawBranch["commits"]) => onMain(...commits).handCommits;

  test("is counted for the last line, and is never a task", () => {
    const project = onMain(commit("b", 18, you), commit("a", 25, you));
    expect(project.items).toEqual([]);
    expect(project.handCommits).toEqual({
      person: { login: "ClementGeyer", name: "You" },
      branch: "main",
      count: 2,
      more: false,
      since: ago(18),
    });
  });

  test("does not wake the project up, and leaves after an hour", () => {
    const branches = [branch("main", [commit("a", 0, you)])];
    expect(isIdle(build(branches), NOW)).toBe(true);
    expect(tally([build(branches)], NOW)).toEqual([]);
    expect(build(branches, NOW + SESSION_QUIET_MS - 1).handCommits?.count).toBe(1);
    expect(build(branches, NOW + SESSION_QUIET_MS).handCommits).toBeNull();
  });

  test("is only the latest push, by one person on one branch", () => {
    const commits = [commit("c", 2, sarah), commit("b", 3, you), commit("a", 4, sarah)];
    expect(byHand(...commits)).toMatchObject({ person: { name: "Sarah" }, count: 2, since: ago(2) });
    const two = [branch("main", [commit("b", 9, you)]), branch("debug", [commit("a", 5, you)])];
    expect(build(two).handCommits).toMatchObject({ branch: "debug", count: 1 });
  });

  test("names nobody without an account", () => {
    const unlinked = { author: { user: null, email: "sarah@studio.dev" } };
    expect(byHand(commit("a", 1, null, "x", unlinked))).toMatchObject({ person: null, count: 1 });
  });

  test("is not the work of a bot", () => {
    for (const login of ["dependabot[bot]", "renovate[bot]", "github-actions[bot]"]) {
      const project = onMain(commit("a", 1, { login }));
      expect([project.items, project.handCommits, project.lastWorkAt], login).toEqual([[], null, null]);
    }
    // Not even signed.
    expect(onMain(commit("a", 1, { login: "renovate[bot]" }, signed("x"))).items).toEqual([]);
  });
});

describe("the branches to read", () => {
  const merged = (baseRefName: string, more: Partial<RawPull> = {}) =>
    pull(1, [], { state: "MERGED", mergedAt: ago(9), baseRefName, ...more });

  test("are the default one, and the one where most pull requests are merged", () => {
    const closedPulls = [merged("main"), merged("debug"), merged("debug")];
    expect(workBranches(repo({ closedPulls }))).toEqual(["main", "debug"]);
    expect(workBranches(repo({ closedPulls: [merged("main")] }))).toEqual(["main"]);
    expect(workBranches(repo())).toEqual(["main"]);
  });

  test("are not those of a pull request that is open or was given up, nor of an empty repo", () => {
    const openPulls = [pull(2, [], { baseRefName: "feature" })];
    const closedPulls = [merged("old", { state: "CLOSED", mergedAt: null })];
    expect(workBranches(repo({ openPulls, closedPulls }))).toEqual(["main"]);
    expect(workBranches(repo({ defaultBranch: null }))).toEqual([]);
  });
});
