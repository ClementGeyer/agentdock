import { describe, expect, test } from "vitest";
import type { RawActor, RawCommit } from "../github/types";
import { AGENT_TOOLS, NOISE_BOTS } from "./agents.config";
import {
  branchIssue,
  commitAuthor,
  type IssueEvent,
  isMergeQueueBranch,
  isNoiseBot,
  isOnHead,
  knownNames,
  launchedBy,
  pullCommits,
  queuedBy,
  toPerson,
  withoutNoise,
} from "./attribution";
import { ago, branch, commit as branchCommit, issue, pull, repo, run } from "./fixtures";

const user = (login: string, name: string | null = null): RawActor => ({ __typename: "User", login, name });
const sarah = user("sarahc", "Sarah Chen");
const tom = user("tomb", "Tom Berg");
const ann = user("ann-o", "Ann Otter");
const copilot: RawActor = { __typename: "Bot", login: "copilot-swe-agent" };
/** An account of type "User" on GitHub, like a person. */
const claude = user("claude", "Claude");

const commit = (author: RawActor | null, message = "x"): RawCommit => ({ message, author: { user: author } });
const signedWith = (...trailers: string[]) => `feat: x\n\n${trailers.join("\n")}`;
const list = (...commits: RawCommit[]) => ({ nodes: commits.map((c) => ({ commit: c })) });

describe("the author of a commit", () => {
  test("is the account that GitHub links to the email", () => {
    expect(commitAuthor(commit(sarah))).toEqual(sarah);
  });

  test("is nobody when GitHub links the email to no account, whatever the name and the email say", () => {
    const unlinked = { message: "x", author: { user: null, name: "Sarah Chen", email: "sarah@studio.dev" } };
    expect(commitAuthor(unlinked)).toBeNull();
    expect(commitAuthor({ message: "x", author: null })).toBeNull();
    expect(launchedBy({ commits: [unlinked] })).toBeNull();
  });

  test("is never the committer, which is GitHub itself after a merge on the web", () => {
    const webFlow = { user: user("web-flow", "GitHub Web Flow") };
    expect(commitAuthor({ ...commit(sarah), ...{ committer: webFlow } })).toEqual(sarah);
    for (const committer of [webFlow, { user: tom }]) {
      const unlinked = { ...commit(null), ...{ committer } };
      expect(commitAuthor(unlinked)).toBeNull();
      expect(launchedBy({ commits: [unlinked] })).toBeNull();
    }
  });

  test("is not an AI nor another bot", () => {
    for (const login of ["claude", "Copilot", "Codex", "cursoragent", "renovate", "github-actions[bot]"]) {
      expect(commitAuthor(commit(user(login))), login).toBeNull();
    }
  });
});

describe("a squash merge", () => {
  const own = commit(sarah, signedWith("Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"));
  const squashed = commit(tom, "feat: x (#2)");
  const merged = { state: "MERGED" as const, mergedAt: ago(5), author: copilot };

  test("is told by the commits of the pull request, not by the one it leaves on the base branch", () => {
    const squash = pull(2, [], { ...merged, signatures: list(own), ...{ mergeCommit: squashed } });
    expect(pullCommits(squash)).toEqual([own]);
    expect(launchedBy({ pull: squash, commits: [squashed] })).toEqual(sarah);
  });

  test("names nobody rather than who merged, when those commits are missing", () => {
    expect(pullCommits(pull(2))).toEqual([]);
    expect(launchedBy({ pull: pull(2, [], merged), commits: [squashed] })).toBeNull();
  });
});

