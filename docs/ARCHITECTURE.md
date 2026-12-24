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
- `src/domain/fold.ts` decides which lines a project shows, which go behind a counter, when a project is idle ("asleep" on screen) and when tasks take one row each.
- `src/domain/tally.ts` counts tasks by state across all projects. `segments()` folds the result into three states, drawn by `src/ui/StateCount.tsx` on the closed bar (`Bar.tsx`) and at the top of the panel (`Panel.tsx`). The first tally is the most urgent one: the panel also says it in words.
- `src/domain/identity.ts` gives a project a random color the first time it appears, among the least used ones. It is saved with the settings, where it can be changed.
- `src/domain/agent.ts` finds the AI on a task, in this order: the `Co-authored-by` line of the latest signed commit (the only place that names the model used), the PR's account, its branch prefix. Before the first commit, a running job is Claude with the `--model` of the repo's `claude.yml`. Add a new AI to its `AGENTS` list. The effort is never in a commit: it comes from `--effort` in the same `claude.yml`, else `CLAUDE_CODE_EFFORT_LEVEL`, else `effortLevel` in its settings. `stage.ts` gives it to every Claude agent, wherever its model comes from, and to no other AI.
- `src/state/useDock.ts` runs the refresh loop. `src/state/sample.ts` replaces GitHub with a pretend team: used in a browser and by the "Sample data" setting.

## The window

- It sits at the top center of the chosen screen's work area. It always has the size of the open panel and lets clicks through while closed. Resizing it on hover made the content jump, so Rust (`dock.rs`) follows the pointer every 60 ms and tells the page when it enters or leaves.
- The page sends the real size of the bar and panel with `dock_layout`, so empty space never blocks a click. Rust centers both in the window. Their heights include the 12 px gap above the dock, so that throwing the pointer against the top of the screen works.
- The gap is in two places that must agree: `--gap` in `styles.css` and `GAP` in `dock.rs`.
- `settings.side` is still saved and shown in the settings, but it no longer moves the dock.
- `App.tsx` measures the bar and the panel and gives their sizes to CSS, which animates the surface between them. The width of the bar is rounded to an even number: the bar and the panel share a center, and half a pixel would make the words tremble. While the pointer holds the dock open, the surface never gets shorter: it would slip away from under the pointer and close.
- `src/ui/Tooltip.tsx` draws the tooltips of the header icons inside the panel, because the window cuts native ones and `.surface` cuts what crosses its edge. CSS shows them on hover and keyboard focus. The component drops the pill below the icon when the left is too narrow, and hides it on Escape, which still closes the dock.
- To measure smoothness, start a build with another `identifier` and `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9334`, then record `requestAnimationFrame`. Expect one frame per screen refresh.

## Pitfalls

- Workflow runs started by a comment carry the title of the issue or PR, not its number or branch.
- Any comment starts a "Claude Code" run that is then skipped. Ignore skipped runs.
- GitHub links a PR to its issue only when the PR targets the default branch.
