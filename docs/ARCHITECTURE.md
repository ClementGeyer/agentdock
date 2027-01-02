# Architecture

<!-- How the code is organized and why. Update affected sections when technical decisions change. -->

## Overview

- Rust (`src-tauri/`) owns the window, the tray and every GitHub request. The token never reaches the web page.
- React (`src/`) turns GitHub data into attributed workflow runs and draws the calm monitoring dock.
- The version is in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`. Change all four together: `src/config.test.ts` checks that they agree. `tauri.conf.json` takes it from `package.json`.

## Reading GitHub & rate-limit strategy

- `src-tauri/src/github.rs` exposes narrow, strictly read-only commands: `github_query` (GraphQL, refuses anything but a query), `github_runs` (workflow runs of one repo), `github_run_jobs` (jobs and steps of one failed run) and `github_commit_files` (paths that one commit changed), plus any read-only REST helpers added for commits, PR commit lists, or issue timelines. There is never a general "call this URL" command.
- The token comes from `gh auth token`, is kept in memory for five minutes and is asked again after a 401. `gh` tokens can expire after a few hours and renew themselves.
- **Conditional requests (ETags)**: REST endpoints (`github_runs`, commit/branch/timeline reads) cache `ETag` values in Rust and send `If-None-Match`. A `304 Not Modified` response returns the cached payload and does not count against the GitHub REST rate limit.
- **GraphQL batching**: `fetchLive` reads two repos per GraphQL request (`requestsFor` in `queries.ts`), side by side. `viewer.login` is fetched in `DISCOVER` so attribution can display `"You"` for the authenticated user.
  - GitHub stops a query after about 10 seconds. Measured with some of the largest public repos: two take 5 to 7 seconds, and with three some requests failed. Small repos take less than a second. The points are the same either way: about 2 per repo, and 1 more for the commits of a request.
  - A request that fails takes nothing away from the others. `fetchLive` names its repos in `failed`, and the dock keeps showing what it knew of them, with the error.
  - When a query is too heavy, GitHub still answers, with holes anywhere in the data: a pull request would lose its failed check or its signatures. `read_answer` in `github.rs` makes an error of it (`RESOURCE_LIMITS_EXCEEDED`).
  - Any other `null` in a list is something that the token may not read, and `withoutNulls` in `client.ts` leaves it out. A fine-grained token gets one for each check of a private repo (see cli/cli#12597): its pull requests then show without their checks.
- **Commits of the branches**: `commitsQuery` reads the last 30 commits of each followed repo, on its default branch and on the one where most pull requests are merged (`workBranches` in `sessions.ts`), such as `debug` when `main` only gets the releases. GitHub does not say which other branches are active, so a push to any other one is not seen.
  - It is a request of its own, after the live one, which knows the names of the branches. In the live query, it made GitHub give up (502, after 10 seconds) with five very large repos, and the whole refresh with it. Alone, it can fail without hiding anything but the commits. The largest public repos, such as `microsoft/vscode`, are near that limit even alone, so their commits can be missing at times.
  - Most of its cost is `associatedPullRequests`, one list per commit. `fetchLive` adds both costs up, and `nextDelay` slows down accordingly.
- **Adaptive polling**: `src/github/schedule.ts` says when to refresh (`nextDelay`) and what to read then (`dueRepos`), in pure functions. `useDock.ts` keeps the last answer for each repo and draws all of them again each time, since the time alone can change a line.
  - An active repo is read every 10 s: something is coded or reviewed there and is not stuck, or someone pushed in the last 5 minutes, as the queue often starts the next task after a merge (`isMoving` in `fold.ts`). A stuck task does not make a repo active: it can stay so for days.
  - The others are read every 2 minutes while another one is active, and every 30 s when none is. So new work on a quiet repo can take 2 minutes to show.
  - When the points left above `RESERVE = 1_000` would not last until the reset, every repo slows down by the same factor, up to 5 minutes. After an error, all of them wait 10 s, then twice as long each time, up to 5 minutes.
  - "Try again", or another choice of repos, reads everything at once.
- `github_run_jobs` is only called for failed Actions runs, and Rust caches the answer by run id until the app quits. A healthy refresh never calls it.
- `github_commit_files` is only called for the commits of a session while someone else has work under way in the same repo (`sharedCommits` in `stage.ts`), since GraphQL does not give the files of a commit. Rust keeps each answer by commit id until the app quits, so a commit is asked once. Someone who works alone never causes a request. Without an answer, the line only says less, and the next refresh asks again.
- `gh event listen` pushes events without polling, but it is a preview, covers pull requests only and its subscriptions last 24 hours. Worth another look later.

## Sending feedback

- The app writes to GitHub in one place only, and only on a click on Submit: `submit_feedback` in `src-tauri/src/feedback.rs` runs `gh issue create --repo ClementGeyer/agentdock` with the user's own login. Everything the app does by itself stays read-only, and `github_query` still refuses anything but a query.
- Rust checks the category and the message again, whatever the page sent, before it starts `gh`. `run_gh` in `github.rs` finds and starts it, for the token too: always a list of arguments, never a shell.
- What `gh` prints never reaches the page, since it can hold local paths. The page gets the address of the new issue, only when it is exactly one on this repo, or a kind of error, and has its own words for each kind. `gh` ends with code 4 when it needs a login.
- When it fails for any reason, or in a browser, one button opens the new issue page of GitHub, already filled in. `src/domain/feedback.ts` writes that link, with the same title and body as `feedback.rs`. The two must agree: their tests share the same table.
- Windows opens no link longer than about 2080 characters, and `openLink` ignores the failure. The link stops at 2000: a longer message only has its start in it, and the form says to copy the rest.
- A message has at most 4000 characters. The page counts them like `maxLength`, where an emoji is two, and Rust counts it as one, so Rust never refuses what the form accepts.

## Workflow detection

agentdock detects five workflows from read-only GitHub data and renders every AI run as a uniform 2-line row (`title + ref` on line 1, `Person · AI tool · what's happening` on line 2). All detection lives in pure functions under `src/domain/` so it can be tested with fixtures without GitHub.

