import { describe, expect, test } from "vitest";
import type { RawPull, RepoData } from "../github/types";
import { ago, check, issue, NOW, pull, repo, run } from "./fixtures";
import { buildProject, leadStage, linkedIssues, projectLabels, readProgress, sortProjects } from "./stage";

const build = (more: Partial<RepoData>) => buildProject(repo(more), NOW);
const only = (more: Partial<RepoData>) => {
  const { items } = build(more);
  const [item] = items;
  if (!item || items.length > 1) throw new Error(`Expected one line, got ${items.length}`);
  return item;
};
const branch = { headRefName: "claude/issue-1-20261223-1100" };

describe("an issue without a pull request", () => {
  test("ready issues queue by number", () => {
    const { items } = build({ openIssues: [issue(7, ["ready"]), issue(3, ["ready"])] });
    expect(items.map((i) => [i.number, i.status])).toEqual([
      [3, "Next"],
      [7, "Queued, 2 in line"],
    ]);
  });

  test("is coding while Claude's run is active, with its progress", () => {
    const body = "**Claude is working…**\n- [x] Read the brief\n- [ ] Build the **form**\n- [ ] Test";
    const comments = { nodes: [{ author: { login: "claude" }, body, createdAt: ago(5) }] };
    const item = only({
      openIssues: [issue(1, ["in-progress"], { comments })],
      runs: [run(9, "Issue 1")],
    });
    expect(item).toMatchObject({
      stage: "coding",
      status: "Coding",
      since: ago(6),
      progress: { done: 1, total: 3, current: "Build the form" },
      runUrl: "https://github.com/o/app/actions/runs/9",
    });
  });

  test("ignores skipped runs and the other Claude workflows", () => {
    const item = only({
      openIssues: [issue(1, ["in-progress"])],
      runs: [
        run(1, "Issue 1", { conclusion: "skipped", status: "completed" }),
        run(2, "Issue 1", { name: "Claude Code Review" }),
        run(3, "Issue 1", { name: "Auto-merge Claude PRs into debug" }),
      ],
    });
    expect(item).toMatchObject({ stage: "coding", status: "In progress", runUrl: null });
  });

  test("needs attention when Claude's last run failed", () => {
    const failed = run(1, "Issue 1", { status: "completed", conclusion: "failure" });
    expect(only({ openIssues: [issue(1, ["in-progress"])], runs: [failed] })).toMatchObject({
      stage: "attention",
      status: "Run failed",
    });
  });

  test("blocked gives the reason from the last comment", () => {
    const body = "Which **payment** provider? See [the brief](https://x.y) <!-- marker -->";
    const comments = { nodes: [{ author: { login: "claude" }, body, createdAt: ago(5) }] };
    expect(only({ openIssues: [issue(1, ["blocked"], { comments })] })).toMatchObject({
      stage: "attention",
      status: "Blocked",
      detail: "Which payment provider? See the brief",
      agent: { name: "Claude", model: null, effort: null },
    });
  });

  test("unlabelled issues are only counted", () => {
    expect(build({ openIssues: [issue(1)] })).toMatchObject({ items: [], backlog: 1 });
  });
});

describe("an issue with a pull request", () => {
  const withPull = (p: RawPull, more: Partial<RepoData> = {}) =>
    only({ openIssues: [issue(1, ["in-progress"])], openPulls: [p], ...more });

  test.each([
    [
      "checks running",
      pull(2, [check("ci", null), check("lint", "SUCCESS")], branch),
      "review",
      "Checks running",
      "ci",
    ],
    ["a failed check", pull(2, [check("ci", "FAILURE")], branch), "attention", "Checks failed", "ci"],
    [
      "a conflict",
      pull(2, [], { ...branch, mergeable: "CONFLICTING" }),
      "attention",
      "Merge conflict",
      "with debug",
    ],
    [
      "a draft by Claude",
      pull(2, [], { ...branch, isDraft: true }),
      "attention",
      "Draft, waiting for you",
      null,
    ],
    ["everything green", pull(2, [check("ci", "SUCCESS")], branch), "review", "Ready to merge", "into debug"],
  ])("%s", (_name, p, stage, status, detail) => {
    expect(withPull(p)).toMatchObject({ number: 1, stage, status, detail, pull: { number: 2 } });
  });

  test("open review comments", () => {
    const reviewThreads = {
      nodes: [
        { isResolved: false, isOutdated: false },
        { isResolved: true, isOutdated: false },
      ],
    };
    expect(withPull(pull(2, [], { ...branch, reviewThreads }))).toMatchObject({
      status: "Review comments",
      detail: "1 to address",
    });
  });

  test("goes back to coding while Claude fixes it", () => {
    const failing = pull(2, [check("ci", "FAILURE")], branch);
    expect(withPull(failing, { runs: [run(5, "PR 2")] })).toMatchObject({
      stage: "coding",
      status: "Fixing the PR",
    });
  });

  test("the auto-merge job is not a check to wait for", () => {
    expect(withPull(pull(2, [check("auto-merge", null)], branch)).status).toBe("Ready to merge");
  });
});

