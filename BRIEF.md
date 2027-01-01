# Brief

<!-- One page max. Validated by Clément. Replace what is no longer true, do not append history. -->

## Project goal & audience

agentdock is a small, calm desktop dock for Mac and Windows on the edge of the screen that monitors how people use AI in their workflow across every repo type — solo and team. It watches GitHub activity across all AI workflows (issue → Actions agent → PR, local agents pushing direct commits or opening PRs, cloud agents such as Copilot, Cursor, Codex, Devin and Jules, and hand commits). It also shows coding agents live while they work, before anything is pushed: local Claude Code and Claude desktop Code tab sessions, local Codex CLI and desktop sessions, and Grok Build cloud agents. It shows who is running which AI and what is happening, without opening GitHub. Built for solo developers and teams running coding agents on personal, org/team, fork, monorepo, private and public repositories.

## Stack

Tauri 2, React, TypeScript, Vite, Rust. Not Next.js or Vercel: a website cannot stay on top of other windows.

## Current priorities, in order

1. Multi-workflow detection and attribution across solo and team repos (issue → Actions → PR, local-agent direct-commit sessions, local-agent PRs, cloud-agent PRs via a config table, and hand commits).
2. Unified monitoring UI: one single list (active repos with uniform 2-line rows, then asleep repos), dimmed stuck runs, inline same-file overlap, quiet hand-commit footer, and silent bot-noise hiding.
3. Scale cleanly across many repos with conditional requests (ETags), GraphQL batching, and adaptive polling.

## Decisions made & why

- **Monitoring only**: no action buttons, no tabs, no "waiting on you" section, and no red waiting counter. Background GitHub polling is read-only and the app never writes to GitHub on its own. The only exception is the user-submitted in-app feedback form, approved by Clément: when submitted, the app runs `gh issue create` to `ClementGeyer/agentdock`.
- **Single unified list, uniform 2-line rows**: active repos with their runs first, then asleep repos. Line 1 shows the title and ref (`main`, `PR #208`, `#199`); line 2 shows `Person · AI tool · what's happening`. Direct-commit sessions close after **60 minutes** of quiet. Stuck runs (failed run, waiting for runner, merge conflict, **no progress for 2 hours**, or a **draft PR older than 3 days**) use their normal icon, dimmed, with the reason in plain muted text. Same-file overlap sits inline in the row (`also edited by Sarah`). Hand commits sit in a quiet footer line (`You pushed 2 commits to main`). Clicking a repo name still opens GitHub; clicking the rest of the repo header band (or a subtle chevron that does not look like a button) opens the expanded repo view. Bot noise (Dependabot, Renovate, merge-queue `gh-readonly-queue/*` branches) is hidden with no "hidden" line.
- **Config-driven attribution**: AI tools and noise bots live in a config table (never hardcoded). Attribution ignores committers, trusts author emails only when mapped to a GitHub account, reads squash merges from the PR's own commits, and resolves who launched an AI via a deterministic fallback chain.
- **Live agents before push (planned)**: three sources, all monitoring-only and read-only. Local Claude Code / Claude desktop Code tab sessions and local Codex CLI / desktop sessions are read from their session files on this machine, on Windows and Mac. Grok Build cloud agents are listed through the Grok Build Cloud Agents API with a user-provided API key kept in the OS keychain. A live session shows as a **live/working (pre-push)** run in its repo's block, in the same uniform 2-line row. Once the agent pushes, the live run and the GitHub run are merged so the agent shows once. The visuals of the new state wait for Max's design intent.
- **Privacy of live sources**: read only metadata (status, repo, branch, last activity, title). Never send transcript content anywhere, never write to or lock the agents' files, and never log or show a key. No new network calls except the Grok Build API.
- **Honest limits**: local work is invisible until it is pushed, unless a live source above sees it on this machine or in the user's Grok Build account. Agents on another machine, and local agents other than Claude and Codex, stay invisible until they push. Commits without an AI trailer look human.
- **Edge dock & auth**: a thin bar on the edge of the screen that opens on hover and can be pinned. Uses the existing `gh` login with no server; data refreshes by polling.
- **Releases**: never promote `debug` to `main` or tag a release until the latest `dev-latest` build on `debug` is green on every release platform (Windows and Mac). If a platform job was canceled or failed, re-run it and wait for green first.

## What I do not want

- Action buttons, tabs, a "waiting on you" section, a red waiting counter, or a PR review/merge workstation
- A "hidden" count or footer for filtered bot noise (Dependabot, Renovate, merge-queue branches)
- Notifications for everything: keep quiet by default
- Anything that looks like a generic admin dashboard