1. **Issue → Actions agent → PR** (existing): an issue linked to a workflow run and/or pull request (via closing references or `<agent-prefix>issue-<n>-` branch names). Shows coding while the Actions job runs, review once the PR opens, and dimmed stuck state on failure, timeout, runner wait, merge conflict, or no progress.
2. **Local agent direct commits**: commits pushed directly to a branch (such as `main` or `debug`) that carry an AI trailer (`Co-Authored-By` matching a configured AI tool and/or `Claude-Session`). Grouped into one session run per `(repo, branch, person, AI tool)` — or keyed by `Claude-Session` when present — that stays active until **60 minutes** of quiet elapse with no new matching commits (`SESSION_QUIET_MS = 60 * 60_000`). Line 1 shows the session summary (latest/root commit subject) and branch ref (`main`); line 2 shows `Person · AI tool · N commits · pushed Xm ago`. A commit made by the account of an AI counts too, even without a trailer.
3. **Local agent PRs**: pull requests opened by a human whose commits carry AI trailers, or are by the account of an AI, or whose branch matches a configured agent prefix. The latest signed commit decides, among the last 20.
4. **Cloud agent PRs**: pull requests opened by cloud coding agents (Copilot, Cursor, Codex, Devin, Jules, etc.), recognized by bot account login, branch prefix, or GitHub App slug from the config table — never hardcoded in stage or UI logic. The account that opened it decides: Jules and Devin name their branches freely, and another AI often signs a later commit, like the fixes of Copilot.
5. **Human commits**: commits without an AI trailer or configured agent match. Rendered as a quiet footer line at the bottom of the repo block (`You pushed 2 commits to main` + relative time), never as a full AI run row.

### Honest limits

- Unpushed local work is invisible to the GitHub detection: it only reads GitHub. The live sources below see local Claude and Codex sessions, and Grok Build cloud agents, before they push.
- Commits pushed without an AI trailer (`Co-Authored-By`, `Claude-Session`, etc.) look human.
- GitHub does not tell when a commit was pushed. "pushed 4m ago" is the date of the commit (`committedDate`), so commits made more than an hour before their push show nothing.

## Attribution & config table

- **Config table** (`src/domain/agents.config.ts`, data only): every AI tool entry defines its display name (e.g. `Claude Code`, `Copilot`, `Cursor`, `Codex`, `Devin`, `Jules`, `Grok`), bot logins, branch prefixes, commit trailer patterns, GitHub App slugs, and what people write to call it (`@claude`). Claude's entry also names its Actions workflows. The same file holds the maintenance bots (`NOISE_BOTS`), the start of the merge-queue branches, and the labels that hand an issue to an AI (`TRIGGER_LABELS`). Treat bot login names as **unverified config entries** so they can be updated without changing detection code. They were last compared with public pull requests in January 2027. GitHub runs Claude and Codex itself too, as `anthropic-code-agent` and `openai-code-agent`. Grok has no known account: `grok` is a person.
- `src/domain/agent.ts` reads the table: which AI is behind an account, a branch or a commit. `src/domain/attribution.ts` finds the person. Neither `stage.ts` nor the UI knows the login or the branch of a tool.
- An account is compared without its case and its `[bot]`: GraphQL says `claude` where REST says `claude[bot]`. Its type is not enough to tell an AI from a person: `claude` is a `User` on GitHub, and so the author of its commits. `isPerson` therefore asks the table too.
- GitHub workflow rows keep the tool name on the row and the model and effort in the tooltip.
- **Ignore committer**: on GitHub web merges, rebases, and squash merges, `committer` is GitHub (`web-flow`). Never attribute human ownership from `committer`.
- **Author email**: trust an author email only when GitHub maps it to a GitHub user account (`author.user.login`). Unlinked raw git emails are not treated as verified identities. A `Co-Authored-By` trailer is raw text too: it only counts with the `@users.noreply.github.com` address that GitHub made for an account.
- **Squash merges**: attribute squash-merged PRs from the PR's own commit list, not from the single squashed commit on the base branch, which can lose or flatten trailers.
- **"Who launched it" fallback chain** (`launchedBy`, first match wins, and a bot is never a match):
  1. Actions `triggering_actor` (for workflow-triggered runs)
  2. Issue timeline actor who added the trigger label or mention (the latest one)
  3. PR author when human, otherwise the PR assignee, then whose review it asks for: cloud agents put the person who called them there
  4. Human `Co-Authored-By` trailer on the commit(s)
  5. The person who pushed the branch / commits
  - After these five, who put the PR in the merge queue, when nothing else names anyone.
  - A PR that a person opened from a branch of their own skips what happened on its issue (`isOwnWork`): it is theirs, even when someone else put the "ready" label on the issue. A branch like `claude/issue-12-…` is not their own: an Actions agent made it, and they clicked "Create PR".