test("a pull request without an issue gets its own line", () => {
  const item = only({ openPulls: [pull(4, [], { title: "Promote debug to main", baseRefName: "main" })] });
  expect(item).toMatchObject({ number: 4, status: "Ready to merge", detail: "into main" });
});

test("merged work stays for a day, on one line", () => {
  const closed = (n: number, minutes: number) => issue(n, [], { closedAt: ago(minutes) });
  const merged = pull(2, [], { ...branch, state: "MERGED", mergedAt: ago(60) });
  const { items } = build({ closedIssues: [closed(1, 59), closed(8, 3000)], closedPulls: [merged] });
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ number: 1, stage: "merged", status: "Merged", pull: { number: 2 } });
});

test("names the AI while it codes, on its PR and once merged", () => {
  const workflow = "--model claude-opus-5-6";
  const signatures = { nodes: [{ commit: { message: "x\n\nCo-Authored-By: Claude Sonnet 5.5 <a@b>" } }] };
  const working = issue(1, ["in-progress"]);
  expect(only({ openIssues: [working], runs: [run(1, "Issue 1")], workflow }).agent).toEqual({
    name: "Claude",
    model: "Opus 5.6",
    effort: null,
  });
  const signed = { ...branch, signatures };
  expect(only({ openIssues: [working], openPulls: [pull(2, [], signed)], workflow }).agent?.model).toBe(
    "Sonnet 5.5",
  );
  const merged = pull(2, [], { ...signed, state: "MERGED", mergedAt: ago(5) });
  const closed = issue(1, [], { closedAt: ago(5) });
  expect(only({ closedIssues: [closed], closedPulls: [merged] }).agent?.model).toBe("Sonnet 5.5");
});

describe("the effort of the workflow", () => {
  const workflow = "--model claude-opus-5-6 --effort xhigh";
  const by = (name: string) => ({
    signatures: { nodes: [{ commit: { message: `x\n\nCo-Authored-By: ${name} <a@b>` } }] },
  });
  const working = issue(1, ["in-progress"]);
  const closed = issue(1, [], { closedAt: ago(5) });
  const merged = { state: "MERGED" as const, mergedAt: ago(5) };

  test("reaches a running issue before its first commit", () => {
    expect(only({ openIssues: [working], runs: [run(1, "Issue 1")], workflow }).agent).toEqual({
      name: "Claude",
      model: "Opus 5.6",
      effort: "xhigh",
    });
  });

  // Each of the four places a signed pull request can show up.
  const everywhere = (name: string) => [
    only({ openIssues: [working], openPulls: [pull(2, [], { ...branch, ...by(name) })], workflow }),
    only({
      closedIssues: [closed],
      closedPulls: [pull(2, [], { ...branch, ...by(name), ...merged })],
      workflow,
    }),
    only({ openPulls: [pull(3, [], by(name))], workflow }),
    only({ closedPulls: [pull(3, [], { ...by(name), ...merged })], workflow }),
  ];

  test("joins the model of a signed commit, open or merged, with or without an issue", () => {
    const agent = { name: "Claude", model: "Sonnet 5.5", effort: "xhigh" };
    expect(everywhere("Claude Sonnet 5.5").map((i) => i.agent)).toEqual([agent, agent, agent, agent]);
  });

  test("is never given to another AI", () => {
    const agent = { name: "Codex", model: null, effort: null };
    expect(everywhere("Codex").map((i) => i.agent)).toEqual([agent, agent, agent, agent]);
  });
});

