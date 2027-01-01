import type { RawBranchCommit, RawCheck, RawIssue, RawPull, RawRun, RepoData } from "../github/types";

/** A pretend AI team at work. One issue goes from queued to merged every LOOP seconds. */
const LOOP = 80;
const STEPS = [
  "Read the brief and the design doc",
  "Build the contact form",
  "Validate the fields on the server",
  "Add tests",
  "Run lint, tests and build",
];

const WORKFLOW = "--model claude-opus-5-6 --effort xhigh";

const site = (name: string) => `https://github.com/sample/${name}`;

export function sampleData(now: number, startedAt: number): RepoData[] {
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const second = Math.floor((now - startedAt) / 1000) % LOOP;
  const since = (from: number) => new Date(now - (second - from) * 1000).toISOString();

  const issue = (
    repo: string,
    number: number,
    title: string,
    labels: string[],
    more: Partial<RawIssue> = {},
  ) => ({
    number,
    title,
    url: `${site(repo)}/issues/${number}`,
    createdAt: at(200 - number),
    updatedAt: at(12),
    closedAt: null,
    labels: { nodes: labels.map((name) => ({ name })) },
    comments: { nodes: [] },
    ...more,
  });
  const check = (name: string, done: boolean): RawCheck => ({
    __typename: "CheckRun",
    name,
    status: done ? "COMPLETED" : "IN_PROGRESS",
    conclusion: done ? "SUCCESS" : null,
    detailsUrl: null,
  });
  const pull = (
    repo: string,
    number: number,
    of: number,
    title: string,
    checks: RawCheck[],
    more: Partial<RawPull> = {},
  ): RawPull => ({
    number,
    title,
    url: `${site(repo)}/pull/${number}`,
    author: { login: "claude" },
    state: "OPEN",
    isDraft: false,
    createdAt: at(9),
    updatedAt: at(3),
    mergedAt: null,
    headRefName: `claude/issue-${of}-sample`,
    headRepository: { nameWithOwner: `sample/${repo}` },
    baseRefName: "debug",
    body: `Closes #${of}`,
    mergeable: "MERGEABLE",
    closingIssuesReferences: { nodes: [] },
    reviewThreads: { nodes: [] },
    signatures: { nodes: [{ commit: { message: "Co-Authored-By: Claude Opus 5.6 <sample>" } }] },
    commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: checks } } } }] },
    ...more,
  });
  const coding = (repo: string, id: number, title: string, startedAtIso: string): RawRun => ({
    id,
    run_attempt: 1,
    name: "Claude Code",
    display_title: title,
    head_branch: "debug",
    head_repository: { full_name: `sample/${repo}` },
    event: "issue_comment",
    status: "in_progress",
    conclusion: null,
    created_at: startedAtIso,
    run_started_at: startedAtIso,
    updated_at: startedAtIso,
    html_url: `${site(repo)}/actions/runs/${id}`,
  });
  const commit = (repo: string, login: string, name: string, minutes: number, message: string) => {
    const oid = `${login}-${minutes}`;
    const url = `${site(repo)}/commit/${oid}`;
    const author = { user: { login, name } };
    const more = { committedDate: at(minutes), associatedPullRequests: null };
    return { oid, url, message, author, ...more } satisfies RawBranchCommit;
  };
  const byHand = (minutes: number) => commit("maison-verre", "tomb", "Tom Berg", minutes, "Fix a typo");
  const bySession = (minutes: number, subject: string) =>
    commit(
      "maison-verre",
      "sarahc",
      "Sarah Chen",
      minutes,
      `${subject}\n\nCo-Authored-By: Claude Opus 5.6 <sample>`,
    );
  const checklist = (done: number) => ({
    nodes: [
      {
        author: { login: "claude" },
        body: STEPS.map((s, i) => `- [${i < done ? "x" : " "}] ${s}`).join("\n"),
        createdAt: at(6),
      },
    ],
  });

  const contact = "Contact page with a form that emails the studio";
  const phase = second < 8 ? "queued" : second < 40 ? "coding" : second < 62 ? "review" : "merged";
  const live: RepoData = {
    repo: "sample/northbeam",
    url: site("northbeam"),
    pushedAt: at(12),
    openIssues: [
      issue("northbeam", 14, "Case study template", ["ready"]),
      issue("northbeam", 15, "Newsletter signup in the footer", ["ready"]),
      issue("northbeam", 16, "Open Graph images for every page", ["ready"]),
    ],
    closedIssues: [issue("northbeam", 11, "Pricing calculator", [], { closedAt: at(12) })],
    openPulls: [],
    closedPulls: [
      pull("northbeam", 12, 11, "Pricing calculator", [], {
        state: "MERGED",
        mergedAt: at(12),
        createdAt: at(58),
      }),
    ],
    defaultBranch: "main",
    branches: [],
    runs: [],
    workflow: WORKFLOW,
  };
  if (phase === "merged") {
    live.closedIssues.unshift(issue("northbeam", 13, contact, [], { closedAt: since(62) }));
    live.closedPulls.unshift(
      pull("northbeam", 17, 13, contact, [], { state: "MERGED", createdAt: since(40), mergedAt: since(62) }),
    );
  } else {
    const done = Math.min(Math.floor((second - 8) / 7), 4);
    live.openIssues.push(
      issue("northbeam", 13, contact, [phase === "queued" ? "ready" : "in-progress"], {
        comments: checklist(Math.max(done, 0)),
      }),
    );
    if (phase === "coding") live.runs.push(coding("northbeam", 901, contact, since(8)));
    if (phase === "review") {
      const checks = [
        check("ci", second > 48),
        check("claude-review", second > 56),
        check("Vercel", second > 52),
      ];
      live.openPulls.push(
        pull("northbeam", 17, 13, contact, checks, { createdAt: since(40), updatedAt: since(40) }),
      );
    }
  }

  const question = "Should bookings be paid online or on site? The brief does not say.";
  return [
    live,
    {
      repo: "sample/velo-noir",
      url: site("velo-noir"),
      pushedAt: at(40),
      openIssues: [
        issue("velo-noir", 8, "Book a test ride", ["blocked"], {
          comments: { nodes: [{ author: { login: "claude" }, body: question, createdAt: at(18) }] },
          updatedAt: at(18),
        }),
        issue("velo-noir", 9, "Bike comparison table", ["ready"]),
      ],
      closedIssues: [],
      openPulls: [],
      closedPulls: [],
      defaultBranch: "main",
      branches: [],
      runs: [],
      workflow: WORKFLOW,
    },
    {
      repo: "sample/maison-verre",
      url: site("maison-verre"),
      pushedAt: at(4),
      openIssues: [
        issue("maison-verre", 5, "Gallery with keyboard navigation", ["in-progress"], {
          comments: checklist(3),
        }),
      ],
      closedIssues: [],
      openPulls: [],
      closedPulls: [],
      defaultBranch: "main",
      branches: [
        {
          name: "main",
          commits: [
            bySession(4, "Shop hours and map in the footer"),
            bySession(16, "Shop hours from the CMS"),
            byHand(18),
            byHand(23),
            bySession(31, "Map without cookies"),
          ],
          hasOlder: false,
        },
      ],
      runs: [coding("maison-verre", 902, "Gallery with keyboard navigation", at(7))],
      workflow: WORKFLOW,
    },
    {
      repo: "sample/portfolio",
      url: site("portfolio"),
      pushedAt: at(3000),
      openIssues: [],
      closedIssues: [],
      openPulls: [],
      closedPulls: [],
      defaultBranch: "main",
      branches: [],
      runs: [],
      workflow: WORKFLOW,
    },
  ];
}
