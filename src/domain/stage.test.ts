import { describe, expect, test } from "vitest";
import type { RawJob, RawPull, RawRun, RepoData } from "../github/types";
import { AGENT_TOOLS } from "./agents.config";
import {
  ago,
  check,
  commit,
  branch as gitBranch,
  issue,
  job,
  NOW,
  pull,
  queuedRun,
  repo,
  run,
  step,
} from "./fixtures";
import { buildProject, failedRuns, linkedIssues, projectLabels, readProgress, sortProjects } from "./stage";

const build = (more: Partial<RepoData>) => buildProject(repo(more), NOW);
const only = (more: Partial<RepoData>) => {
  const { items } = build(more);
  const [item] = items;
  if (!item || items.length > 1) throw new Error(`Expected one line, got ${items.length}`);
  return item;
};
const branch = { headRefName: "claude/issue-1-20261223-1100" };
const references = (number: number, nameWithOwner = "o/app") => ({
  nodes: [{ number, repository: { nameWithOwner } }],
});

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

  test("blocked gives the reason from the last comment", () => {
    const body = "Which **payment** provider? See [the brief](https://x.y) <!-- marker -->";
    const comments = { nodes: [{ author: { login: "claude" }, body, createdAt: ago(5) }] };
    expect(only({ openIssues: [issue(1, ["blocked"], { comments })] })).toMatchObject({
      stage: "coding",
      stuck: true,
      stuckReason: "blocked",
      status: "Blocked",
      detail: "Which payment provider? See the brief",
      agent: { name: "Claude Code", model: null, effort: null },
    });
  });

  test("unlabelled issues are only counted", () => {
    expect(build({ openIssues: [issue(1)] })).toMatchObject({ items: [], backlog: 1 });
  });
});