- When the resolved login matches `viewer.login`, display `"You"`; otherwise display the collaborator's short name (the first word of the profile name) or login. Actions and trailers only give the login, so `knownNames` takes the name from the comments, labels, pull requests and commits of the same repo.
- `stage.ts` puts the result in `Item.person`, the first words of the second row. When nobody is known, the row starts with the AI.
- The live query gets the last 10 label events of each issue and the assignees of each PR, open or closed, so that the person stays the same after a merge. Review requests are only asked for open PRs. Each of them is one more connection per issue or PR, and a repo takes about 2.2 points instead of 1.6, and 2.3 with the files of its open PRs.
- An issue without a PR names the cloud agent that last commented on it (`commentAgent` in `agent.ts`), such as Devin, when Claude neither ran nor commented there. Not in the queue, where nobody is at work yet.

## Session grouping, overlap, stuck runs & noise filtering

- **Direct-commit session grouping**: consecutive AI-attributed commits on the same repo, branch, person and AI tool (or sharing a `Claude-Session` trailer) fold into one active session run. The session closes after **60 minutes** of quiet with no new push, so the repo naturally goes asleep once work stops. It is all in `src/domain/sessions.ts`:
  - `directCommits` leaves out what a merged pull request brought, which GitHub tells for each commit, squashed, rebased or not. A pull request of the branch itself, like `debug` into `main`, does not count: its commits were pushed to `debug`. A commit that is on both branches counts once, on the one that is not the default.
  - An hour without a commit ends a session even when the same `Claude-Session` goes on later: the next commit opens another one, which counts from there. Commits by others in between do not end it.
  - The id comes from `sessionPattern` in the config table. A session can move to another branch, and shows the last one.
  - Its `Item` is in the coding stage, with `pushed` (the number of commits) and no `number`. It is never stuck, since it leaves before "no progress" could apply, and never has the effort of the Actions workflow, which did not run it.
  - "30+ commits" means that there can be older ones than those that were read.
- **Hand commits**: `Project.handCommits` is the latest push by hand, by one person on one branch, for the same 60 minutes. Without an account behind the email, the line names nobody: "2 commits pushed to main". Commits by any other bot, such as `github-actions`, are not shown at all.
  - It is no task: it counts nowhere and does not wake a repo up. An asleep repo therefore has no such line, and only its time moves, since a push by hand is real work for `lastWork.ts`.
- **Same-file overlap**: when two active runs in the same repo touch overlapping file paths (from open PR changed files or recent session commits), attach the other collaborator's name to the run so line 2 displays `also edited by Sarah`. It is all in `src/domain/overlap.ts`, and sets `Item.overlapWith`:
  - The paths of a pull request are its first 50, `files(first: 50)` of the live query. Those of a session are the ones of all its commits, 300 at most for each. A merge commit has none: it brings the work of others.
  - Two people means two accounts. When GitHub names nobody on one side, there is no overlap. With several others, the line names the first one in the order of the lines.
  - A pull request of a branch where everybody pushes, like `debug` into `main`, never counts: it has the files of everyone (`pullFiles`).
  - A pull request that closes two issues is on two lines, which can name two people. It never overlaps with itself (`isSamePull`).
  - Any shared path counts, a lockfile too. In a repo where every pull request bumps the version, two people with open ones always overlap.
  - A stuck line only says why it is stuck, and its tooltip has the overlap. On the line of a session, the overlap takes the place of "pushed 11m ago", which goes to the tooltip.
- **Stuck runs**: failed runs, runner waits (`STUCK_QUEUED_MS`), merge conflicts, **no progress for 2 hours** (`STUCK_NO_PROGRESS_MS = 2 * 60 * 60_000`), and **draft PRs older than 3 days** (`STUCK_DRAFT_MS = 3 * 24 * 60 * 60_000`) stay in their normal stage with a dimmed glyph (`.glyph-dim`) and a plain muted reason on line 2 (e.g. `merge conflict`, `no progress for 2h`, `draft for 6 days`). There is no separate red "attention" / "Needs you" section or red header counter.
  - `stage.ts` sets `stuck` and `stuckReason`, the words of line 2. A failed check is a failed run too, and an issue with the `blocked` label is stuck as "blocked", with the question in the tooltip.
  - Without a pull request, a stuck task is in the coding stage, even when it was in the queue: a run is there for it. With one, it is in review.
  - "No progress" is only for the coding stage, since a review waits for people. `shown` takes the latest sign of work among the run, the issue, the pull request and the last comment of Claude, whose `updatedAt` moves with each step it ticks.
  - The age of a draft counts from its creation. Both are `stale`: the time alone made them stuck, so `news.ts` sends no notification for them. It does for the others, once.
  - A click on a stuck task opens the run behind it, when there is one.
- **Noise filtering**: PRs, commits, and runs authored by configured maintenance bots (Dependabot, Renovate, etc.) and temporary GitHub merge-queue branches (`gh-readonly-queue/*`) are dropped before folding. Nothing is rendered for them — no "N hidden" line. `withoutNoise` in `attribution.ts` does it once, at the start of `buildProject`, so the lines, the links between issues and pull requests, and the time of the last work never see them. It also drops the runs on the branch of a bot, which someone else can have started again, and the commits of a bot on any branch. `queuedBy` reads the runs of the merge queue before that.

## Repo types

