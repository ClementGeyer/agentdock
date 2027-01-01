export const WORKFLOW_LABELS = ["ready", "in-progress", "blocked"] as const;

export const DISCOVER = `query Discover {
  viewer {
    login
    repositories(first: 100, isArchived: false, ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes {
        nameWithOwner
        isTemplate
        pushedAt
        ready: label(name: "ready") { id }
        progress: label(name: "in-progress") { id }
        blocked: label(name: "blocked") { id }
      }
    }
  }
}`;

const REPO = `fragment Repo on Repository {
  nameWithOwner
  url
  pushedAt
  defaultBranchRef { name }
  workflow: object(expression: "HEAD:.github/workflows/claude.yml") { ... on Blob { text } }
  openIssues: issues(first: 30, states: OPEN, orderBy: { field: UPDATED_AT, direction: DESC }) {
    nodes { ...IssueLine comments(last: 4) { nodes { author { ...Who } body createdAt updatedAt } } }
  }
  closedIssues: issues(first: 15, states: CLOSED, orderBy: { field: UPDATED_AT, direction: DESC }) {
    nodes { ...IssueLine }
  }
  openPulls: pullRequests(first: 10, states: OPEN, orderBy: { field: UPDATED_AT, direction: DESC }) {
    nodes {
      ...PullLine
      mergeable
      reviewThreads(first: 30) { nodes { isResolved isOutdated } }
      commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 30) { nodes {
        __typename
        ... on CheckRun { name status conclusion detailsUrl }
        ... on StatusContext { context state targetUrl }
      } } } } } }
    }
  }
  closedPulls: pullRequests(first: 15, states: [MERGED, CLOSED], orderBy: { field: UPDATED_AT, direction: DESC }) {
    nodes { ...PullLine }
  }
}
fragment Who on Actor { __typename login ... on User { name } }
fragment IssueLine on Issue {
  number title url author { ...Who } createdAt updatedAt closedAt
  labels(first: 10) { nodes { name } }
}
fragment PullLine on PullRequest {
  number title url author { ...Who } state isDraft createdAt updatedAt mergedAt headRefName baseRefName body
  closingIssuesReferences(first: 5) { nodes { number } }
  signatures: commits(last: 5) { nodes { commit { message author { user { login name } } } } }
}`;

/** One request for every followed repo. Names are passed as variables, never pasted into the query. */
export function liveQuery(repos: string[]) {
  const variables: Record<string, string> = {};
  const parameters: string[] = [];
  const fields = repos.map((repo, i) => {
    const [owner = "", name = ""] = repo.split("/");
    variables[`o${i}`] = owner;
    variables[`n${i}`] = name;
    parameters.push(`$o${i}: String!`, `$n${i}: String!`);
    return `r${i}: repository(owner: $o${i}, name: $n${i}) { ...Repo }`;
  });
  const query = `query Live(${parameters.join(", ")}) {
  rateLimit { cost remaining resetAt }
  ${fields.join("\n  ")}
}
${REPO}`;
  return { query, variables };
}

/** How many commits are read on a branch. Each one costs as much as a list, to know the pull requests it came by. */
const COMMITS = 30;

const BRANCH = `fragment Branch on Ref {
  name
  target { ... on Commit { history(first: ${COMMITS}) {
    pageInfo { hasNextPage }
    nodes {
      oid url message committedDate
      author { email user { login name } }
      associatedPullRequests(first: 5) { nodes { state baseRefName headRefName } }
    }
  } } }
}`;

/** The last commits of some branches. Not in the live query: with large repos, GitHub would stop it after 10 seconds. */
export function commitsQuery(branches: { repo: string; branch: string }[]) {
  const variables: Record<string, string> = {};
  const parameters: string[] = [];
  const fields = branches.map(({ repo, branch }, i) => {
    const [owner = "", name = ""] = repo.split("/");
    variables[`o${i}`] = owner;
    variables[`n${i}`] = name;
    variables[`b${i}`] = `refs/heads/${branch}`;
    parameters.push(`$o${i}: String!`, `$n${i}: String!`, `$b${i}: String!`);
    return `b${i}: repository(owner: $o${i}, name: $n${i}) { ref(qualifiedName: $b${i}) { ...Branch } }`;
  });
  const query = `query Commits(${parameters.join(", ")}) {
  rateLimit { cost remaining resetAt }
  ${fields.join("\n  ")}
}
${BRANCH}`;
  return { query, variables };
}