describe("a failed run", () => {
  const over = (conclusion: string, more: Partial<RawRun> = {}) =>
    run(5, "Issue 1", { status: "completed", conclusion, ...more });
  const by = (login: string, body: string, minutes = 5) => ({
    author: { login },
    body,
    createdAt: ago(minutes),
  });
  const lineOf = (failed: RawRun, comments: ReturnType<typeof by>[] = []) =>
    only({ openIssues: [issue(1, ["in-progress"], { comments: { nodes: comments } })], runs: [failed] });
  /** The state of the line, then its words, with the jobs GitHub gave, if any. */
  const words = (conclusion: string, jobs?: RawJob[] | null, comments: ReturnType<typeof by>[] = []) => {
    const { status, stuckReason } = lineOf(over(conclusion, { jobs }), comments);
    return `${status} / ${stuckReason}`;
  };

  const setUp = step("Set up job", "success");
  const claude = "Run Claude Code";
  const failing = job("failure", [setUp, step(claude, "failure"), step("Post Checkout", "success")]);
  const dangling = job("failure", [setUp, step(claude, null, "in_progress"), step("Post", null, "pending")]);
  /** What the action writes when it fails: its error, if it has one, then the text of Claude under a line. */
  const report = (error: string, own = "- [x] Read the brief\n- [ ] Build") => {
    const block = error && `\n\n\`\`\`\n${error}\n\`\`\``;
    return `**Claude encountered an error after 2m 3s** —— [View job](https://x.y)${block}\n\n---\n${own}`;
  };

  test.each(["failure", "timed_out", "startup_failure", "cancelled"])(
    "leaves a task stuck after a %s, and leads to its run",
    (conclusion) => {
      const line = {
        stage: "coding",
        stuck: true,
        stale: false,
        since: ago(1),
        runUrl: "https://github.com/o/app/actions/runs/5",
      };
      for (const jobs of [undefined, null, [], [failing]]) {
        expect(lineOf(over(conclusion, { jobs }))).toMatchObject(line);
      }
    },
  );

  test.each<[string, string, RawJob[] | null, string]>([
    ["a timeout", "timed_out", null, "Run timed out / timed out"],
    ["a timeout between two steps", "timed_out", [job("timed_out", [setUp])], "Run timed out / timed out"],
    ["a timeout in a step", "timed_out", [dangling], `Run timed out / timed out at "${claude}"`],
    [
      "a timeout in a step that GitHub then cancelled",
      "timed_out",
      [job("cancelled", [setUp, step(claude, "cancelled"), step("Post", "skipped")])],
      `Run timed out / timed out at "${claude}"`,
    ],
    ["a cancellation", "cancelled", [job("cancelled", [])], "Run cancelled / run cancelled"],
    ["a workflow that did not start", "startup_failure", [], "Run failed / workflow failed to start"],
    ["a job without steps", "failure", [job("failure", [])], "Run failed / runner disconnected"],
    [
      "a job without a list of steps",
      "failure",
      [job("failure", [], { steps: undefined })],
      "Run failed / runner disconnected",
    ],
    ["a step that never ended", "failure", [dangling], "Run failed / runner disconnected"],
    ["a failing step", "failure", [failing], `Run failed / failed at "${claude}"`],
    [
      "the job that failed among others",
      "failure",
      [job("skipped", []), job("success", [setUp]), failing],
      `Run failed / failed at "${claude}"`,
    ],
    ["no jobs", "failure", null, "Run failed / run failed"],
    ["no failing step", "failure", [job("failure", [setUp])], "Run failed / run failed"],
  ])("%s", (_name, conclusion, jobs, expected) => {
    expect(words(conclusion, jobs)).toBe(expected);
  });

  test.each([
    "Claude AI usage limit reached",
    "API Error: Rate limit reached",
    '{"type":"error","error":{"type":"rate_limit_error"}}',
    "Credit balance is too low",
  ])("says the usage limit when the action reports it: %s", (error) => {
    for (const body of [report(error), error]) {
      for (const login of ["claude", "claude[bot]"]) {
        expect(words("failure", [failing], [by(login, body)])).toBe("Run failed / usage limit reached");
        expect(words("failure", null, [by(login, body)])).toBe("Run failed / usage limit reached");
      }
    }
    // What GitHub says for sure comes first.
    const comments = [by("claude", report(error))];
    expect(words("failure", [dangling], comments)).toBe("Run failed / runner disconnected");
    expect(words("timed_out", null, comments)).toBe("Run timed out / timed out");
  });

  test("never says the usage limit without that report, nor that the run is retried", () => {
    const limit = "Usage limit reached";
    const unproven = [
      [],
      [by("claude", report(""))],
      // Claude's own words, on a task about limits.
      [by("claude", report("", `The new "${limit}" text\n- [ ] Test the rate limit`))],
      [by("claude", `### Show "${limit}"\n- [x] Read\n- [ ] Test the rate limit`)],
      [by("ClementGeyer", limit)],
      // Of an earlier run, or no longer the last word.
      [by("claude", report(limit), 7)],
      [by("claude", report(limit), 5), by("claude", report(""), 4)],
    ];
    for (const conclusion of ["failure", "timed_out", "startup_failure", "cancelled"]) {
      for (const comments of unproven) {
        for (const jobs of [null, [], [failing], [dangling]]) {
          expect(words(conclusion, jobs, comments)).not.toMatch(/limit|retried|later/i);
        }
      }
    }
  });

  test("a rerun is not explained by its earlier try", () => {
    const rerun = { run_attempt: 2, created_at: ago(90), run_started_at: ago(6) };
    const old = [by("claude", report("Usage limit reached"), 80)];
    const reason = (attempt: number) =>
      lineOf(over("failure", { ...rerun, jobs: [{ ...failing, run_attempt: attempt }] }), old).detail;
    expect(reason(1)).toBe("Check run logs");
    expect(reason(2)).toBe(`Failed at "${claude}"`);
  });

  test("is old news once Claude runs again or a pull request is there", () => {
    const openIssues = [issue(1, ["in-progress"])];
    const failed = over("cancelled", { created_at: ago(60) });
    expect(only({ openIssues, runs: [failed, run(6, "Issue 1")] }).status).toBe("Coding");
    expect(only({ openIssues, runs: [failed], openPulls: [pull(2, [], branch)] })).toMatchObject({
      status: "In review",
      stuck: false,
      runUrl: null,
    });
  });

  test("is the only one whose jobs are asked, when it is the last on an open issue in progress", () => {
    const asked = (more: Partial<RepoData>) => failedRuns(repo(more)).map((r) => r.id);
    const openIssues = [issue(1, ["in-progress"])];
    for (const conclusion of ["failure", "timed_out", "startup_failure", "cancelled"]) {
      expect(asked({ openIssues, runs: [over(conclusion)] })).toEqual([5]);
    }
    const failed = over("failure", { created_at: ago(60) });
    for (const healthy of [
      run(6, "Issue 1"),
      queuedRun(6, "Issue 1", 1),
      over("success", { id: 6, created_at: ago(5) }),
    ]) {
      expect(asked({ openIssues, runs: [failed, healthy] })).toEqual([]);
    }
    expect(asked({ openIssues, runs: [{ ...failed, name: "CI" }] })).toEqual([]);
    expect(asked({ openIssues: [issue(1, ["ready"])], runs: [failed] })).toEqual([]);
    expect(asked({ closedIssues: openIssues, runs: [failed] })).toEqual([]);
    // Two issues with the same title share their runs.
    const twins = [...openIssues, issue(2, ["in-progress"], { title: "Issue 1" })];
    expect(asked({ openIssues: twins, runs: [failed] })).toEqual([5]);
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
    ["a failed check", pull(2, [check("ci", "FAILURE")], branch), "review", "Checks failed", "ci"],
    [
      "a conflict",
      pull(2, [], { ...branch, mergeable: "CONFLICTING" }),
      "review",
      "Merge conflict",
      "with debug",
    ],
    ["a draft by Claude", pull(2, [], { ...branch, isDraft: true }), "review", "Draft", null],
    ["everything green", pull(2, [check("ci", "SUCCESS")], branch), "review", "In review", "into debug"],
  ])("%s", (_name, p, stage, status, detail) => {
    expect(withPull(p)).toMatchObject({ number: 1, stage, status, detail, pull: { number: 2 } });
  });

  test("open review comments", () => {
    const open = { isResolved: false, isOutdated: false };
    const status = (...nodes: (typeof open)[]) =>
      withPull(pull(2, [], { ...branch, reviewThreads: { nodes } })).status;
    expect(status(open, { ...open, isResolved: true })).toBe("1 review comment");
    expect(status(open, open, { ...open, isOutdated: true })).toBe("2 review comments");
  });

  test("a failed check is named, and several are counted", () => {
    const failing = (...names: string[]) =>
      withPull(
        pull(
          2,
          names.map((name) => check(name, "FAILURE")),
          branch,
        ),
      );
    expect(failing("ci")).toMatchObject({ stuck: true, stuckReason: "ci failed", detail: "ci" });
    expect(failing("ci", "lint")).toMatchObject({ stuckReason: "2 checks failed", detail: "ci, lint" });
  });

  test("goes back to coding while Claude fixes it", () => {
    const failing = pull(2, [check("ci", "FAILURE")], branch);
    expect(withPull(failing, { runs: [run(5, "PR 2")] })).toMatchObject({
      stage: "coding",
      status: "Fixing the PR",
    });
  });

  test("the auto-merge job is not a check to wait for", () => {
    expect(withPull(pull(2, [check("auto-merge", null)], branch)).status).toBe("In review");
  });
});

