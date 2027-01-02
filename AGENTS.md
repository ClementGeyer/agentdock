# agentdock

Start with the request and the relevant code. Check the linked issue or PR for decisions and work already underway. Use [BRIEF.md](BRIEF.md) for product direction. Change it only at Clément’s request.

## Who does what

- **Monitoring** — Grokbot can read GitHub issues, PRs and checks. Report changes, blockers and decisions needed since the last update. A status check never starts work, retries a job or changes labels.
- **Small batches** — Group related feedback into one testable change per issue. Check for duplicates. Keep unrelated fixes separate. When asked to prepare a batch, leave it unqueued. When asked to run it, queue only approved, independent items, up to five at a time. Hold dependent items until prerequisites land.
- **Larger features** — Work directly with Clément in Codex or Claude Desktop. Start from `debug` on a short-lived branch such as `feat/search`. A GitHub issue is optional. Keep this work out of the automated queue.
- **Switching tools** — One implementer at a time. Before taking over queued work, confirm the previous run has ended and the issue has neither `ready` nor `in-progress`. Otherwise the queue can restart Claude. Continue on the existing branch. Leave the branch, decisions, checks run and next step in the issue or PR, or in the local handoff if unpublished. Only pushed work is visible to a remote agent.

## GitHub automation

- Only on explicit approval, apply `ready` as the owner. The lowest numbered ready issue runs first. The queue sets `in-progress` and comments to start Claude. Never put these labels on desktop work. An owner comment beginning with `@claude ` also runs Claude.
- Keep the assigned `claude/issue-N-…` branch and open one PR into `debug` with `Closes #N`. Only queued work can auto-merge after successful checks and resolved threads. Desktop PRs merge manually. For optional Claude review, Clément adds `review-ai` to a PR (remove and reapply to repeat). Samwise and Phil are on demand.
- No automatic retries. If stuck, report the reason. To park the issue, remove `in-progress` before adding `blocked` (this can advance the queue). For a handoff, confirm the previous run ended. To retry a fixed PR, run the auto-merge workflow on `main` with its number. To resume an idle queue, run Next issue on `main`.
- Keep PRs focused. The CI limit into `debug` is 800 changed lines excluding lockfiles and snapshots. Split larger changes or ask Clément for `size-ok`. Only Clément promotes `debug` to `main`.

## Project rules

- Keep GitHub monitoring read-only. Only the user-submitted feedback form may create an issue in ClementGeyer/agentdock. Keep the GitHub token in Rust. Never log, persist or expose it to the webview. Read only live session metadata and leave agent files untouched.
- Support Windows and macOS together. Keep stage logic pure and isolate platform differences in testable functions.
- See [architecture](docs/ARCHITECTURE.md) for data flow and [design](docs/DESIGN.md) for UI changes. Read only relevant sections. Update them when a decision or contract changes.
- Add tests for changed behavior. Run `npm run lint`, `npm test` and `npm run build` for code changes. For Rust changes also run `cargo clippy` and `cargo test` in `src-tauri/`.
- For immediate testing, quit the installed Dev app and run `npm run tauri:dev` locally. Use `npm run tauri:build:dev` for a local installer.
- At 04:17 UTC daily, Dev Release publishes a signed update from `debug` only if app files changed. No per-PR builds or version bumps. Dev versions advance automatically. Keep the four package and Cargo version files in sync when preparing stable releases.
- Before promotion or a release tag, verify the latest `dev-latest` build succeeded on every platform in `.github/platforms.json`. A cancelled build does not count.
