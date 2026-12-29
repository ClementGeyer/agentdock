# Brief

<!-- One page max. Validated by Clément. Replace what is no longer true, do not append history. -->

## Project goal & audience

Clément plans projects by chat, then AI agents do the work in GitHub issues and pull requests. Following it means opening repos, issues, PRs and Actions one by one. agentdock is a small, premium desktop dock for Mac and Windows, on the edge of the screen that shows all of it live: what is queued, what Claude is coding, what is in review, what is merged and what needs Clément. For Clément only, for now.

## Stack

Tauri 2, React, TypeScript, Vite, Rust. Not Next.js or Vercel: a website cannot stay on top of other windows.

## Current priorities, in order

1. A prototype Clément can install and test
2. Adjust it from his feedback

## Decisions made & why

- One line per issue, followed from creation to merge: the story matters, not raw workflow runs.
- A thin bar on the right edge that opens on hover, and can be pinned.
- Repos with the `ready`, `in-progress` and `blocked` labels are followed automatically.
- View only: background GitHub polling is read-only and the app never writes to GitHub on its own. The only exception is the in-app feedback form, approved by Clément: when the user submits it, the app runs `gh issue create` to `ClementGeyer/agentdock`.
- Uses the existing `gh` login. No server, so data refreshes by polling.
- Releases: never promote `debug` to `main` or tag a release until the latest `dev-latest` build on `debug` is green on every release platform (Windows and Mac). If a platform job was canceled or failed, re-run it and wait for green first.

## What I do not want

- A full PR review or merge workstation
- Notifications for everything: only blocked, failed and merged
- Anything that looks like a generic admin dashboard