describe("a run that waits for a runner", () => {
  const SECOND = 1 / 60;
  const url = (id: number) => `https://github.com/o/app/actions/runs/${id}`;
  const warning = (id: number, name: string, minutes: number) => ({
    stuck: true,
    stuckReason: "waiting for runner",
    stale: false,
    status: "Waiting for runner",
    detail: `${name} still queued`,
    since: ago(minutes),
    runUrl: url(id),
  });
  const ready = issue(1, ["ready"]);
  const working = issue(1, ["in-progress"]);
  const next = { name: "Next issue", event: "issues" };
  const onPull = (name: string) => ({ name, event: "pull_request", head_branch: branch.headRefName });

  test("changes nothing for two minutes, then warns", () => {
    const waiting = (minutes: number, more = {}) => [queuedRun(5, "Issue 1", minutes, more)];
    const checks = [check("ci", null)];
    const states = (minutes: number) => [
      only({ openIssues: [ready], runs: waiting(minutes, next) }),
      only({ openIssues: [working], runs: waiting(minutes) }),
      only({ openPulls: [pull(2, checks, branch)], runs: waiting(minutes, onPull("CI")) }),
    ];
    const normal = [
      { stage: "queued", status: "Next", stuck: false, runUrl: null },
      { stage: "coding", status: "Starting", stuck: false, runUrl: url(5) },
      { stage: "review", status: "Checks running", detail: "ci", stuck: false, runUrl: null },
    ];
    expect(states(0)).toMatchObject(normal);
    expect(states(2 - SECOND)).toMatchObject(normal);
    // Even the one in the queue: a run is there for it.
    const stuck = [
      { stage: "coding", ...warning(5, "Next issue", 2) },
      { stage: "coding", ...warning(5, "Claude Code", 2) },
      { stage: "review", ...warning(5, "CI", 2) },
    ];
    expect(states(2)).toMatchObject(stuck);
  });

  test("warns on a ready issue, which leaves the queue and still opens its own page", () => {
    const { items } = build({
      openIssues: [ready, issue(7, ["ready"])],
      runs: [queuedRun(5, "Issue 1", 4, next)],
      workflow: "--model claude-opus-5-6",
    });
    expect(items).toMatchObject([
      { number: 1, url: ready.url, agent: null, ...warning(5, "Next issue", 4) },
      { number: 7, status: "Next" },
    ]);
  });

  test("warns when Claude's own run waits, on an issue or a pull request, and still names Claude", () => {
    const claude = { agent: { name: "Claude Code" }, ...warning(5, "Claude Code", 3) };
    expect(only({ openIssues: [working], runs: [queuedRun(5, "Issue 1", 3)] })).toMatchObject(claude);
    expect(only({ openPulls: [pull(2)], runs: [queuedRun(5, "PR 2", 3)] })).toMatchObject(claude);
    // A retry after a failure: the failure is the old news.
    const failed = run(4, "Issue 1", { status: "completed", conclusion: "failure", created_at: ago(60) });
    expect(only({ openIssues: [working], runs: [failed, queuedRun(5, "Issue 1", 3)] })).toMatchObject(claude);
    expect(only({ openIssues: [working], runs: [failed, queuedRun(5, "Issue 1", 3, next)] })).toMatchObject(
      warning(5, "Next issue", 3),
    );
  });

  test.each(["CI", "Claude Code Review", "Auto-merge Claude PRs into debug"])(
    "warns when %s waits on a pull request, found by its branch or its title",
    (name) => {
      const openPulls = [pull(2, [check("ci", null)], branch)];
      const byBranch = queuedRun(5, "Something else", 3, onPull(name));
      const byTitle = queuedRun(5, "PR 2", 3, { name });
      for (const stuck of [byBranch, byTitle]) {
        for (const openIssues of [[], [working]]) {
          expect(only({ openIssues, openPulls, runs: [stuck] })).toMatchObject({
            pull: { number: 2 },
            ...warning(5, name, 3),
          });
        }
      }
    },
  );

  test("goes back to normal once the run has a runner, or is over", () => {
    const issueWith = (more = {}) =>
      only({ openIssues: [working], runs: [queuedRun(5, "Issue 1", 9, more)] });
    expect(issueWith()).toMatchObject(warning(5, "Claude Code", 9));
    expect(issueWith({ status: "in_progress" })).toMatchObject({
      stage: "coding",
      status: "Coding",
      stuck: false,
      runUrl: url(5),
    });
    expect(issueWith({ status: "completed", conclusion: "success" })).toMatchObject({
      stage: "coding",
      status: "In progress",
      stuck: false,
      runUrl: null,
    });

    const pullWith = (conclusion: string | null, more = {}) =>
      only({
        openPulls: [pull(2, [check("ci", conclusion)], branch)],
        runs: [queuedRun(5, "PR 2", 9, { ...onPull("CI"), ...more })],
      });
    expect(pullWith(null)).toMatchObject(warning(5, "CI", 9));
    expect(pullWith(null, { status: "in_progress" })).toMatchObject({
      stage: "review",
      status: "Checks running",
      stuck: false,
    });
    expect(pullWith("SUCCESS", { status: "completed", conclusion: "success" })).toMatchObject({
      stage: "review",
      status: "In review",
      stuck: false,
    });
  });

  test("counts from the rerun, not from the first try", () => {
    const rerun = (minutes: number) =>
      only({
        openPulls: [pull(2, [], branch)],
        runs: [queuedRun(5, "PR 2", 90, { ...onPull("Claude Code Review"), run_started_at: ago(minutes) })],
      });
    expect(rerun(1)).toMatchObject({ status: "In review", stuck: false });
    expect(rerun(3)).toMatchObject(warning(5, "Claude Code Review", 3));
  });

  test("names the newest of several, whatever their order", () => {
    const runs = [
      queuedRun(5, "PR 2", 8, onPull("CI")),
      queuedRun(6, "PR 2", 3, onPull("Claude Code Review")),
    ];
    for (const order of [runs, [...runs].reverse()]) {
      expect(only({ openPulls: [pull(2, [], branch)], runs: order })).toMatchObject(
        warning(6, "Claude Code Review", 3),
      );
    }
  });

  test("a run that waits for something else, or of another task, is not one", () => {
    for (const status of ["pending", "waiting", "requested"]) {
      const runs = [queuedRun(5, "Issue 1", 9, { ...next, status })];
      expect(only({ openIssues: [ready], runs })).toMatchObject({ status: "Next", stuck: false });
    }
    const runs = [queuedRun(5, "Issue 8", 9, next), queuedRun(6, "Next issue", 9, next)];
    expect(only({ openIssues: [ready], runs })).toMatchObject({ status: "Next", stuck: false });
  });

  test("Claude at work comes before it, even in an older run, but not a run that was just queued", () => {
    const coding = run(4, "Issue 1", { created_at: ago(20), run_started_at: ago(20) });
    for (const stuck of [queuedRun(5, "Issue 1", 3), queuedRun(5, "Issue 1", 3, next)]) {
      expect(only({ openIssues: [working], runs: [stuck, coding] })).toMatchObject({
        stage: "coding",
        status: "Coding",
        runUrl: url(4),
      });
    }
    const openPulls = [pull(2, [check("ci", null)], branch)];
    const ci = queuedRun(5, "PR 2", 5, onPull("CI"));
    expect(only({ openPulls, runs: [ci, run(6, "PR 2")] }).status).toBe("Fixing the PR");
    expect(only({ openPulls, runs: [ci, queuedRun(6, "PR 2", 0)] })).toMatchObject(warning(5, "CI", 5));
  });

  test("a failed check and a conflict come before it, a draft does not", () => {
    const withStuck = (p: RawPull, name = "CI") => ({
      openPulls: [p],
      runs: [queuedRun(5, "PR 2", 3, onPull(name))],
    });
    const failing = pull(2, [check("lint", "FAILURE")], branch);
    const conflict = pull(2, [], { ...branch, mergeable: "CONFLICTING" });
    for (const openIssues of [[], [working]]) {
      for (const name of ["CI", "Claude Code"]) {
        expect(only({ openIssues, ...withStuck(failing, name) })).toMatchObject({
          status: "Checks failed",
          detail: "lint",
          runUrl: null,
        });
        expect(only({ openIssues, ...withStuck(conflict, name) })).toMatchObject({
          status: "Merge conflict",
          runUrl: null,
        });
      }
    }
    const draft = pull(2, [], { ...branch, isDraft: true });
    expect(only(withStuck(draft))).toMatchObject(warning(5, "CI", 3));
  });

  test("a question for Clément comes before it, until Claude is called again", () => {
    const openIssues = [issue(1, ["blocked"])];
    expect(only({ openIssues, runs: [queuedRun(5, "Issue 1", 3, next)] })).toMatchObject({
      status: "Blocked",
      stuckReason: "blocked",
      runUrl: null,
    });
    expect(only({ openIssues, runs: [queuedRun(5, "Issue 1", 3)] })).toMatchObject(
      warning(5, "Claude Code", 3),
    );
  });
});

