import { expect, test } from "vitest";
import { commitsQuery, liveQuery } from "./queries";
import { nextDelay } from "./schedule";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const inMinutes = (m: number) => new Date(NOW + m * 60_000).toISOString();
const delay = (o: Partial<Parameters<typeof nextDelay>[0]>) =>
  nextDelay({ active: true, failures: 0, rate: null, now: NOW, ...o });

test("repo names travel as variables", () => {
  const { query, variables } = liveQuery(["o/app", "o/site"]);
  expect(variables).toEqual({ o0: "o", n0: "app", o1: "o", n1: "site" });
  expect(query).not.toContain("app");
  expect(query.trimStart().startsWith("query")).toBe(true);
});

test("asks for the accounts behind comments, pull requests and commits, but never for the committer", () => {
  const { query } = liveQuery(["o/app"]);
  expect(query).toContain("fragment Who on Actor { __typename login ... on User { name } }");
  expect(query.match(/author \{ \.\.\.Who \}/g)).toHaveLength(3);
  expect(query).toContain("commit { message author { user { login name } } }");
  expect(query).not.toContain("committer");
});

test("asks when each comment last changed, and when the repo was last pushed to", () => {
  const { query } = liveQuery(["o/app"]);
  expect(query).toContain("nodes { author { ...Who } body createdAt updatedAt }");
  expect(query).toMatch(/fragment Repo on Repository \{\s+nameWithOwner\s+url\s+pushedAt\n/);
});

test("commits are read apart from the rest, with the names of the repos and branches as variables", () => {
  const { query, variables } = commitsQuery([
    { repo: "o/app", branch: "main" },
    { repo: "o/app", branch: "release/a" },
  ]);
  const both = { o0: "o", n0: "app", b0: "refs/heads/main", o1: "o", n1: "app", b1: "refs/heads/release/a" };
  expect(variables).toEqual(both);
  expect(query).not.toMatch(/app|release/);
  expect(query.trimStart().startsWith("query")).toBe(true);
  expect(query).toContain("oid url message committedDate");
  expect(query).toContain("author { email user { login name } }");
  expect(query).toContain("associatedPullRequests(first: 5) { nodes { state baseRefName headRefName } }");
  // GitHub itself, after a merge on the web.
  expect(query).not.toContain("committer");
  expect(liveQuery(["o/app"]).query).toContain("defaultBranchRef { name }");
  expect(liveQuery(["o/app"]).query).not.toContain("history(");
});

test("refreshes faster while something is running", () => {
  expect(delay({ active: true })).toBe(10_000);
  expect(delay({ active: false })).toBe(30_000);
});

test("backs off after failures, up to five minutes", () => {
  expect([1, 2, 3, 20].map((failures) => delay({ failures }))).toEqual([10_000, 20_000, 40_000, 300_000]);
});

test("slows down to keep part of the rate limit for other tools", () => {
  const rate = (remaining: number) => ({ cost: 5, remaining, resetAt: inMinutes(60) });
  expect(delay({ rate: rate(4900) })).toBe(10_000);
  expect(delay({ rate: rate(1500) })).toBe(36_000);
  expect(delay({ rate: rate(900) })).toBe(300_000);
});
