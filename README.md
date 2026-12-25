# agentdock

A small Windows dock that shows, live, what your AI team is doing on GitHub.

A small bar floats at the bottom right of the screen, or at the place chosen in Settings. Move the pointer onto it to see every issue on its way from queued to merged, with what Claude is doing right now. Click a line to open it on GitHub. The app only reads: it never changes anything on GitHub.

## Install

1. Install [GitHub CLI](https://cli.github.com) and sign in once with `gh auth login`.
2. Download `agentdock_x.y.z_x64-setup.exe` from [GitHub Releases](https://github.com/ClementGeyer/agentdock/releases) and run it. The installer is not code-signed yet, so Windows may warn you about it.

## Use

- **Bar:** how many tasks are in each state, for all projects. Coral diamond: something failed or needs you. Slanted amber bars: coding, in review, or waiting in the queue when nothing else happens. Green dot: finished in the last 30 minutes. Crescent: every project is asleep. Dotted line: GitHub does not answer.
- **Panel:** the same counts, then every task. Red diamond: something failed. Red bubble: a task needs you. Amber dot: coding. Dotted blue ring: in review. Green check: finished. Projects with nothing to show are asleep, one per row at the bottom.
- **Pin:** keeps the panel open. Escape closes it.
- **Tray icon:** a click opens or closes the panel, a right click can quit.
- **Crayon:** appears when the pointer is on a project name. Changes its color or stops following it.
- **Settings:** position, screen, start with Windows, notifications, followed repos, sample data to try the dock, and updates.

Repos with the labels `ready`, `in-progress` and `blocked` are followed automatically.

## Updates

When it starts, then every 6 hours at most, the app checks [GitHub Releases](https://github.com/ClementGeyer/agentdock/releases) for a new version. Nothing installs by itself: the last row of Settings shows your version and, when there is a newer one, an "Update to x.y.z" button. The button downloads the installer, checks its signature, installs it and restarts agentdock. When the last check did not work, for example offline, the row offers "Check for updates" instead. None of this uses your GitHub login.

## Privacy and the GitHub token

- **Where the token comes from:** the app uses the GitHub CLI login already on your computer. It reads its token by running `gh auth token`.
- **Where it stays:** in the Rust side of the app, in memory. It is never sent to the page, logged or written to disk.
- **What the app does with it:** it only reads GitHub, and never changes anything there.
- **No server, no analytics.**
- **What the token can do:** whatever your `gh` login can do. If you want less, sign `gh` in with a [fine-grained token](https://github.com/settings/personal-access-tokens) limited to reading the repos you follow: Actions, Commit statuses, Contents, Issues and Pull requests, all read-only. GitHub does not let these tokens read check results on private repos, and the app does not handle that yet: it can show an error instead of your projects.

## Develop

Needs Node 22 or later, Rust and the Visual Studio C++ build tools.

| Command | What it does |
| --- | --- |
| `npm run dev` | The interface in a browser, on sample data |
| `npm run tauri dev` | The real app, reloading as you edit |
| `npm run lint`, `npm test`, `npm run build` | The checks CI runs |
| `npm run tauri build -- --no-sign` | The installer, in `src-tauri/target/release/bundle/nsis/`. Only the release workflow has the key that signs updates |

The goal and priorities are in [BRIEF.md](BRIEF.md), the design in [docs/DESIGN.md](docs/DESIGN.md) and the code in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## License

[MIT](LICENSE). Made by [Clément Geyer](https://github.com/ClementGeyer), [@cge_dev](https://x.com/cge_dev) on X.