describe("who launched it", () => {
  const label = (actor: RawActor, name: string, minutes: number): IssueEvent => ({
    actor,
    createdAt: ago(minutes),
    label: name,
  });
  const comment = (actor: RawActor, body: string, minutes: number): IssueEvent => ({
    actor,
    createdAt: ago(minutes),
    body,
  });
  const kim = user("kim");
  const lee = user("lee");
  const coAuthored = signedWith(
    "Co-authored-by: Copilot <198982749+Copilot@users.noreply.github.com>",
    "Co-authored-by: Ann Otter <12+ann-o@users.noreply.github.com>",
  );
  const nodes = <T>(...list: T[]) => ({ nodes: list });
  const reviewBy = (...actors: Partial<RawActor>[]) =>
    nodes(...actors.map((requestedReviewer) => ({ requestedReviewer })));
  const cloud = pull(2, [], { author: copilot, signatures: list(commit(lee, coAuthored)) });

  test("takes the first of the five answers that GitHub has", () => {
    const all = {
      triggeringActor: sarah,
      events: [label(tom, "ready", 9)],
      pull: { ...cloud, assignees: nodes(kim) },
      queuedBy: ann,
    };
    expect(launchedBy(all)).toEqual(sarah);
    expect(launchedBy({ ...all, triggeringActor: null })).toEqual(tom);
    expect(launchedBy({ ...all, triggeringActor: null, events: [] })).toEqual(kim);
    expect(launchedBy({ pull: cloud })).toEqual({ login: "ann-o" });
    expect(launchedBy({ pull: { ...cloud, signatures: list(commit(lee)) } })).toEqual(lee);
    expect(launchedBy({ pull: { ...cloud, signatures: list() } })).toBeNull();
    expect(launchedBy({})).toBeNull();
  });

  test("1. a run started by a bot says nothing", () => {
    const bots: RawActor[] = [
      { login: "claude[bot]", type: "Bot" },
      { login: "github-actions[bot]", type: "Bot" },
      { login: "some-app", type: "Bot" },
      // GraphQL leaves the "[bot]" out.
      { login: "github-actions", __typename: "Bot" },
      claude,
    ];
    for (const triggeringActor of bots) {
      expect(launchedBy({ triggeringActor, commits: [commit(sarah)] }), triggeringActor.login).toEqual(sarah);
    }
    expect(launchedBy({ triggeringActor: { login: "sarahc", type: "User" } })?.login).toBe("sarahc");
  });

  test("2. the last person who added the trigger label or called an AI, whatever the order of the list", () => {
    const events = [label(sarah, "ready", 90), comment(tom, "@claude fix the tests", 20)];
    expect(launchedBy({ events })).toEqual(tom);
    expect(launchedBy({ events: [...events].reverse() })).toEqual(tom);
    expect(launchedBy({ events: [...events, label(ann, "ready", 5)] })).toEqual(ann);
  });

  test("2. another label, or a comment that calls nobody, launches nothing", () => {
    for (const body of [
      "Nice",
      "mail me@claude.ai",
      "see @claude-fan",
      "github.com/@claude",
      "claude did it",
    ]) {
      expect(launchedBy({ events: [comment(tom, body, 5)] }), body).toBeNull();
    }
    for (const body of ["@claude go", "Hey @Copilot, fix it", "(@codex)", "done?\n@jules"]) {
      expect(launchedBy({ events: [comment(tom, body, 5)] }), body).toEqual(tom);
    }
    expect(launchedBy({ events: [label(tom, "bug", 5), label(copilot, "ready", 5)] })).toBeNull();
    // Claude repeats the words it answers to.
    expect(launchedBy({ events: [comment(claude, "> @claude go\nDone", 5)] })).toBeNull();
  });

  test("3. a person who opens a pull request comes before its assignee, an AI does not", () => {
    const by = (author: RawActor, ...assignees: RawActor[]) =>
      launchedBy({
        pull: pull(2, [], { author, assignees: nodes(...assignees), reviewRequests: reviewBy(ann) }),
      });
    expect(by(sarah, tom)).toEqual(sarah);
    expect(by(copilot, copilot, tom)).toEqual(tom);
    expect(by(copilot)).toEqual(ann);
  });

  test("3. a review asked of a team or of a bot names nobody", () => {
    const reviewer: RawActor = { __typename: "Bot", login: "copilot-pull-request-reviewer" };
    const reviewRequests = reviewBy({ __typename: "Team" }, {}, reviewer);
    expect(launchedBy({ pull: pull(2, [], { author: copilot, reviewRequests }) })).toBeNull();
    expect(launchedBy({ pull: pull(2, [], { author: copilot, reviewRequests: null }) })).toBeNull();
  });

  test("4. a co-author only counts with the address that GitHub made for the account", () => {
    const by = (...trailers: string[]) => launchedBy({ commits: [commit(copilot, signedWith(...trailers))] });
    expect(by("Co-authored-by: Ann <12+ann-o@users.noreply.github.com>")).toEqual({ login: "ann-o" });
    expect(by("CO-AUTHORED-BY: Ann <ann-o@users.noreply.github.com>")).toEqual({ login: "ann-o" });
    expect(by("Co-authored-by: Ann Otter <ann@studio.dev>")).toBeNull();
    expect(by("Co-authored-by: Ann <12+ann-o@users.noreply.github.com.evil.dev>")).toBeNull();
    expect(by("Co-Authored-By: claude[bot] <209825114+claude[bot]@users.noreply.github.com>")).toBeNull();
    expect(by("Co-authored-by: Copilot <198982749+Copilot@users.noreply.github.com>")).toBeNull();
  });

  test("4 and 5. the latest commit decides", () => {
    const trailer = (login: string) => signedWith(`Co-authored-by: X <1+${login}@users.noreply.github.com>`);
    const commits = [commit(claude, trailer("old")), commit(claude, trailer("new")), commit(claude)];
    expect(launchedBy({ commits })).toEqual({ login: "new" });
    expect(launchedBy({ commits: [commit(sarah), commit(tom), commit(claude)] })).toEqual(tom);
  });
});

