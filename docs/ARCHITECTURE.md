# Architecture

<!-- How the code is organized and why. Updated in the same PR as the code. -->

## Overview

- Rust (`src-tauri/`) owns the window, the tray and every GitHub request. The token never reaches the web page.
- React (`src/`) turns GitHub data into stages and draws the dock.
- The version is in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`. Change all four together: `src/config.test.ts` checks that they agree. `tauri.conf.json` takes it from `package.json`.

## Reading GitHub

- `src-tauri/src/github.rs` exposes three commands, all read-only: `github_query` (GraphQL, refuses anything but a query), `github_runs` (workflow runs of one repo) and `github_run_jobs` (jobs and steps of one run). There is no general "call this URL" command, on purpose.
- The token comes from `gh auth token`, is kept in memory for five minutes and is asked again after a 401. gh tokens can expire after a few hours and renew themselves.
- `github_runs` uses ETags: an unchanged answer does not count against the rate limit.
- `github_run_jobs` is only for failed runs. `fetchLive` calls it for the runs of `failedRuns` in `stage.ts`: Claude's last run on an open `in-progress` issue, when it ended in `failure`, `timed_out`, `startup_failure` or `cancelled`. A healthy refresh never calls it. Rust keeps the answer by run id until the app quits, so each run is asked once. An error is not kept: the refresh goes on without the jobs, and the next one asks again.
- `src/github/queries.ts` asks for all followed repos in one request. `src/github/schedule.ts` decides when to ask again: 10 s when something runs, 30 s otherwise, slower near the rate limit or after errors.
- `gh event listen` pushes events without polling, but it is a preview, covers pull requests only and its subscriptions last 24 hours. Worth another look later.

## Sending feedback

- The app writes to GitHub in one place only, and only on a click on Submit: `submit_feedback` in `src-tauri/src/feedback.rs` runs `gh issue create --repo ClementGeyer/agentdock` with the user's own login. Everything the app does by itself stays read-only, and `github_query` still refuses anything but a query.
- Rust checks the category and the message again, whatever the page sent, before it starts `gh`. `run_gh` in `github.rs` finds and starts it, for the token too: always a list of arguments, never a shell.
- What `gh` prints never reaches the page, since it can hold local paths. The page gets the address of the new issue, only when it is exactly one on this repo, or a kind of error, and has its own words for each kind. `gh` ends with code 4 when it needs a login.
- When it fails for any reason, or in a browser, one button opens the new issue page of GitHub, already filled in. `src/domain/feedback.ts` writes that link, with the same title and body as `feedback.rs`. The two must agree: their tests share the same table.
- Windows opens no link longer than about 2080 characters, and `openLink` ignores the failure. The link stops at 2000: a longer message only has its start in it, and the form says to copy the rest.
- A message has at most 4000 characters. The page counts them like `maxLength`, where an emoji is two, and Rust counts it as one, so Rust never refuses what the form accepts.

## From GitHub data to lines

- `src/domain/stage.ts` gives each issue one stage and one reason. `src/domain/news.ts` picks what deserves a notification. Both are pure functions, tested with the builders in `fixtures.ts`.
- A run of any workflow that stays `queued` for two minutes (`STUCK_QUEUED_MS` in `stage.ts`) turns its task into "Waiting for runner": `attention` and `broken`, so it counts as needs input and is notified once. It costs no request: it reads the runs already fetched. A run belongs to an issue by its title, and to a pull request by its title or its branch. `next-issue.yml` started by hand, by its schedule or by the auto-merge has the title "Next issue", so it matches no issue. The warning replaces every other state except, most important first: Claude at work in a run that has a runner, "Blocked", and a failed check or a merge conflict. The comment of `stuckState` gives the reasons.
- A failed run turns its issue into "Run failed", "Run timed out" or "Run cancelled": `attention` and `broken`. `failedState` in `stage.ts` gives the reason, and never guesses one. Most sure first: the conclusion of the run, a runner that went away (a failed job without steps, or with a step still `in_progress`), a limit, the step that failed, else "Check run logs".
- "Usage limit reached" needs the action to say it, in Claude's last comment since the run started. `claude-code-action` writes its error above a `---` line, and only that part counts: Claude's own words, under it or next to a checklist, can talk about limits. The action only writes the error when it fails before Claude starts. A limit reached later leaves "Claude encountered an error" alone, so the line names the step that failed.
- An issue whose pull request merged into another branch than the default one stays open until a workflow closes it. `buildProject` already draws the two as one "Merged" line, under the issue, so a refresh in between shows no duplicate. After 24 hours the line leaves, even if the issue is still open. An issue that was reopened keeps its own line: it has an open pull request, or `isReopened` in `stage.ts` finds a `Claude Code` run that is active or started after the merge, the `ready` label, or `blocked` with a comment after the merge. `in-progress` proves nothing, because a merge leaves it.
- `Item.runUrl` is the run behind the state. A click opens it only on "Waiting for runner" and on a failed run (`ItemLine.tsx`), and `Item.url` stays the issue or the pull request.
- `AGENT_BRANCH` in `stage.ts` lists the branch prefixes of the AI agents: `claude/`, `codex/`, `copilot/`, `cursor/` and `devin/`. `<prefix>issue-<n>-` links a pull request to issue `n`, and a draft on any branch with one of these prefixes waits for Clément. It is apart from the `AGENTS` list of `agent.ts`, which only names the AI and knows more of them.
- `projectLabels` in `stage.ts` gives the name of each project on screen: the repo's name, or `owner/repo` when two followed repos of different owners share it, whatever the case. `Panel.tsx` computes it once and passes it down. `Project.name` always stays the short one, and colors, settings and React keys use `Project.repo`.
- `src/domain/fold.ts` decides which lines a project shows, which go behind a counter (the queue), and when a project is idle ("asleep" on screen). The number of tasks never changes how a line is drawn: when they do not all fit, `.scroll` scrolls under the header.
- `src/domain/lastWork.ts` finds the last real work on a repo, which `buildProject` puts in `Project.lastWorkAt`. It reads the raw data, never `project.items`, which leaves out what finished more than 24 hours ago. Only these count: the start or end of a `Claude Code` or `Claude Code Review` run that is neither skipped nor scheduled, an issue created or closed, a pull request created or merged, and `updatedAt` on an open pull request. Everything else can move without work: the other workflows (`Next issue`, auto-merge, branch cleanup, `CI`, `Rust`), and `updatedAt` on an issue, which a label changes. It is `null` when nothing in the fetched window counts: "No agent runs yet".
- `src/domain/tally.ts` counts tasks by state across all projects. `segments()` folds failures and questions into one "needs input" state and keeps coding, review, queued and done apart: a new state needs its icon in `StateCount.tsx`. The queue only counts when there is nothing else. The segments are drawn by `src/ui/StateCount.tsx` on the closed bar (`Bar.tsx`) and at the top of the panel (`Panel.tsx`). Both show only icons and numbers: the words of each count, most urgent first, are for screen readers, and for the pointer in the panel.
- `src/domain/identity.ts` gives a project a random color the first time it appears, among the least used ones. It is saved with the settings, where it can be changed.
- `src/domain/agent.ts` finds the AI on a task, in this order: the `Co-authored-by` line of the latest signed commit (the only place that names the model used), the PR's account, its branch prefix. Before the first commit, a running job is Claude with the `--model` of the repo's `claude.yml`. Add a new AI to its `AGENTS` list, and to `AGENT_BRANCH` in `stage.ts` for its branches to link issues. The effort is never in a commit: it comes from `--effort` in the same `claude.yml`, else `CLAUDE_CODE_EFFORT_LEVEL`, else `effortLevel` in its settings. `stage.ts` gives it to every Claude agent, wherever its model comes from, and to no other AI.
- `src/state/useDock.ts` runs the refresh loop. `src/state/sample.ts` replaces GitHub with a pretend team, in a browser only: the installed app never shows it, and a `sample` saved by an older version is dropped when the settings are read.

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
- What differs between systems in the app: `zoom` and `move_to` in `dock.rs`, `gh_programs` in `github.rs`, `Accessory` and `Reopen` in `lib.rs`, `restart_app`, the icon of `tray.rs` and `autostartLabel` in `words.ts`. `tauri.macos.conf.json` holds the bundle settings of macOS, which Tauri merges by itself.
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
- The queue is in a `Drawer` (`ProjectSection.tsx`) behind a "N tasks in queue" toggle, which stays in the page when it is closed, so that it can slide both ways. Under it, `.finished` holds the tasks that just finished, and is only in the page when there are some. `inert` keeps the keyboard and screen readers out of a closed drawer. CSS animates `grid-template-rows` from `0fr` to `1fr`, the only animation that changes the layout. The `ResizeObserver` of `App.tsx` gives the panel its new height at every frame, before it is painted, and calls `onShrink` at every frame that gets shorter. The 250 ms of `useOpen.ts` therefore count from the end of the slide.
- The time since the last real work ("3h ago") is `DoneToday` in `ItemLine.tsx`. It is the last part of the `.project-band`, after the name and the crayon, on the busy projects (`ProjectSection.tsx`) and on the asleep cards (`Panel.tsx`), which are that band alone. An auto margin holds it against the right edge. The name is as wide as its words and the only part of the band that shrinks, and the hidden crayon keeps its width right after it, so neither the crayon nor a long name ever moves the time.
- Settings, Followed repos and Feedback size to their own compact natural content height, independent of the height of the work view, pinned or not (the earlier `keepsHeight` lock in `Panel.tsx` is removed by #71). `measure` sizes every view, these three included, to the active view's own content height, clamped to the panel limits, and returning to the work view restores its live content height.
- Followed repos (the `"repos"` view of `Panel.tsx`) opens from its row in Settings, and in one click from the work view when no repo is followed. Its Back goes to Settings either way.
- The feedback form (the `"feedback"` view, `FeedbackView.tsx`) opens from its row in Settings and nowhere else, and its Back goes to Settings. What is typed stays when the dock closes, and is gone after Back.
- The window and the page never move in the same frame. When the bar changes place inside the window (another direction, another pivot), Rust has the page hide the dock for 50 ms while the window jumps. A bar that only changes size never moves the window: `spot_for` places the bar and the panel separately, against the same side.
- `useOpen.ts` decides when the panel opens: 60 ms after `dock:pointer` says the pointer is in, at once when pinned. It closes 220 ms after the pointer has left, or a second after when the panel got shorter less than 250 ms before: then the edge moved, not the pointer, which needs the time to come back. A search field that has the keyboard also keeps it open, until the field is left or Escape: the list it filters gets shorter, and the pointer would be outside in the middle of a word. So does the message of the feedback form, which takes a while to write.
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

- Most tests draw a component to a string, without a page. `App.test.ts`, `FeedbackView.test.ts`, `Panel.test.ts`, `ProjectSection.test.ts` and `VersionRow.test.ts` need clicks, so their first line asks for `happy-dom`. It computes no layout: sizes and animations have to be checked in a real browser.

## Pitfalls

- Workflow runs started by a comment carry the title of the issue or PR, not its number or branch.
- Any comment starts a "Claude Code" run that is then skipped. Ignore skipped runs.
- A rerun keeps the `created_at` of the first try, and only `run_started_at` moves. `next-issue.sh` reruns failed reviews, so a wait counted from `created_at` would call each rerun stuck at once. On a first try the two are the same.
- A rerun also keeps the id of the run, and only `run_attempt` goes up. The jobs that Rust kept can then be those of the earlier try, so `failedState` ignores jobs of another attempt, and a rerun that fails again says "Check run logs" until the app restarts.
- GitHub links a PR to its issue only when the PR targets the default branch.
- Fine-grained tokens have no "Checks" permission. On a private repo GitHub answers `null` for each check (see cli/cli#12597), `readCheck` in `stage.ts` throws on it and the whole refresh fails. Not handled yet.
- The build shortens CSS values, even in custom properties: `--flyout: 150ms` ships as `.15s`. Code that reads one must expect both. `npm run dev` does not shorten, so the difference only shows in the built app.
- Halfway through a `0fr` to `1fr` animation, the browser applies the fraction twice: the drawer has 60% of the height of its tasks, and the row inside it 60% of that. The drawer itself has to cut what crosses its edge (`overflow: hidden` on `.drawer`). On `.drawer-inner`, it leaves a gap under the tasks during the slide.
- Inside `.item`, `left: 0` on an absolute child is the start of its grid column, not of the line: the track on the bottom edge starts 35 px in, level with the title. On `data-under` lines it is in the flow and starts at the left edge of the line.