test("names no AI for queued work, or when nobody signed", () => {
  const done = run(1, "Issue 1", { status: "completed", conclusion: "success" });
  expect(only({ openIssues: [issue(1, ["ready"])], runs: [done] }).agent).toBeNull();
  expect(only({ openIssues: [issue(1, ["in-progress"])] }).agent).toBeNull();
  expect(only({ openPulls: [pull(3)] }).agent).toBeNull();
});

test("links issues from the branch, the body and GitHub", () => {
  const p = pull(9, [], {
    headRefName: "claude/issue-3-x",
    body: "Closes #4, fixes: #5. See #6.",
    closingIssuesReferences: { nodes: [{ number: 7 }] },
  });
  expect(linkedIssues(p).sort()).toEqual([3, 4, 5, 7]);
});

describe("the branch of an AI agent", () => {
  const AGENTS = ["claude", "codex", "copilot", "cursor", "devin"];
  const OTHERS = [
    "feature/issue-3-x",
    "jules/issue-3-x",
    "my-claude/issue-3-x",
    "claude-issue-3-x",
    "issue-3-x",
  ];
  const linked = (headRefName: string, more: Partial<RawPull> = {}) =>
    linkedIssues(pull(9, [], { headRefName, ...more }));
  const draft = (headRefName: string) => {
    const { stage, status } = only({ openPulls: [pull(9, [], { headRefName, isDraft: true })] });
    return [stage, status];
  };

  test.each(AGENTS)("%s links the issue it names, and only that way", (agent) => {
    expect(linked(`${agent}/issue-3-x`)).toEqual([3]);
    for (const rest of ["fix-3-x", "issue-3", "issue-x-3", "fix/issue-3-x"]) {
      expect(linked(`${agent}/${rest}`), rest).toEqual([]);
    }
    // Without a number in the branch, the words of the pull request and GitHub still link.
    const more = { body: "Closes #4", closingIssuesReferences: { nodes: [{ number: 7 }] } };
    expect(linked(`${agent}/fix-x`, more).sort()).toEqual([4, 7]);
  });

  test.each(AGENTS)("a draft by %s waits for Clément", (agent) => {
    for (const rest of ["issue-3-x", "fix-x"]) {
      expect(draft(`${agent}/${rest}`)).toEqual(["attention", "Draft, waiting for you"]);
    }
  });

  test.each(OTHERS)("%s is not one", (name) => {
    expect(linked(name)).toEqual([]);
    expect(draft(name)).toEqual(["review", "Draft"]);
  });
});

test("a finished checklist has no current step", () => {
  expect(readProgress("- [x] a\n- [X] b")).toEqual({ done: 2, total: 2, current: null });
  expect(readProgress("no list")).toBeNull();
});

test("projects that need attention come first", () => {
  const named = (name: string, more: Partial<RepoData>) =>
    buildProject(repo({ repo: `o/${name}`, ...more }), NOW);
  const sorted = sortProjects([
    named("quiet", {}),
    named("queued", { openIssues: [issue(1, ["ready"])] }),
    named("stuck", { openIssues: [issue(1, ["blocked"]), issue(2, ["ready"])] }),
  ]);
  expect(sorted.map((p) => p.name)).toEqual(["stuck", "queued", "quiet"]);
  expect(sorted.map(leadStage)).toEqual(["attention", "queued", null]);
});

test("a project goes by its name, with its owner when another owner's has the same", () => {
  const labels = (...repos: string[]) => [
    ...projectLabels(repos.map((name) => buildProject(repo({ repo: name }), NOW))).values(),
  ];
  expect(labels("ann/app", "bob/site")).toEqual(["app", "site"]);
  expect(labels("ann/app", "bob/site", "bob/App", "cy/app")).toEqual([
    "ann/app",
    "site",
    "bob/App",
    "cy/app",
  ]);
  expect(labels()).toEqual([]);
  // The name itself does not change.
  expect(buildProject(repo({ repo: "ann/app" }), NOW).name).toBe("app");
});