describe("the merge queue", () => {
  const entry = (enqueuer: RawActor | null) => ({ mergeQueueEntry: { enqueuer, enqueuedAt: ago(3) } });
  const checks = (number: number, login: string, base = "main") =>
    run(number, "ci.yml", {
      event: "merge_group",
      head_branch: `gh-readonly-queue/${base}/pr-${number}-3f2a9c`,
      triggering_actor: { login, type: login.endsWith("[bot]") ? "Bot" : "User" },
    });

  test("names who put a pull request in it, while it waits and once it is merged", () => {
    expect(queuedBy(pull(12, [], entry(sarah)), [])).toEqual(sarah);
    for (const base of ["main", "release/1.x"]) {
      expect(queuedBy(pull(12), [checks(12, "tomb", base)])?.login, base).toBe("tomb");
    }
  });

  test("does not mix up two pull requests, nor take a bot or another branch for someone", () => {
    expect(queuedBy(pull(12), [checks(112, "tomb"), checks(1, "tomb"), checks(2, "tomb")])).toBeNull();
    expect(queuedBy(pull(12), [run(12, "PR 12", { head_branch: "fix/pr-12-3f2a" })])).toBeNull();
    const bot: RawActor = { __typename: "Bot", login: "ci-app" };
    expect(queuedBy(pull(12, [], entry(bot)), [checks(12, "ci-app[bot]")])).toBeNull();
    expect(queuedBy(pull(12, [], entry(bot)), [checks(12, "sarahc")])?.login).toBe("sarahc");
  });

  test("only tells who launched it when nothing else does", () => {
    const byBot = pull(12, [], { author: copilot });
    expect(launchedBy({ pull: byBot, queuedBy: tom })).toEqual(tom);
    const signatures = list(commit(sarah));
    expect(launchedBy({ pull: { ...byBot, signatures }, queuedBy: tom })).toEqual(sarah);
  });
});

