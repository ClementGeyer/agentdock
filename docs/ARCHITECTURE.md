# Architecture

<!-- How the code is organized and why. Updated in the same PR as the code. -->

## Overview

- Rust (`src-tauri/`) owns the window, the tray and every GitHub request. The token never reaches the web page.
- React (`src/`) turns GitHub data into stages and draws the dock.

## Reading GitHub

- `src-tauri/src/github.rs` exposes two commands: `github_query` (GraphQL, refuses anything but a query) and `github_runs` (workflow runs of one repo). There is no general "call this URL" command, on purpose.
- The token comes from `gh auth token`, is kept in memory for five minutes and is asked again after a 401. gh tokens can expire after a few hours and renew themselves.
- `github_runs` uses ETags: an unchanged answer does not count against the rate limit.
- `src/github/queries.ts` asks for all followed repos in one request. `src/github/schedule.ts` decides when to ask again: 10 s when something runs, 30 s otherwise, slower near the rate limit or after errors.
- `gh event listen` pushes events without polling, but it is a preview, covers pull requests only and its subscriptions last 24 hours. Worth another look later.

## From GitHub data to lines

- `src/domain/stage.ts` gives each issue one stage and one reason. `src/domain/news.ts` picks what deserves a notification. Both are pure functions, tested with the builders in `fixtures.ts`.
- `src/domain/fold.ts` decides which lines a project shows, which go behind a counter, when a project is idle and when tasks take one row each.
- `src/domain/tally.ts` counts tasks by state across all projects. The bar and the top of the panel draw the same result with `src/ui/Marks.tsx`.
- `src/domain/identity.ts` gives a project a random color the first time it appears, among the least used ones. It is saved with the settings, where it can be changed.
- `src/domain/agent.ts` finds the AI on a task, in this order: the `Co-authored-by` line of the latest signed commit (the only place that names the model used), the PR's account, its branch prefix. Before the first commit, a running job is Claude with the `--model` of the repo's `claude.yml`. Add a new AI to its `AGENTS` list.
- `src/state/useDock.ts` runs the refresh loop. `src/state/sample.ts` replaces GitHub with a pretend team: used in a browser and by the "Sample data" setting.

## The window

- It always has the size of the open panel and lets clicks through while closed. Resizing it on hover made the content jump, so Rust (`dock.rs`) follows the pointer every 60 ms and tells the page when it enters or leaves.
- The page sends the real size of the bar and panel with `dock_layout`, so empty space never blocks a click.

- `App.tsx` measures the bar and the panel and gives both heights to CSS, which animates the surface between them. While the pointer holds the dock open, the surface never gets shorter: it would slip away from under the pointer and close.
- To measure smoothness, start a build with another `identifier` and `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9334`, then record `requestAnimationFrame`. Expect one frame per screen refresh.

## Pitfalls

- Workflow runs started by a comment carry the title of the issue or PR, not its number or branch.
- Any comment starts a "Claude Code" run that is then skipped. Ignore skipped runs.
- GitHub links a PR to its issue only when the PR targets the default branch.