describe("a task where nothing moves anymore", () => {
  const HOURS = 60;
  const DAYS = 24 * HOURS;
  const MINUTE_BEFORE = -1;
  const stuck = (reason: string) => ({ stuck: true, stuckReason: reason, stale: true });
  const fine = { stuck: false, stuckReason: null, stale: false };

  test("is stuck after two hours without progress, and keeps its stage", () => {
    const quiet = (minutes: number) =>
      only({ openIssues: [issue(1, ["in-progress"], { updatedAt: ago(minutes) })] });
    expect(quiet(2 * HOURS + MINUTE_BEFORE)).toMatchObject({ stage: "coding", ...fine });
    expect(quiet(2 * HOURS)).toMatchObject({ stage: "coding", ...stuck("no progress for 2h") });
    expect(quiet(23.9 * HOURS)).toMatchObject(stuck("no progress for 23h"));
    expect(quiet(3 * DAYS)).toMatchObject(stuck("no progress for 3d"));
  });

  test("moves as long as its run, its issue, Claude's checklist or its pull request does", () => {
    const old = { created_at: ago(3 * HOURS), run_started_at: ago(3 * HOURS), updated_at: ago(3 * HOURS) };
    const line = (moved: { run?: number; issue?: number; comment?: number }) => {
      const comment = { author: { login: "claude" }, body: "- [ ] Build", createdAt: ago(3 * HOURS) };
      const nodes = [{ ...comment, updatedAt: ago(moved.comment ?? 3 * HOURS) }];
      return only({
        openIssues: [
          issue(1, ["in-progress"], { updatedAt: ago(moved.issue ?? 3 * HOURS), comments: { nodes } }),
        ],
        runs: [run(5, "Issue 1", { ...old, updated_at: ago(moved.run ?? 3 * HOURS) })],
      });
    };
    // It leads to the run, which has not ended.
    expect(line({})).toMatchObject({ ...stuck("no progress for 3h"), runUrl: expect.stringMatching(/5$/) });
    for (const moved of [{ run: 5 }, { issue: 5 }, { comment: 5 }]) expect(line(moved)).toMatchObject(fine);

    const fixing = (pushed: number) =>
      only({ openPulls: [pull(2, [], { updatedAt: ago(pushed) })], runs: [run(5, "PR 2", old)] });
    expect(fixing(3 * HOURS)).toMatchObject({ stage: "coding", ...stuck("no progress for 3h") });
    expect(fixing(5)).toMatchObject({ stage: "coding", ...fine });
  });

  test("a review takes the time it takes, and so does the queue", () => {
    const times = { createdAt: ago(9 * DAYS), updatedAt: ago(9 * DAYS) };
    for (const p of [pull(2, [], times), pull(2, [check("ci", null)], times)]) {
      expect(only({ openPulls: [p] })).toMatchObject({ stage: "review", ...fine });
    }
    expect(only({ openIssues: [issue(1, ["ready"], times)] })).toMatchObject({ stage: "queued", ...fine });
  });

  test("a draft is stuck after three days, whoever made it", () => {
    for (const headRefName of ["feature", branch.headRefName]) {
      const draft = (minutes: number, more: Partial<RepoData> = {}) =>
        only({
          openPulls: [pull(2, [], { headRefName, isDraft: true, createdAt: ago(minutes) })],
          ...more,
        });
      expect(draft(3 * DAYS + MINUTE_BEFORE)).toMatchObject({ stage: "review", status: "Draft", ...fine });
      expect(draft(3 * DAYS)).toMatchObject({ stage: "review", ...stuck("draft for 3 days") });
      expect(draft(6.5 * DAYS)).toMatchObject(stuck("draft for 6 days"));
      // Claude is at work on it.
      expect(draft(6 * DAYS, { runs: [run(5, "PR 2")] })).toMatchObject({ stage: "coding", ...fine });
    }
  });

  test("what GitHub says for sure comes before the time", () => {
    const old = { created_at: ago(9 * HOURS), run_started_at: ago(9 * HOURS), updated_at: ago(8 * HOURS) };
    const failed = run(5, "Issue 1", { ...old, status: "completed", conclusion: "cancelled" });
    const quiet = { updatedAt: ago(8 * HOURS) };
    expect(only({ openIssues: [issue(1, ["in-progress"], quiet)], runs: [failed] })).toMatchObject({
      stuckReason: "run cancelled",
      stale: false,
    });
    expect(only({ openIssues: [issue(1, ["blocked"], quiet)] })).toMatchObject({
      stuckReason: "blocked",
      stale: false,
    });
  });
});