- **Personal**: single-owner repos; the viewer renders as `You`.
- **Org / team**: multiple people and multiple AI tools in one repo; every run attributes both person and AI tool, with inline same-file overlap when two people edit the same file.
- **Forks & contributor PRs**: grouped by base repository and PR number so contributor branches from forks appear cleanly under the base repo. A fork often has a branch with the name of one here, such as `main`, so a name alone never links anything:
  - A run is on the branch of a PR only when both are in the same repo (`isOnHead`).
  - `claude/issue-12-…` in a fork names an issue of the fork (`branchIssue`), and a PR can close an issue of another repo. Neither is taken for the issue 12 here. The words "Closes #12" still link.
  - A merged PR from the `main` of a fork brought its commits: they were not pushed to the `main` here.
- **Monorepos**: runs stay grouped under the repo block; the expanded repo view (`ProjectView`) shows the full active run list (`N active runs · pushed Xm ago`) without crowding the main list.
- **Protected branches & merge queues**: record who queued a PR into the merge queue (for attribution) and hide the temporary `gh-readonly-queue/*` branches. While it waits, its line says "in merge queue", and the tooltip who queued it. GitHub forgets that after the merge, but the `triggering_actor` of the runs on `gh-readonly-queue/main/pr-12-…` still tells, as long as they are among the last 30 runs (`queuedBy`).
- **Private & public**: both use the user's existing `gh` token with read-only scopes.

## From GitHub data to lines

- `src/domain/stage.ts` turns raw repo data into attributed runs (stage, person, AI tool, status/reason, ref, stuck flag, overlap). `src/domain/news.ts` picks what deserves a notification. Both are pure functions, tested with builders in `fixtures.ts`.
- `projectLabels` in `stage.ts` gives the name of each project on screen: the repo's name, or `owner/repo` when two followed repos of different owners share it, whatever the case. `Panel.tsx` computes it once and passes it down. `Project.name` always stays the short one, and colors, settings and React keys use `Project.repo`.
- `src/domain/fold.ts` separates active repos from asleep repos in the single unified list. When active repos and runs do not all fit, `.scroll` scrolls under the header.
- `src/domain/lastWork.ts` finds the last real work on a repo (`Project.lastWorkAt`) from raw data, direct commits included, ignoring background maintenance workflows (`Next issue`, auto-merge, branch cleanup, `CI`, `Rust`, skipped/scheduled runs) and filtered noise bots. It is `null` when nothing in the fetched window counts: "No agent runs yet".
- `src/domain/tally.ts` counts active runs by state across all projects for the closed bar (`Bar.tsx`) and panel header (`Panel.tsx`). There is no red "needs input" segment: coding and review (plus queued alone, or recent done) are drawn by `StateCount.tsx`. A stuck task counts in its stage. When all those of a count are stuck, `still` stops its icon.
- `src/ui/words.ts` writes the two rows: `workLabel` is the second one, `overlapLabel` its end, and `fullLine` the tooltip. They are two elements, so that a row that is too long cuts the work before the name of the other person. The first row ends with `Item.ref`, which `stage.ts` sets.
- `src/domain/identity.ts` gives a project a random color the first time it appears, among the least used ones. It is saved with the settings, where it can be changed.
- `src/state/useDock.ts` runs the refresh loop, at the pace of `schedule.ts`. `src/state/sample.ts` replaces GitHub with sample solo and team repos, those of the approved mockups, in a browser only: the installed app never shows it. Its "You" is `SAMPLE_VIEWER`. The issue of `agentdock` goes through every stage in 80 seconds, and the rest stays still.

## Live agents before push

Desktop rows show the session title, model and reported effort, then activity, line counts and the open PR title. The pencil sets a target per repository. The suggested target is the busiest recent merge base branch, falling back to the default branch. The setting affects display only.

Rust uses libgit2 without transport features to compare the target tree with the checkout, including the index and non-ignored untracked files. Only counts and the target name leave Rust. Sessions sharing a working directory reuse the result within each poll. The numbers cover the whole checkout, including edits by other people and tools. Missing data is shown as unavailable. GitHub Actions and Grok Build keep their existing presentation.

Rust reads each source in `src-tauri/src/live/`, one file per source, and gives the page a short list of `Session`. `src/domain/live.ts` turns it into lines, in pure functions. `App.tsx` adds them after `buildProject`, so the notifications and the GitHub schedule only know GitHub.

