import { describe, expect, test } from "vitest";
import type { RawActor, RawPull, RepoData } from "../github/types";
import { ago, branch, commit, issue, NOW, pull, repo } from "./fixtures";
import { buildProject, sharedCommits } from "./stage";

const you: RawActor = { login: "ClementGeyer", name: "Clément Geyer" };
const sarah: RawActor = { login: "sarahc", name: "Sarah Chen" };
const tom: RawActor = { login: "tomb", name: "Tom Berg" };

const files = (...paths: string[]) => ({ files: { nodes: paths.map((path) => ({ path })) } });
const by = (number: number, author: RawActor | null, paths: string[], more: Partial<RawPull> = {}) =>
  pull(number, [], { author, headRefName: `work-${number}`, ...files(...paths), ...more });
const pushed = (oid: string, minutes: number, user: RawActor, paths?: string[] | null) =>
  commit(oid, minutes, user, `${oid}\n\nCo-Authored-By: Claude Opus 5.6 <a@b>`, { files: paths });

const build = (more: Partial<RepoData>) => buildProject(repo(more), NOW, "clementgeyer");
/** Who each line names, by its reference. */
const overlaps = (more: Partial<RepoData>) =>
  Object.fromEntries(build(more).items.map((i) => [i.ref, i.overlapWith ?? null]));

describe("two people on the same file", () => {
  test("are named on the line of each other, whatever the kind of work", () => {
    const branches = [branch("main", [pushed("b", 4, you, ["b.ts"]), pushed("a", 9, you, ["queue.ts"])])];
    const openPulls = [by(208, sarah, ["x.ts", "queue.ts"]), by(204, tom, ["auth.ts"])];
    expect(overlaps({ branches, openPulls })).toEqual({
      main: "Sarah",
      "PR #208": "you",
      "PR #204": null,
    });
    expect(overlaps({ openPulls: [by(1, sarah, ["a"]), by(2, tom, ["a"])] })).toEqual({
      "PR #1": "Tom",
      "PR #2": "Sarah",
    });
  });

  test("also count on an issue with its pull request", () => {
    const openPulls = [by(2, sarah, ["a"], { body: "Closes #1" }), by(3, tom, ["a"])];
    const both = { openIssues: [issue(1, ["in-progress"])], openPulls };
    expect(overlaps(both)).toEqual({ "PR #2": "Tom", "PR #3": "Sarah" });
  });

  test("with a third one, the line names the first of the others", () => {
    const at = (minutes: number) => ({ updatedAt: ago(minutes) });
    const openPulls = [by(1, you, ["a"], at(30)), by(2, tom, ["a"], at(20)), by(3, sarah, ["a"], at(10))];
    expect(overlaps({ openPulls })).toEqual({ "PR #3": "Tom", "PR #2": "Sarah", "PR #1": "Sarah" });
  });
});

describe("there is no overlap", () => {
  const none = (...openPulls: RawPull[]) =>
    expect(Object.values(overlaps({ openPulls }))).toEqual(openPulls.map(() => null));

  test("for one person, in whatever case GitHub writes their login, nor for someone unknown", () => {
    none(by(1, sarah, ["a"]), by(2, { login: "SarahC" }, ["a"]));
    none(by(1, sarah, ["a"]), by(2, null, ["a"]));
  });

  test("without the same path, or without the files", () => {
    none(by(1, sarah, ["src/a.ts"]), by(2, tom, ["src/a.tsx", "a.ts"]));
    none(by(1, sarah, ["a"]), by(2, tom, [], { files: null }));
    const branches = [branch("main", [pushed("a", 4, you, null)])];
    expect(overlaps({ branches, openPulls: [by(1, sarah, ["a"])] })).toEqual({ main: null, "PR #1": null });
  });

  test("with finished work", () => {
    const merged = by(2, tom, ["a"], { state: "MERGED", mergedAt: ago(5) });
    expect(overlaps({ openPulls: [by(1, sarah, ["a"])], closedPulls: [merged] })).toEqual({
      "PR #1": null,
      "PR #2": null,
    });
  });

  test("between two issues that the same pull request closes", () => {
    const readyBy = (actor: RawActor) => ({
      labelEvents: { nodes: [{ actor, createdAt: ago(40), label: { name: "ready" } }] },
    });
    const openIssues = [issue(1, [], readyBy(sarah)), issue(2, [], readyBy(tom))];
    const head = { headRefName: "claude/issue-1-2", body: "Closes #1\nCloses #2" };
    const shared = by(10, { login: "claude" }, ["a"], head);
    const lines = (...openPulls: RawPull[]) =>
      build({ openIssues, openPulls })
        .items.filter((i) => i.ref === "PR #10")
        .map((i) => `${i.number} ${i.person?.name} ${i.overlapWith ?? null}`)
        .sort();
    expect(lines(shared)).toEqual(["1 Sarah null", "2 Tom null"]);
    // Another pull request still counts on both.
    expect(lines(shared, by(11, you, ["a"]))).toEqual(["1 Sarah you", "2 Tom you"]);
  });

  test("with a pull request of a shared branch, which has the files of everyone", () => {
    const release = (more: Partial<RawPull> = {}) => by(2, tom, ["a"], { headRefName: "main", ...more });
    none(by(1, sarah, ["a"]), release());
    // The `main` of a fork is the work of one person.
    const fork = release({ headRepository: { nameWithOwner: "tomb/app" } });
    expect(overlaps({ openPulls: [by(1, sarah, ["a"]), fork] })).toEqual({
      "PR #1": "Tom",
      "PR #2": "Sarah",
    });
  });
});

describe("the files of the commits are asked", () => {
  const mine = [branch("main", [pushed("b", 4, you), pushed("a", 9, you), commit("hand", 12, you)])];

  test("for a session beside the work of someone else, and not for commits by hand", () => {
    expect(sharedCommits(repo({ branches: mine, openPulls: [by(1, sarah, ["a"])] }), NOW)).toEqual([
      "b",
      "a",
    ]);
    const both = [branch("main", [pushed("b", 4, you), pushed("a", 9, sarah)])];
    expect(sharedCommits(repo({ branches: both }), NOW)).toEqual(["b", "a"]);
  });

  test("for nobody who works alone, nor without a session", () => {
    expect(sharedCommits(repo({ branches: mine, openPulls: [by(1, you, ["a"])] }), NOW)).toEqual([]);
    expect(sharedCommits(repo({ openPulls: [by(1, sarah, ["a"]), by(2, tom, ["a"])] }), NOW)).toEqual([]);
    const merged = by(2, tom, ["a"], { state: "MERGED", mergedAt: ago(5) });
    expect(sharedCommits(repo({ branches: mine, closedPulls: [merged] }), NOW)).toEqual([]);
  });
});