describe("a pull request from a fork", () => {
  const fork = { nameWithOwner: "ann-o/app" };
  const main = { headRefName: "main", headRepository: fork };

  test("is not on the branch of the same name here, nor in another fork", () => {
    const onMain = (full_name: string | null) =>
      run(1, "ci", { head_branch: "main", head_repository: full_name === null ? null : { full_name } });
    const names = ["ann-o/app", "o/app", "kim/app", null];
    expect(names.map((name) => isOnHead(onMain(name), pull(2, [], main)))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  test("names an issue of the fork with its branch", () => {
    const named = { headRefName: "claude/issue-3-x" };
    expect(branchIssue(pull(2, [], named), "o/app")).toBe(3);
    for (const headRepository of [fork, null]) {
      expect(branchIssue(pull(2, [], { ...named, headRepository }), "o/app")).toBeNull();
    }
  });

  test("by a maintenance bot does not hide the runs of the same branch here", () => {
    const bump = pull(2, [], { ...main, author: { __typename: "Bot", login: "renovate" } });
    const here = run(1, "ci", { head_branch: "main" });
    const there = run(2, "ci", { head_branch: "main", head_repository: { full_name: "ann-o/app" } });
    expect(withoutNoise(repo({ openPulls: [bump], runs: [here, there] })).runs).toEqual([here]);
  });
});

describe("the name on screen", () => {
  test("is You for the login of the viewer, whatever the case", () => {
    for (const viewer of ["sarahc", "SarahC"]) {
      expect(toPerson(sarah, viewer)).toEqual({ login: "sarahc", name: "You" });
    }
    // Neither the same name nor the start of the login makes it the same account.
    expect(toPerson(user("sarah2", "Sarah Chen"), "sarahc")?.name).toBe("Sarah");
    expect(toPerson(sarah, "sarah")?.name).toBe("Sarah");
    expect(toPerson(sarah, null)?.name).toBe("Sarah");
  });

  test("is the first name, else the login", () => {
    const shown = (name: string | null) => toPerson(user("cgeyer", name), "sarahc")?.name;
    expect(shown("Clément GEYER")).toBe("Clément");
    expect(shown("  Tom  ")).toBe("Tom");
    for (const none of [null, "", "  "]) expect(shown(none)).toBe("cgeyer");
    expect(toPerson(null, "sarahc")).toBeNull();
  });

  test("is the same where GitHub only gives the login", () => {
    const names = knownNames(
      repo({
        openIssues: [
          issue(1, [], { comments: { nodes: [{ author: sarah, body: "Hi", createdAt: ago(5) }] } }),
        ],
        closedIssues: [
          issue(4, [], {
            labelEvents: {
              nodes: [{ actor: user("max", "Max Roy"), createdAt: ago(9), label: { name: "ready" } }],
            },
          }),
        ],
        openPulls: [pull(2, [], { author: tom, assignees: { nodes: [user("zoe", "Zoe Fox")] } })],
        closedPulls: [pull(3, [], { signatures: list(commit(ann), commit(null), commit(user("kim"))) })],
        branches: [
          branch("main", [branchCommit("a", 1, user("lee", "Lee Park")), branchCommit("b", 2, null)]),
        ],
      }),
    );
    const shown = (login: string) => toPerson({ login }, null, names)?.name;
    const logins = ["SarahC", "tomb", "ann-o", "lee", "kim", "max", "zoe"];
    expect(logins.map(shown)).toEqual(["Sarah", "Tom", "Ann", "Lee", "kim", "Max", "Zoe"]);
  });
});

test("noise bots are told by the table, with either name of the account", () => {
  for (const bot of ["dependabot", "dependabot[bot]", "renovate", "renovate[bot]", "Renovate[bot]"]) {
    expect(isNoiseBot(bot), bot).toBe(true);
  }
  expect(NOISE_BOTS.every(isNoiseBot)).toBe(true);
  const others = AGENT_TOOLS.flatMap((t) => [...t.botLogins, ...t.appSlugs]);
  for (const login of ["sarahc", "renovate-fan", "", null, undefined, ...others]) {
    expect(isNoiseBot(login), String(login)).toBe(false);
  }
});

test("the branches of the merge queue are told by their start", () => {
  const queue = "gh-readonly-queue/main/pr-12-3f2a";
  expect([queue, `refs/heads/${queue}`].map(isMergeQueueBranch)).toEqual([true, true]);
  for (const ref of ["main", `fix/${queue}`, "gh-readonly-queue", "", null, undefined]) {
    expect(isMergeQueueBranch(ref), String(ref)).toBe(false);
  }
});