describe("the noise of a repo", () => {
  const bots = ["dependabot", "renovate[bot]"].map((login) => ({ __typename: "Bot", login }));
  const merged = { state: "MERGED" as const, mergedAt: ago(5) };

  test("leaves no line: neither the pull requests of the bots nor the merge queue", () => {
    for (const author of bots) {
      const noise = { author, headRefName: "deps/vite-8" };
      expect(build({ openPulls: [pull(2, [check("ci", "FAILURE")], noise)] }).items).toEqual([]);
      expect(build({ closedPulls: [pull(2, [], { ...noise, ...merged })] }).items).toEqual([]);
    }
    const queue = { headRefName: "gh-readonly-queue/main/pr-12-3f2a" };
    expect(build({ openPulls: [pull(2, [], queue)] }).items).toEqual([]);
    // The one next to it stays, and only that one.
    const openPulls = [pull(2, [], { author: bots[0] }), pull(3)];
    expect(only({ openPulls }).number).toBe(3);
  });

  test("does not reach the line of someone's work", () => {
    // Renovate copies the release notes, which name the issues of another repo.
    const notes = pull(2, [], { author: bots[1], body: "Fixes #1" });
    expect(only({ openIssues: [issue(1, ["in-progress"])], openPulls: [notes] })).toMatchObject({
      number: 1,
      stage: "coding",
      ref: "#1",
    });
    const inQueue = queuedRun(5, "PR 3", 9, { name: "CI", head_branch: "gh-readonly-queue/main/pr-3-3f2a" });
    expect(only({ openPulls: [pull(3)], runs: [inQueue] })).toMatchObject({
      status: "In review",
      stuck: false,
    });
  });
});

describe("the five workflows", () => {
  const you = { __typename: "User", login: "ClementGeyer", name: "Clément Geyer" };
  const tom = { __typename: "User", login: "tomb", name: "Tom Berg" };
  const CLAUDE = "x\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>";
  const signatures = (message: string) => ({ nodes: [{ commit: { message, author: { user: tom } } }] });
  /** "stage / ref / person / AI" of each line, then what was pushed by hand. */
  const lines = (more: Partial<RepoData>) => {
    const { items, handCommits } = buildProject(repo(more), NOW, "clementgeyer");
    const line = items.map((i) => [i.stage, i.ref, i.person?.name, i.agent?.name].join(" / "));
    return [...line, ...(handCommits ? [`${handCommits.person?.name} by hand`] : [])];
  };

  test("1. an issue given to an Actions agent, up to its pull request", () => {
    const openIssues = [issue(1, ["in-progress"])];
    const mine = run(5, "Issue 1", { triggering_actor: { login: "ClementGeyer", type: "User" } });
    expect(lines({ openIssues, runs: [mine] })).toEqual(["coding / #1 / You / Claude Code"]);
    const openPulls = [pull(2, [], { ...branch, author: { __typename: "User", login: "claude" } })];
    const runs = [{ ...mine, status: "completed", conclusion: "success" }];
    expect(lines({ openIssues, openPulls, runs })).toEqual(["review / PR #2 / You / Claude Code"]);
  });

  test("2. commits that a local agent pushes to a branch, and 5. those of a person", () => {
    const commits = [commit("b", 5, you, CLAUDE), commit("a", 9, tom)];
    expect(lines({ branches: [gitBranch("main", commits)] })).toEqual([
      "coding / main / You / Claude Code",
      "Tom by hand",
    ]);
  });

  test("3. a pull request that a person opens with a local agent, told by its commits or its branch", () => {
    for (const more of [{ signatures: signatures(CLAUDE) }, { headRefName: "claude/fix-login" }]) {
      const opened = pull(2, [], { author: tom, ...more });
      expect(lines({ openPulls: [opened] })).toEqual(["review / PR #2 / Tom / Claude Code"]);
      const merged = { ...opened, state: "MERGED" as const, mergedAt: ago(5) };
      expect(lines({ closedPulls: [merged] })).toEqual(["merged / PR #2 / Tom / Claude Code"]);
    }
  });

  test.each(AGENT_TOOLS.flatMap((t) => t.appSlugs.map((slug) => [slug, t.name])))(
    "4. a pull request that the cloud agent %s opens, whatever its branch",
    (login, name) => {
      const opened = pull(2, [], {
        author: { __typename: "Bot", login },
        assignees: { nodes: [tom] },
        headRefName: "feat/x",
      });
      expect(lines({ openPulls: [opened] })).toEqual([`review / PR #2 / Tom / ${name}`]);
    },
  );

  test("a pull request without any AI is still the line of who opened it", () => {
    expect(lines({ openPulls: [pull(2, [], { author: tom })] })).toEqual(["review / PR #2 / Tom / "]);
  });
});

