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

## Pitfalls

- Workflow runs started by a comment carry the title of the issue or PR, not its number or branch.
- Any comment starts a "Claude Code" run that is then skipped. Ignore skipped runs.
- GitHub links a PR to its issue only when the PR targets the default branch.
