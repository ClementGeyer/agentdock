# agentdock

A small Windows dock that shows, live, what your AI team is doing on GitHub.

A small bar floats at the bottom right of the screen, or wherever you drag it. Move the pointer onto it to see every issue on its way from queued to merged, with what Claude is doing right now. Click a line to open it on GitHub. The app only reads: it never changes anything on GitHub.

## Install

1. Install [GitHub CLI](https://cli.github.com) and sign in once with `gh auth login`.
2. Run `agentdock_x.y.z_x64-setup.exe`. It is not signed yet, so Windows may warn you if you downloaded it.

## Use

- **Bar:** how many tasks are in each state, for all projects. Coral beacon: something failed or needs you. Slanted amber bars: coding, in review, or waiting in the queue when nothing else happens. Green dot: finished in the last 30 minutes. Crescent: every project is asleep. Dotted line: GitHub does not answer.
- **Panel:** the same counts, then every task. Red square: something failed. Red bubble: a task needs you. Amber dot: coding. Dotted blue ring: in review. Green check: finished. Projects with nothing to show are asleep, one per row at the bottom.
- **Move:** press the closed bar and drag it. It snaps to the edges, the corners and the center.
- **Lock:** parks the bar, which then cannot be dragged and opens faster.
- **Pin:** keeps the panel open. Escape closes it.
- **Tray icon:** a click opens or closes the panel, a right click can quit.
- **Crayon:** appears when the pointer is on a project name. Changes its color or stops following it.
- **Settings:** position, lock, screen, start with Windows, notifications, followed repos, and sample data to try the dock.

Repos with the labels `ready`, `in-progress` and `blocked` are followed automatically.

## Develop

Needs Node 22 or later, Rust and the Visual Studio C++ build tools.

| Command | What it does |
| --- | --- |
| `npm run dev` | The interface in a browser, on sample data |
| `npm run tauri dev` | The real app, reloading as you edit |
| `npm run lint`, `npm test`, `npm run build` | The checks CI runs |
| `npm run tauri build` | The installer, in `src-tauri/target/release/bundle/nsis/` |

The goal and priorities are in [BRIEF.md](BRIEF.md), the design in [docs/DESIGN.md](docs/DESIGN.md) and the code in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
