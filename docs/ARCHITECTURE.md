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

- The window always has the size of the open panel (416 px wide, 760 px tall at most plus the gap) and lets clicks through around the closed bar. Resizing it on hover made the content jump, so Rust (`dock.rs`) follows the pointer every 60 ms and tells the page when it enters or leaves.
- The page sends the real size of the bar and panel, the saved position and the screen with `dock_layout`. Rust keeps no setting of its own. Everything is computed from the screen's work area, which leaves out the taskbar, and checked again every 1.5 s.
- `spot_for` places the bar first, then the panel, then the window around them. The window sits so that the bar is at its saved spot and the panel has room to open. It answers with two things in `dock:placed`: does the panel grow upward (`up`), and where is the bar along the panel (`pivot`: 0 left, 0.5 center, 1 right). `usePlacement.ts` gives them to CSS, which needs nothing else.
- `live_rect` is the part that reacts: exactly the bar or the panel, plus the 12 px gap down to the edge it is anchored to, so that throwing the pointer against that edge works. A free bar has no such gap.
- The gap is in two places that must agree: `--gap` in `styles.css` and `GAP` in `dock.rs`. So is the drag threshold: `DRAG_FROM` in `position.ts` and `dock.rs`.
- `App.tsx` measures the bar and the panel and gives their sizes to CSS, which animates the edges of the surface between them. The left and right edges move separately, so the one the bar is pinned to never moves. The width of the bar is rounded to an even number: the bar and the panel can share a center, and half a pixel would make the words tremble. While the pointer holds the dock open, the surface never gets shorter: it would slip away from under the pointer and close.
- The window and the page never move in the same frame. When the bar changes place inside the window (another direction, another pivot), Rust has the page hide the dock for 50 ms while the window jumps. When a free bar changes width, the window moves to keep its center and `shift` tells the page to glide the difference.

### Position, drag and lock

- `settings.position` is `null` by default: bottom right, unlocked. Otherwise it has an `anchor` (top, bottom, free), an `align` (left, center, right, free), two fractions of the work area and `locked`. See `src/domain/position.ts`. The monitor stays in `settings.screen`.
- A snapped side is always at 12 px from its edge, on any screen and at any scale. Its fraction is saved, but only a free side reads it.
- The bar moves under the pointer, so the page cannot track a drag. It only says when the button goes down and up on the closed bar (`dock_drag`). Rust then follows the cursor every 8 ms, and on Windows reads the button itself, so releasing it outside the window works too. The page keeps the bar at the same place inside the window meanwhile.
- On release, `snap` turns the place of the bar into a position, Rust uses it at once and sends it in `dock:moved`, and the page saves it.
- Rust refuses a press when the dock is open or locked.
- `useOpen.ts` decides when the panel opens. Never while the button is down, nor after a drag until the pointer has left the bar. An unlocked bar waits 300 ms instead of 60: with 60, the panel was open before the button could go down, and only a closed bar can be dragged.
- To try a drag without Windows, run the app on a virtual X screen (`Xvfb`, `openbox`, `xdotool`) inside `dbus-run-session`. WebKitGTK ignores `user-select` without its prefix, so a second drag there can start on selected text and never end. WebView2 is fine.
- `src/ui/Tooltip.tsx` draws the tooltips of the header icons inside the panel, because the window cuts native ones and `.surface` cuts what crosses its edge. CSS shows them on hover and keyboard focus. The component drops the pill below the icon when the left is too narrow, and hides it on Escape, which still closes the dock.
- To measure smoothness, start a build with another `identifier` and `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9334`, then record `requestAnimationFrame`. Expect one frame per screen refresh.

## Pitfalls

- Workflow runs started by a comment carry the title of the issue or PR, not its number or branch.
- Any comment starts a "Claude Code" run that is then skipped. Ignore skipped runs.
- GitHub links a PR to its issue only when the PR targets the default branch.
- The build shortens CSS values, even in custom properties: `--close: 260ms` ships as `.26s`. Code that reads a time goes through `milliseconds` in `usePlacement.ts`. `npm run dev` does not shorten, so the difference only shows in the built app.