describe("the merge queue", () => {
  const sarah = { __typename: "User", login: "sarahc", name: "Sarah Chen" };
  const tom = { __typename: "User", login: "tomb", name: "Tom Berg" };
  const copilot = { __typename: "Bot", login: "copilot-swe-agent" };
  const mergeQueueEntry = { enqueuer: tom, enqueuedAt: ago(3) };
  const checks = run(5, "ci.yml", {
    name: "CI",
    head_branch: "gh-readonly-queue/main/pr-2-3f2a",
    triggering_actor: { login: "tomb", type: "User" },
  });

  test("is where a pull request waits, and its tooltip says who put it there", () => {
    const waiting = pull(2, [check("optional", "FAILURE")], { author: sarah, mergeQueueEntry });
    expect(only({ openPulls: [waiting], runs: [checks] })).toMatchObject({
      stage: "review",
      status: "In merge queue",
      detail: "queued by Tom",
      since: ago(3),
      stuck: false,
      person: { name: "Sarah" },
    });
    const [item] = buildProject(repo({ openPulls: [waiting] }), NOW, "tomb").items;
    expect(item?.detail).toBe("queued by you");
  });

  test("names the person of a cloud agent when nothing else does, until after the merge", () => {
    const byBot = { author: copilot };
    const merged = pull(2, [], { ...byBot, state: "MERGED", mergedAt: ago(1) });
    for (const more of [
      { openPulls: [pull(2, [], { ...byBot, mergeQueueEntry })] },
      { closedPulls: [merged], runs: [checks] },
    ]) {
      // Its temporary branch never has a line.
      expect(only(more)).toMatchObject({
        ref: "PR #2",
        person: { login: "tomb" },
        agent: { name: "Copilot" },
      });
    }
  });
});

test("a pull request from the main branch of a fork has nothing to do with the runs of main", () => {
  const openPulls = [
    pull(2, [], {
      headRefName: "main",
      headRepository: { nameWithOwner: "ann-o/app" },
      author: { login: "ann-o" },
    }),
  ];
  const waiting = queuedRun(5, "Deploy", 9, { name: "CI", event: "push", head_branch: "main" });
  const line = { key: "o/app#2", repo: "o/app", ref: "PR #2", person: { login: "ann-o" } };
  expect(only({ openPulls, runs: [waiting] })).toMatchObject({ ...line, status: "In review", stuck: false });
  const own = { ...waiting, head_repository: { full_name: "ann-o/app" } };
  expect(only({ openPulls, runs: [own] })).toMatchObject({ ...line, stuckReason: "waiting for runner" });
});

test("a pull request without an issue gets its own line", () => {
  const item = only({ openPulls: [pull(4, [], { title: "Promote debug to main", baseRefName: "main" })] });
  expect(item).toMatchObject({ number: 4, status: "In review", detail: "into main", ref: "PR #4" });
});

test("merged work stays for a day, on one line", () => {
  const closed = (n: number, minutes: number) => issue(n, [], { closedAt: ago(minutes) });
  const merged = pull(2, [], { ...branch, state: "MERGED", mergedAt: ago(60) });
  const { items } = build({ closedIssues: [closed(1, 59), closed(8, 3000)], closedPulls: [merged] });
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ number: 1, stage: "merged", status: "Merged", pull: { number: 2 } });
});

describe("an open issue whose pull request is merged", () => {
  const working = issue(1, ["in-progress"]);
  const mergedPull = (minutes: number, more: Partial<RawPull> = {}) =>
    pull(2, [], { ...branch, state: "MERGED", mergedAt: ago(minutes), ...more });
  const over = { status: "completed", conclusion: "success", created_at: ago(40), run_started_at: ago(40) };
  /** Each line as "number status", in the order of the dock. */
  const lines = (more: Partial<RepoData>) => build(more).items.map((i) => `${i.number} ${i.status}`);

  test.each([
    ["its branch", branch],
    ["the words of its body", { headRefName: "feature", body: "Closes #1" }],
    ["GitHub", { headRefName: "feature", closingIssuesReferences: references(1) }],
  ])("is one merged line before a workflow closes it, linked by %s", (_name, link) => {
    const signatures = { nodes: [{ commit: { message: "x\n\nCo-Authored-By: Claude Sonnet 5.5 <a@b>" } }] };
    const item = only({
      openIssues: [working],
      closedPulls: [mergedPull(0.1, { ...link, signatures })],
      runs: [run(5, "Issue 1", over)],
      workflow: "--model claude-opus-5-6 --effort xhigh",
    });
    expect(item).toMatchObject({
      key: "o/app#1",
      number: 1,
      title: "Issue 1",
      url: working.url,
      stage: "merged",
      status: "Merged",
      detail: "into debug",
      since: ago(0.1),
      agent: { name: "Claude Code", model: "Sonnet 5.5", effort: "xhigh" },
      pull: { number: 2, url: "https://github.com/o/app/pull/2" },
      ref: "PR #2",
    });
  });

  test("the other workflows do not keep it open, even with the title of the issue", () => {
    const names = ["Auto-merge Claude PRs into debug", "Claude Code Review", "CI"];
    const runs = names.map((name, i) => run(5 + i, "Issue 1", { name }));
    expect(lines({ openIssues: [working], closedPulls: [mergedPull(0.1)], runs })).toEqual(["1 Merged"]);
  });

  test("is one line with several merged pull requests, and one line per issue of a single one", () => {
    const twice = [mergedPull(90), mergedPull(5, { number: 3 })];
    expect(only({ openIssues: [working], closedPulls: twice })).toMatchObject({
      number: 1,
      pull: { number: 3 },
    });
    const both = mergedPull(5, { body: "Closes #1, closes #4" });
    const openIssues = [working, issue(4, ["in-progress"])];
    expect(lines({ openIssues, closedPulls: [both] })).toEqual(["1 Merged", "4 Merged"]);
  });

  test("leaves after a day, like the rest of the merged work", () => {
    const linesAfter = (minutes: number) =>
      lines({ openIssues: [working], closedPulls: [mergedPull(minutes)], runs: [] });
    expect(linesAfter(24 * 60 - 1)).toEqual(["1 Merged"]);
    expect(linesAfter(24 * 60)).toEqual([]);
  });

  test("stays open when the pull request was closed without a merge", () => {
    const closed = mergedPull(5, { state: "CLOSED", mergedAt: null });
    expect(lines({ openIssues: [working], closedPulls: [closed] })).toEqual(["1 In progress"]);
    // An older merge still counts behind it.
    const closedPulls = [{ ...closed, number: 3 }, mergedPull(5)];
    expect(lines({ openIssues: [working], closedPulls })).toEqual(["1 Merged"]);
  });

  describe("reopened", () => {
    const DAYS = 24 * 60;
    const old = [mergedPull(3 * DAYS)];

    test("shows Claude's new run, whether it waits, works or failed", () => {
      const status = (r: ReturnType<typeof run>) =>
        lines({ openIssues: [working], closedPulls: old, runs: [r] });
      expect(status(queuedRun(5, "Issue 1", 1))).toEqual(["1 Starting"]);
      expect(status(queuedRun(5, "Issue 1", 3))).toEqual(["1 Waiting for runner"]);
      expect(status(run(5, "Issue 1"))).toEqual(["1 Coding"]);
      expect(status(run(5, "Issue 1", { status: "completed", conclusion: "failure" }))).toEqual([
        "1 Run failed",
      ]);
    });

    test("shows the new pull request", () => {
      const openPulls = [pull(3, [], { headRefName: "claude/issue-1-again" })];
      expect(only({ openIssues: [working], openPulls, closedPulls: old })).toMatchObject({
        number: 1,
        status: "In review",
        pull: { number: 3 },
      });
    });

    test("keeps its place in the queue", () => {
      expect(lines({ openIssues: [issue(1, ["ready"])], closedPulls: old })).toEqual(["1 Next"]);
    });

    test("shows a question asked after the merge, not one from before it", () => {
      const asked = (minutes: number) => {
        const nodes = [{ author: { login: "claude" }, body: "Which one?", createdAt: ago(minutes) }];
        return [issue(1, ["blocked"], { comments: { nodes } })];
      };
      expect(only({ openIssues: asked(60), closedPulls: old })).toMatchObject({
        status: "Blocked",
        detail: "Which one?",
      });
      expect(lines({ openIssues: asked(60), closedPulls: [mergedPull(1)] })).toEqual(["1 Merged"]);
    });

    test("leaves a recent merge on its own line", () => {
      const more = { openIssues: [working], closedPulls: [mergedPull(60)], runs: [run(5, "Issue 1")] };
      expect(lines(more)).toEqual(["1 Coding", "2 Merged"]);
    });
  });
});

