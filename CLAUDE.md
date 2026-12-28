# Instructions for Claude

@BRIEF.md

You start with no memory of earlier conversations. What the next Claude needs to know must be written in this repo or in the issue.

Read `docs/ARCHITECTURE.md` before touching code and `docs/DESIGN.md` before touching anything visible. `BRIEF.md` only changes when Clément asks for it.

## Rules

- One issue, one branch, one PR into `debug`. Only Clément promotes `debug` to `main`. Always open the PR yourself via `gh pr create --base debug` before finishing (with `Closes #<number>` in the PR body), and never stop at a `quick_pull` / `Create PR` link.
- The app is read-only: background GitHub polling never writes, and never add a GitHub mutation. The only exception is the user-submitted in-app feedback form, which runs `gh issue create` to `ClementGeyer/agentdock`.
- The GitHub token stays in Rust. Never send it to the web page, log it or save it to disk.
- Run `npm run lint`, `npm test` and `npm run build`, plus `cargo clippy` and `cargo test` in `src-tauri/` when Rust changes.
- Every change ships to every platform of `.github/platforms.json` (Windows and macOS today). Never release or finish a feature for one of them only. When a system needs something of its own, handle all of them, and keep the choice in a function that takes the system so that it can be tested anywhere.
- Add tests for the behavior you change. Stage logic lives in pure functions so it can be tested without GitHub.
- Update `docs/ARCHITECTURE.md` in the same PR as the code.
- Bump the patch version by 1 (`1.0.X` -> `1.0.X+1`) in every PR merged into `debug` (keep `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, and `src-tauri/Cargo.lock` in sync; `src-tauri/tauri.conf.json` already reads `../package.json`). Only bump the minor version (`1.0.X` -> `1.1.0`) when an issue explicitly asks for it.
