import { expect, test } from "vitest";
import { commitsQuery, liveQuery, requestsFor } from "./queries";

test("a request reads two repos at most, and each one is asked once", () => {
  const repos = ["o/a", "o/b", "o/c", "o/d", "o/e"];
  expect(requestsFor(repos)).toEqual([["o/a", "o/b"], ["o/c", "o/d"], ["o/e"]]);
  expect(requestsFor(["o/a"])).toEqual([["o/a"]]);
  expect(requestsFor([])).toEqual([]);
});

test("asks what tells who launched an AI, and where the branch of a pull request is", () => {
  const { query } = liveQuery(["o/app"]);
  const line = query.slice(query.indexOf("fragment PullLine"));
  // Open or merged: the person of a line must not change with the merge.
  expect(line).toContain("assignees(first: 5) { nodes { ...Who } }");
  expect(line).toContain("headRepository { nameWithOwner }");
  expect(line).toContain(
    "closingIssuesReferences(first: 5) { nodes { number repository { nameWithOwner } } }",
  );
  expect(query).toContain("... on LabeledEvent { actor { ...Who } createdAt label { name } }");
  expect(query).toContain("reviewRequests(first: 5) { nodes { requestedReviewer { ...Who } } }");
  expect(query).toContain("mergeQueueEntry { enqueuer { ...Who } enqueuedAt }");
});

test("asks for the files of the open pull requests only", () => {
  const { query } = liveQuery(["o/app"]);
  expect(query.match(/files\(first: 50\) \{ nodes \{ path \} \}/g)).toHaveLength(1);
  expect(query.slice(query.indexOf("openPulls:"), query.indexOf("closedPulls:"))).toContain("files(");
});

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
  expect(query).toContain(
    "associatedPullRequests(first: 5) { nodes { state headRefName isCrossRepository } }",
  );
  // GitHub itself, after a merge on the web.
  expect(query).not.toContain("committer");
  expect(liveQuery(["o/app"]).query).toContain("defaultBranchRef { name }");
  expect(liveQuery(["o/app"]).query).not.toContain("history(");
});