test("names the AI while it codes, on its PR and once merged", () => {
  const workflow = "--model claude-opus-5-6";
  const signatures = { nodes: [{ commit: { message: "x\n\nCo-Authored-By: Claude Sonnet 5.5 <a@b>" } }] };
  const working = issue(1, ["in-progress"]);
  expect(only({ openIssues: [working], runs: [run(1, "Issue 1")], workflow }).agent).toEqual({
    name: "Claude Code",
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
      name: "Claude Code",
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
    const agent = { name: "Claude Code", model: "Sonnet 5.5", effort: "xhigh" };
    expect(everywhere("Claude Sonnet 5.5").map((i) => i.agent)).toEqual([agent, agent, agent, agent]);
  });

  test("is never given to another AI", () => {
    const agent = { name: "Codex", model: null, effort: null };
    expect(everywhere("Codex").map((i) => i.agent)).toEqual([agent, agent, agent, agent]);
  });
});

test("an issue names the cloud agent that commented on it, unless it is in the queue or Claude is on it", () => {
  const devin = { author: { login: "devin-ai-integration" }, body: "On it.", createdAt: ago(20) };
  const on = (label: string, more: Partial<RepoData> = {}) =>
    only({ openIssues: [issue(1, [label], { comments: { nodes: [devin] } })], ...more }).agent?.name;
  expect(on("in-progress")).toBe("Devin");
  expect(on("ready")).toBeUndefined();
  expect(on("in-progress", { runs: [run(5, "Issue 1")] })).toBe("Claude Code");
  // A pull request says by itself who made it.
  expect(on("in-progress", { openPulls: [pull(2, [], { body: "Closes #1" })] })).toBeUndefined();
});

test("names no AI for queued work, or when nobody signed", () => {
  const done = run(1, "Issue 1", { status: "completed", conclusion: "success" });
  expect(only({ openIssues: [issue(1, ["ready"])], runs: [done] }).agent).toBeNull();
  expect(only({ openIssues: [issue(1, ["in-progress"])] }).agent).toBeNull();
  expect(only({ openPulls: [pull(3)] }).agent).toBeNull();
});