- **Scope**: monitoring only. The app reads, and never controls, stops, resumes or messages an agent. Local files are opened read-only and never written, moved, locked or deleted.
- **Privacy**: only metadata leaves the reader: status, repo, branch, last activity, title, model and reasoning effort. Transcript content (prompts, replies, file contents, command output) never leaves the Rust reader, except a session title, which is cut short; nothing of it is logged or sent over the network. An error only reaches the page as one of the kinds of `Problem`, never with its text. A `*.key` file or a credential file is never opened: the readers only open the names they know, and skip links. JSON is read into structs that name the fields to keep, never into a `serde_json::Value`, which would hold all the rest: `src/config.test.ts` checks it.
- **Sources**:
  - **Claude Code and the Claude desktop Code tab** (desktop local sessions share the CLI's files): `~/.claude/sessions/` holds small files for each running session, removed when the session exits; `~/.claude/projects/<project>/<session>.jsonl` holds the transcript, whose `cwd`, `gitBranch`, `sessionId` and `timestamp` fields map a session to a repo. On Windows the folder is `%USERPROFILE%\.claude`; `CLAUDE_CONFIG_DIR` moves it. `claude agents --json` is the documented way to list sessions, but it starts a process, so the app only reads the files. A session whose process is gone, or whose process started later than the session, is left out. When there is no `sessions/` folder at all (an older version), the transcripts that moved lately stand for it.
  - **Codex CLI and desktop**: `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-<timestamp>-<id>.jsonl` (or `.jsonl.zst`), `CODEX_HOME` defaulting to `~/.codex` (`%USERPROFILE%\.codex` on Windows). The first line is `session_meta` with `cwd`, `originator`, `source` and optional `git` (`branch`, `repository_url`); later `event_msg` lines carry `task_started`, `task_complete` and `turn_aborted`. The latest `turn_context` supplies model and effort. The reader looks back up to 8 MiB if the normal tail misses it. Titles are in `$CODEX_HOME/session_index.jsonl` (`id`, `thread_name`). `.jsonl.zst` files are skipped: Codex only compresses old sessions. So are the sessions of sub-agents. Only the 14 latest day folders are listed, which covers a session resumed days later.
  - **Grok Build cloud agents**: `GET https://api.cursor.com/v1/agents` lists agents (`id`, `name`, `status` `ACTIVE`/`IDLE`/`ARCHIVED`, `url`, `updatedAt`, `latestRunId`); `GET /v1/agents/{id}` adds `repos`; `GET /v1/agents/{id}/runs/{latestRunId}` gives the run status and pushed branches. Auth is a user API key, Basic or Bearer. The legacy `GET /v0/agents` is deprecated and not used. At most 20 agents are looked at, active or idle for less than an hour.
- **Repo mapping**: a local session's `cwd` is matched to a followed repo through the `origin` remote of the git checkout (read `.git/config`, or the main checkout for a worktree). A session outside every followed repo is not shown.
- **State**: a session is **live/working (pre-push)** while it is running and recently active, **idle** when its last turn finished, **stale** when it is in a turn but nothing moved for 10 minutes (`LIVE_STALE_MS`), and gone when its process exits or after 30 minutes of quiet (`LIVE_GONE_MS`). A source that does not say if a turn is under way counts as working for 2 minutes after its last sign (`LIVE_ACTIVE_MS`). `liveState` decides, tested without files.
- **Merge with GitHub**: once the agent pushes, its commits, session (`Claude-Session` trailer) or pull request appear through the GitHub detection. The live run and that GitHub run become one line, the one of GitHub, matched by repo and branch, and by session id when both have it. `isSame` in `live.ts` decides:
  - The session id or the address of the pull request is enough. Two different ids of the same kind are two sessions. The cloud names its sessions `session_…` and the files have a UUID: these two cannot be compared, so the branch decides.
  - By branch, the AI must be the same too, and the commits by the same person. A pull request of the user that names no AI takes the one of the session. One of a fork, or of a branch where everybody pushes, has no branch to match (`Item.branch`).
  - An Actions run without a pull request matches by the issue that the branch names.
  - A line of GitHub stands for one session at most, so two agents on one repo stay two lines.
  - After a merge, a session that works again gets its own line.
- **Network**: no new network calls except the Grok Build API, made from Rust. The API key is entered in Settings, stored in the OS keychain, kept in Rust, and never sent to the page, logged or written to disk in plain text. The GitHub token itself still comes from `gh auth token` and stays in memory.
- **Platforms**: every path is built per system (Windows and macOS), in a function that takes the system so it can be tested anywhere. The readers are narrow Rust commands; the page gets no file-system permission.
- **Refresh**: local readers poll the files on their own short timer, apart from the GitHub schedule. `useLive.ts` asks for the files every 5 s, and for Grok Build every 30 s. Rust holds the 30 s too, whatever the page asks, and waits longer after a `429` or another error, up to 15 minutes.
- **Adding a source**: a reader in `src-tauri/src/live/`, its name in `LiveSource`, and a `live` field on its tool in `agents.config.ts`.

### Limits of the live agents

- Codex has no list of running sessions: one that was closed stays idle until its 30 minutes of quiet are over.
- Desktop sessions use the last locally available origin target, falling back to a local branch. The comparison can be stale until the next fetch.
- Two sessions of the same AI on the same branch cannot be told apart once one pushed, unless its commits name it.
- An app opened from the Finder or the Dock of macOS does not see a `CLAUDE_CONFIG_DIR` or a `CODEX_HOME` that is only set in the profile of a shell.
- The files of Claude and Codex are not a public format. A field that changes only hides what it told: the readers ignore what they do not know.

## Updates

- The page asks and Rust does the work: `tauri-plugin-updater` reads `latest.json` from the latest GitHub release, downloads the installer and refuses it unless it is signed with the key of `plugins.updater.pubkey` in `tauri.conf.json`. The private key is only in the GitHub Actions secrets. The plugin has its own HTTP client: it never sees the `gh` token, and the page gives it no header.
- `src/domain/update.ts` decides when to check and what the row in the settings says, in pure functions. `src/state/useUpdater.ts` calls the plugin, and `src/ui/VersionRow.tsx` draws the row. The row rests on "Check for updates", even when the version is known to be the latest: "Up to date (v1.0.6)", with the running version, only answers a check asked by hand, for 6 seconds. The row itself remembers that it was asked, so leaving the settings forgets it.
- One check in the background at most every 6 hours, across restarts: the time of the last check and the latest version known are in `localStorage`, apart from the settings. The app looks every 10 minutes if a check is due. A check that fails says nothing and counts as a check. Without a network, the check waits instead.
- Installing asks GitHub again first, because the update may have been found by an earlier start.
- On Windows the plugin starts the installer and ends the app. The installer shows its own progress and starts the new version. On macOS the plugin replaces the app in place and the old one keeps running, so `useUpdater.ts` then calls `restart_app` in `lib.rs`, which Windows never reaches.
- In a browser, on sample data, the updater is never called.
- `createUpdaterArtifacts` makes `tauri build` ask for the private key. `--no-sign` builds an installer without it.

## The platforms

- `.github/platforms.json` lists the platforms the app ships to: the runner, the arguments of `tauri build`, where the installer and the update are, and the keys of `latest.json` that the updater of each system looks for. Nothing else names them: `release.yml`, `dev-release.yml` and `rust.yml` all read this list, through `build.yml` for the installers.
- A release has every platform or does not happen. `build.yml` builds them side by side, then one `publish` job gathers their files and `scripts/release.mjs` writes one `latest.json`. It fails when a platform or a signature is missing, before anything is published, so an update never leaves a port behind. Until then the earlier `dev-latest` stays.
- `rust.yml` runs clippy and the tests on each platform, then a last job named `rust`, the one that `auto-merge-debug.yml` waits for. When a pull request changes what makes the installers (the Tauri config, the icons, the list, `build.yml`), it also builds them, unsigned for updates, in the artifacts of the run for 7 days.
- What differs between systems in the app: `zoom` and `move_to` in `dock.rs`, `gh_programs` in `github.rs`, `Accessory` and `Reopen` in `lib.rs`, `tool_home` in `live/mod.rs`, the keychain of `live/grok_build.rs`, `restart_app`, the icon of `tray.rs` and `autostartLabel` in `words.ts`. `tauri.macos.conf.json` holds the bundle settings of macOS, which Tauri merges by itself.
- The Mac app is built on an Intel runner, `macos-26-intel`, which makes the parts for both processors. `macos-latest` runs on Apple silicon, and GitHub often has none free: it then cancels the job after 15 minutes, and with it the release. The tests therefore run on Intel only, and the Apple silicon part is only compiled. GitHub plans to end its Intel runners in 2027: go back to `macos-latest` then, or sooner if the wait is over.
- The Mac app is universal, for Apple silicon and Intel, from macOS 13.3: its WebKit is the oldest that `build.target` in `vite.config.ts` allows. The two go together.
- It has an ad-hoc signature (`signingIdentity: "-"`), because there is no Apple Developer certificate. Apple silicon refuses an app without any. macOS still blocks the first start of a downloaded copy, and the README says how to allow it. Updates by the app itself are not blocked.
- To add Linux: an entry in `platforms.json` with the key `linux-x86_64` (`appimage` is what the updater replaces), a step in `build.yml` and `rust.yml` that installs `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev` and `libxdo-dev`, and a `tauri.linux.conf.json`. The Rust code already compiles and passes its tests there. The hard part is Wayland, which lets no app place its own window nor follow the pointer outside of it: the dock can only work through X11.

## The dev build

- `agentdock Dev` is a second app for trying a version before its release, installed beside the stable one. `src-tauri/tauri.dev.conf.json` holds only what differs from `tauri.conf.json`, and `tauri build --config` merges the two.
- Its `productName`, `agentdock Dev`, gives it its own install folder and its own entry in the installed apps. Its `identifier`, `dev.agentdock.app.dev` instead of `dev.agentdock.app`, gives it its own app data, so its own settings, and lets both run at the same time.
- `npm run tauri:dev` runs the code you are editing under that same identifier. A plain `tauri dev` has the one of the stable app: `tauri-plugin-single-instance` would find the installed agentdock, open its panel and quit. For the same reason, quit an installed `agentdock Dev` before `npm run tauri:dev`.
- Everything that tells it apart at run time comes from its identifier ending in `.dev`: `is_dev` in `lib.rs`, and `isDevBuild` in `platform.ts`, which asks Tauri for it. The page gets the answer just after the start, through `useDevBuild.ts`. A browser has no identifier, so there `npm run dev` counts as the dev build and a built page does not.
- It has a `DEV` badge in the header of the panel, a dot on the tray icon (see The icons), and another default corner (see Position). The name in the tray, in the tooltip and in "Quit agentdock Dev", is the `productName`.
- It looks for updates in `https://github.com/ClementGeyer/agentdock/releases/download/dev-latest/latest.json`, never in the latest stable release. The updater key and the CSP are not in the overlay: they come from `tauri.conf.json`.
- `dev-latest` is one rolling pre-release. A push to `debug` with another version than the one of `dev-latest` makes `.github/workflows/dev-release.yml` build `agentdock Dev` for every platform. Once they are all built, it replaces the old `dev-latest` with the signed installers and their `latest.json`, under the same tag.
- GitHub starts no `push` workflow for a push made with `GITHUB_TOKEN`, and `auto-merge-debug.yml` merges with it. So it starts `dev-release.yml` on `debug` itself after a merge, with `force=false`: like a push, that skips a version that `dev-latest` already has. Started by hand, it always builds. A pull request that Clément merges by hand starts it with its push.
- Automatic merges run the copy of `auto-merge-debug.yml` that is on `main`, and GitHub documents `workflow_dispatch` only for files that are on `main`. A change to either file therefore counts for automatic merges once `debug` is promoted.
- The merge replaces arrays as a whole. The overlay therefore repeats every field of the window to change its title: a change to the window in `tauri.conf.json` must be made there too. `src/config.test.ts` checks that they agree.
- `npm run tauri:build:dev` builds its installer on your computer, without the private key. Then `scripts/copy-dev-installer.mjs` copies the newest `.exe` of `src-tauri/target/release/bundle/nsis/` to `agentdock-Dev-setup.exe`, at the top of the repo, where git ignores it. On a Mac, it is the newest `.dmg` of `bundle/dmg/`, copied to `agentdock-Dev.dmg`. That folder also keeps the installers of the stable app and of earlier versions, so the time decides, not the name. The command fails when there is nothing to copy. In `release.yml`, a `v*` tag with a hyphen, like `v1.1.0-rc.1`, builds it signed, as a draft pre-release.

## The icons

- The masters are in `assets/brand/`. Everything in `src-tauri/icons/` is made from them: change a master, then run its command again.
- The app icon: `npx tauri icon assets/brand/agentdock-icon-1024.png`. `bundle.icon` in `tauri.conf.json` lists the ones the build uses, and the dev build inherits them. The command also writes iOS and Android icons, which git ignores. `src-tauri/icon.svg` is a copy of `assets/brand/agentdock-icon.svg`.
- The tray icon: `npx tauri icon assets/brand/agentdock-tray-template.svg -p 16 -p 32 -o src-tauri/icons/tray`. Each size is drawn from the SVG, never shrunk from a larger one. `tray.rs` puts both in the app and picks one when it starts, from the scale of the main screen: 16 px at 100%, 32 px above.
- The tray icon is one color, black. macOS tints it to match the menu bar (`icon_templated`). Windows does not, so it stays black on a dark taskbar.
- The dev build has no icon of its own: `with_dot` in `tray.rs` draws a violet dot on the same glyph when the app starts. macOS tints the dot too, so in its menu bar only the shape tells the two apart.

## The window

- The window always has the size of the open panel (416 px wide, 760 px tall at most plus the gap) and lets clicks through around the closed bar. Resizing it on hover made the content jump, so Rust (`dock.rs`) follows the pointer every 60 ms and tells the page when it enters or leaves.
- The page sends the real size of the bar and panel, the saved position and the screen with `dock_layout`. Rust keeps no setting of its own. Everything is computed from the screen's work area, which leaves out the taskbar, and checked again every 1.5 s.
- `spot_for` places the bar first, then the panel, then the window around them. The window sits so that the bar is at its saved spot and the panel has room to open. It answers with two things in `dock:placed`: does the panel grow upward (`up`), and where is the bar along the panel (`pivot`: 0 left, 1 right). `usePlacement.ts` gives them to CSS, which needs nothing else.
- `live_rect` is the part that reacts: exactly the bar or the panel, plus the 12 px gap up to the edge it is anchored to, so that throwing the pointer against that edge works.
- macOS measures the desktop in points, and Tauri turns them into pixels with a scale that depends on what is asked: the one of the main screen for the pointer, of the window for its place, of each screen for its own. With a MacBook and a plain external screen they disagree. `zoom` in `dock.rs` brings them all to the scale of the screen of the dock, and `move_to` places the window in points. On Windows a pixel is the same everywhere, and `zoom` is 1.
- On macOS the window is on every Space (`visibleOnAllWorkspaces`), and its first click counts even when another app is active (`acceptFirstMouse`). Its transparency needs `macOSPrivateApi`, which the App Store refuses. The app has no icon in the Dock (`ActivationPolicy::Accessory`), only the one of the menu bar.
- The gap is in two places that must agree: `--gap` in `styles.css` and `GAP` in `dock.rs`.
- The page has two shapes in the same corner: `.capsule` holds the bar, `.surface` holds the panel. Both are always laid out at their own size, so opening only changes `opacity` and `transform`, and the page does no layout during the animation.
- `App.tsx` measures the bar and the panel. `measure` in `src/ui/measure.ts`, a pure function, turns that into the sizes for CSS and for Rust. The width of the bar is rounded to an even number, like the panel: at 150%, an odd one would end on half a pixel. `PANEL_MAX_HEIGHT` is in `measure.ts`, in `dock.rs` and in the `max-height` of `styles.css`, and the tests check that they agree. The CSS one matters in a browser taller than the panel: the surface would cut the list instead of letting it scroll.
- The panel is always as tall as its content, so a project that collapses leaves no empty space. Its edge can then pass the pointer, which must not close the dock at once: see `useOpen.ts` below.
- `Runs` in `ProjectSection.tsx` draws the tasks of a project, for its block in the list and for its own page. The queue is in a `Drawer` behind a "N tasks in queue" toggle, which stays in the page when it is closed, so that it can slide both ways. Under it, `.finished` holds the tasks that just finished, and is only in the page when there are some. `inert` keeps the keyboard and screen readers out of a closed drawer. CSS animates `grid-template-rows` from `0fr` to `1fr`, the only animation that changes the layout. The `ResizeObserver` of `App.tsx` gives the panel its new height at every frame, before it is painted, and calls `onShrink` at every frame that gets shorter. The 250 ms of `useOpen.ts` therefore count from the end of the slide.
- Busy projects show `DoneToday` at the right of their band. `Panel.tsx` uses the same `lastWorkLabel` below each asleep project name in a three-column grid. The shared `Drawer` starts open and preserves its toggle across refreshes. Closed tiles are inert. A project that wakes up moves to the active list regardless of the toggle. The crayon opens project settings without shifting the name.
- A project has two pages, the `{ project, page }` views of `Panel.tsx`, both in `ProjectView.tsx`: `ProjectView` has its runs alone, and `ProjectSettings` its color and the switch to follow it. The crayon opens the settings. `.band-open` opens the runs: a real button, for the keyboard, that covers the whole band under the name and the crayon. Its chevron is in the 12 px that the time leaves on the right, so nothing moves when it shows. An asleep card has none, since its page would be empty.
- "pushed 11m ago", on the page of the runs, is `pushedAt` of GitHub: the last push to any branch, by anyone, bots included. The time on the band is the last real work, so the two can differ.
- Settings, Followed repos and Feedback size to their own compact natural content height, independent of the height of the work view, pinned or not (the earlier `keepsHeight` lock in `Panel.tsx` is removed by #71). `measure` sizes every view, these three included, to the active view's own content height, clamped to the panel limits, and returning to the work view restores its live content height.
- Followed repos (the `"repos"` view of `Panel.tsx`) opens from its row in Settings, and in one click from the work view when no repo is followed. Its Back goes to Settings either way.
- The feedback form (the `"feedback"` view, `FeedbackView.tsx`) opens from its row in Settings and nowhere else, and its Back goes to Settings. What is typed stays when the dock closes, and is gone after Back.
- The window and the page never move in the same frame. When the bar changes place inside the window (another direction, another pivot), Rust has the page hide the dock for 50 ms while the window jumps. A bar that only changes size never moves the window: `spot_for` places the bar and the panel separately, against the same side.
- `useOpen.ts` decides when the panel opens: 60 ms after `dock:pointer` says the pointer is in, at once when pinned. It closes 220 ms after the pointer has left, or a second after when the panel got shorter less than 250 ms before: then the edge moved, not the pointer, which needs the time to come back. A search field that has the keyboard also keeps it open, until the field is left or Escape: the list it filters gets shorter, and the pointer would be outside in the middle of a word. So do the message of the feedback form, which takes a while to write, and the key of Grok Build.
- `src/ui/Tooltip.tsx` draws the tooltips of the header icons inside the panel, because the window cuts native ones and `.surface` cuts what crosses its edge. CSS shows them on hover and keyboard focus. The component drops the pill below the icon when the left is too narrow, and hides it on Escape, which still closes the dock.

### Position

- `settings.position` is one of the four corners, the `PLACES` of `src/domain/position.ts`: an `anchor` (top, bottom) and an `align` (left, right). It is `null` until a corner is chosen, which means bottom right, or bottom left in the dev build, so that it does not cover the stable app. The page sends `null` as it is, and Rust finds the default by itself: `homePlace` in `position.ts` and `home_for` in `dock.rs` must agree. The monitor stays in `settings.screen`.
- Earlier versions had a place at the top center, and before that let the bar be dragged, so saved settings can hold a `center`, a `free` side, with `x` and `y` as fractions of the work area, and a `locked` field. They are turned into a corner when read, never rejected, and the next save writes the corner alone:

| Saved | Corner |
| --- | --- |
| `anchor: "free"` | Top when `y` < 0.5, else bottom. Then as below |
| At the top, `align: "free"` | Left when `x` < 0.25, right when `x` > 0.75, else it was the top center: bottom right |
| At the bottom, `align: "free"` | Left when `x` < 0.5, else right |
| `align: "center"`, at the top or the bottom | Bottom right |
| An unknown side, a fraction outside 0 to 1, a free side without its fraction | Bottom right |

- These corners are the same in both builds: only `null` gives the default of the build.
- `parsePosition` in `position.ts` and `preset` in `dock.rs` both do it and must agree. Their tests share the same table.

### Trying it

- To try the window without Windows, run the app on a virtual X screen (`Xvfb`, `openbox`, `xdotool`) inside `dbus-run-session`. The window never gets the keyboard there, so Escape has to be tried in a browser.
- To measure smoothness, start a build with another `identifier` and `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9334`, then record `requestAnimationFrame`. Expect one frame per screen refresh.

## Tests of a click

- Most tests draw a component to a string, without a page. `App.test.ts`, `FeedbackView.test.ts`, `GrokBuildRow.test.ts`, `Panel.test.ts`, `ProjectSection.test.ts`, `useLive.test.ts` and `VersionRow.test.ts` need clicks, so their first line asks for `happy-dom`. It computes no layout: sizes and animations have to be checked in a real browser.

## Pitfalls

- Workflow runs started by a comment carry the title of the issue or PR, not its number or branch.
- Any comment starts a "Claude Code" run that is then skipped. Ignore skipped runs.
- A rerun keeps the `created_at` of the first try, and only `run_started_at` moves. `next-issue.sh` reruns failed reviews, so a wait counted from `created_at` would call each rerun stuck at once. On a first try the two are the same.
- A rerun also keeps the id of the run, and only `run_attempt` goes up. The jobs that Rust kept can then be those of the earlier try, so `failedState` ignores jobs of another attempt, and a rerun that fails again says "Check run logs" until the app restarts.
- GitHub links a PR to its issue only when the PR targets the default branch.
- Fine-grained tokens have no "Checks" permission. On a private repo, a pull request with a failed check therefore says "in review": nothing tells that there are checks at all.
- The build shortens CSS values, even in custom properties: `--flyout: 150ms` ships as `.15s`. Code that reads one must expect both. `npm run dev` does not shorten, so the difference only shows in the built app.
- Halfway through a `0fr` to `1fr` animation, the browser applies the fraction twice: the drawer has 60% of the height of its tasks, and the row inside it 60% of that. The drawer itself has to cut what crosses its edge (`overflow: hidden` on `.drawer`). On `.drawer-inner`, it leaves a gap under the tasks during the slide.