describe("the person on a line", () => {
  const sarah = { __typename: "User", login: "sarahc", name: "Sarah Chen" };
  const claude = { __typename: "User", login: "claude", name: "Claude" };
  const working = issue(1, ["in-progress"]);
  const by = (login: string, more: Partial<RawRun> = {}) =>
    run(5, "Issue 1", {
      triggering_actor: { login, type: login.endsWith("[bot]") ? "Bot" : "User" },
      ...more,
    });
  const personOf = (more: Partial<RepoData>, viewer: string | null = "ClementGeyer") => {
    const [item] = buildProject(repo(more), NOW, viewer).items;
    return item?.person;
  };
  const you = { login: "ClementGeyer", name: "You" };

  test("is who started the run, while it codes, on its pull request and once merged", () => {
    const over = by("ClementGeyer", { status: "completed", conclusion: "success", created_at: ago(40) });
    const mine = { ...branch, author: claude };
    const merged = pull(2, [], { ...mine, state: "MERGED", mergedAt: ago(5) });
    const closed = issue(1, [], { closedAt: ago(5) });
    for (const more of [
      { openIssues: [working], runs: [by("ClementGeyer")] },
      { openIssues: [working], openPulls: [pull(2, [], mine)], runs: [over] },
      { openIssues: [working], closedPulls: [merged], runs: [over] },
      { closedIssues: [closed], closedPulls: [merged], runs: [over] },
    ]) {
      expect(personOf(more)).toEqual(you);
    }
    expect(personOf({ openIssues: [working], runs: [by("ClementGeyer")] }, null)?.name).toBe("ClementGeyer");
  });

  test("is who called Claude again on a pull request, while that run is live", () => {
    const openPulls = [pull(2, [], { ...branch, author: sarah })];
    const again = by("tomb", { id: 6, display_title: "PR 2" });
    expect(personOf({ openPulls, runs: [again] })?.login).toBe("tomb");
    expect(personOf({ openPulls, runs: [{ ...again, status: "completed" }] })?.name).toBe("Sarah");
  });

  test("has the same name when Actions only gives the login", () => {
    const openPulls = [pull(2, [], { title: "Issue 1", author: sarah })];
    expect(personOf({ openPulls, runs: [by("SarahC")] })?.name).toBe("Sarah");
  });

  test("is who called Claude in a comment when a bot started the run", () => {
    const comments = {
      nodes: [
        { author: sarah, body: "@claude implement this issue", createdAt: ago(9) },
        { author: claude, body: "- [ ] Read", createdAt: ago(8) },
      ],
    };
    const openIssues = [issue(1, ["in-progress"], { comments })];
    expect(personOf({ openIssues, runs: [by("github-actions[bot]")] })).toEqual({
      login: "sarahc",
      name: "Sarah",
    });
  });

  test("is who put the trigger label when a bot started the run, also once the issue is closed", () => {
    const tom = { __typename: "User", login: "tomb", name: "Tom Berg" };
    const labelEvents = {
      nodes: [
        { actor: sarah, createdAt: ago(9), label: { name: "ready" } },
        { actor: tom, createdAt: ago(8), label: { name: "design" } },
      ],
    };
    const runs = [by("github-actions[bot]")];
    expect(personOf({ openIssues: [issue(1, ["in-progress"], { labelEvents })], runs })?.name).toBe("Sarah");
    const closedIssues = [issue(1, [], { labelEvents, closedAt: ago(5) })];
    const merged = pull(2, [], { ...branch, author: claude, state: "MERGED", mergedAt: ago(5) });
    expect(personOf({ closedIssues, closedPulls: [merged] })?.name).toBe("Sarah");
  });

  test("is who opened a pull request from their own branch, even for an issue that someone else labelled", () => {
    const tom = { __typename: "User", login: "tomb", name: "Tom Berg" };
    const labelEvents = { nodes: [{ actor: sarah, createdAt: ago(9), label: { name: "ready" } }] };
    const openIssues = [issue(1, ["in-progress"], { labelEvents })];
    const given = run(5, "Issue 1", {
      ...{ status: "completed", conclusion: "failure", created_at: ago(90) },
      triggering_actor: { login: "sarahc", type: "User" },
    });
    const person = (more: Partial<RawPull>, runs: RawRun[] = []) =>
      personOf({ openIssues, openPulls: [pull(2, [], { author: tom, body: "Closes #1", ...more })], runs })
        ?.name;
    for (const headRefName of ["fix-login", "claude/fix-login"]) {
      expect(person({ headRefName }, [given]), headRefName).toBe("Tom");
    }
    // Claude worked on the issue, and Tom only clicked "Create PR".
    expect(person(branch)).toBe("Sarah");
    expect(person(branch, [given])).toBe("Sarah");
  });

  test("is the author of a pull request by hand, and nobody when GitHub names nobody", () => {
    expect(personOf({ openPulls: [pull(3, [], { author: sarah })] })?.name).toBe("Sarah");
    expect(personOf({ openPulls: [pull(3, [], branch)] })).toBeNull();
    expect(personOf({ openIssues: [issue(1, ["ready"])] })).toBeNull();
  });
});

test("links issues from the branch, the body and GitHub", () => {
  const p = pull(9, [], {
    headRefName: "claude/issue-3-x",
    body: "Closes #4, fixes: #5. See #6.",
    closingIssuesReferences: references(7),
  });
  expect(linkedIssues(p, "o/app").sort()).toEqual([3, 4, 5, 7]);
  // An issue of another repo has the number of one here, and so does one that the branch of a fork names.
  const elsewhere = { ...p, body: "", closingIssuesReferences: references(7, "o/tracker") };
  expect(linkedIssues(elsewhere, "o/app")).toEqual([3]);
  const fork = { headRepository: { nameWithOwner: "ann-o/app" } };
  expect(linkedIssues({ ...elsewhere, ...fork }, "o/app")).toEqual([]);
  expect(linkedIssues({ ...p, ...fork }, "o/app").sort()).toEqual([4, 5, 7]);
  expect(linkedIssues({ ...elsewhere, ...fork, closingIssuesReferences: null }, "o/app")).toEqual([]);
});

describe("the branch of an AI agent", () => {
  const AGENTS = AGENT_TOOLS.flatMap((t) => t.branchPrefixes).map((prefix) => prefix.replace(/\/$/, ""));
  const OTHERS = ["feature/issue-3-x", "my-claude/issue-3-x", "claude-issue-3-x", "issue-3-x"];
  const linked = (headRefName: string, more: Partial<RawPull> = {}) =>
    linkedIssues(pull(9, [], { headRefName, ...more }), "o/app");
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
    const more = { body: "Closes #4", closingIssuesReferences: references(7) };
    expect(linked(`${agent}/fix-x`, more).sort()).toEqual([4, 7]);
  });

  test.each(AGENTS)("a draft by %s is a draft like any other", (agent) => {
    for (const rest of ["issue-3-x", "fix-x"]) expect(draft(`${agent}/${rest}`)).toEqual(["review", "Draft"]);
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

test("projects are in the order of their work, whether it moves or not", () => {
  const named = (name: string, more: Partial<RepoData>) =>
    buildProject(repo({ repo: `o/${name}`, ...more }), NOW);
  const sorted = sortProjects([
    named("quiet", {}),
    named("queued", { openIssues: [issue(1, ["ready"])] }),
    named("reviewed", { openPulls: [pull(1)] }),
    named("stuck", { openIssues: [issue(1, ["blocked"]), issue(2, ["ready"])] }),
    named("coded", { openIssues: [issue(1, ["in-progress"])] }),
    named("finished", { closedIssues: [issue(1, [], { closedAt: ago(5) })] }),
    named("calm", {}),
  ]);
  const order = ["coded", "stuck", "reviewed", "queued", "finished", "calm", "quiet"];
  expect(sorted.map((p) => p.name)).toEqual(order);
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
