# agentdock

A small dock for Windows and macOS that shows, live, what your AI team is doing on GitHub.

A small bar floats at the bottom right of the screen, or in the corner chosen in Settings. Move the pointer onto it to see every issue on its way from queued to merged, with what Claude is doing right now. Click a line to open it on GitHub. The app only reads GitHub, the session files of Claude and Codex on this computer and, with an API key, your Grok Build cloud agents. The one thing it can write is the feedback you choose to send from Settings.

## Install

One step at a time, on Windows. On a Mac, see [Install on a Mac](#install-on-a-mac). You need a GitHub account.

### 1. Install GitHub CLI

agentdock signs in to GitHub through GitHub CLI, a small tool called `gh`.

1. Open the Start menu, type `PowerShell` and press Enter. A terminal opens.
2. Paste this command and press Enter. Accept what winget and Windows ask.

   ```powershell
   winget install --id GitHub.cli
   ```

3. Close the terminal window and open a new one. The old one does not know `gh` yet.

If `winget` does not work, download the installer from <https://cli.github.com> and run it instead.

### 2. Sign in to GitHub

1. In the new terminal, run:

   ```powershell
   gh auth login
   ```

2. Choose the answers with the arrow keys and press Enter after each one: **GitHub.com**, then **HTTPS**, then **Login with a web browser**. If it also asks to authenticate Git with your GitHub credentials, agentdock does not need it: answer `n` if you do not use Git.
3. The terminal shows a one-time code. Copy it, press Enter, paste it in the page that opens in your browser and approve.
4. Check that it worked:

   ```powershell
   gh auth status
   ```

   It should say "Logged in to github.com", with your account name.

### 3. Install agentdock

1. Open [GitHub Releases](https://github.com/ClementGeyer/agentdock/releases). Under the latest version, in **Assets**, download `agentdock_x.y.z_x64-setup.exe`. `x.y.z` is the version number.
2. Run the file. The installer is not code-signed yet, so Windows SmartScreen may appear and say that it protected your PC. Click **More info**, then **Run anyway**.
3. Follow the installer. If agentdock does not open at the end, start it from the Start menu.

### 4. Check that it works

A small dark bar floats at the bottom right of the screen, just above the taskbar. Move the pointer onto it: the panel opens.

Your repos get there in two ways:

- **Automatically (optional):** if a repo has the three labels `ready`, `in-progress` and `blocked`, it is followed without doing anything. These labels are only needed for this automatic discovery.
- **By hand:** for any other repo, open **Settings** in the panel, then **Followed repos**, and switch it on.

With no repo to follow, the bar says "All asleep". When nothing is going on in your repos, it counts them, like "3 asleep". Both are normal.

### 5. If something goes wrong

- **The terminal does not find `gh`, or agentdock says that GitHub CLI is not installed:** close every terminal window and open a new one. Then quit agentdock with a right click on its tray icon, and start it again.
- **agentdock says that you are signed out:** do step 2 again, then click "Try again" in the panel.
- **An error shows instead of your projects, and you signed `gh` in with a fine-grained token:** GitHub does not let these tokens read check results on private repos, and the app does not handle that yet. Sign in with the browser instead, as in step 2, then quit agentdock and start it again.

### 6. Optional: try versions before their release

`agentdock Dev` is a separate app for testing pre-releases. It installs side by side with the stable agentdock, with its own settings, and does not replace it. Both can run at the same time: it starts at the bottom left of the screen, says `DEV` at the top of its panel and has a violet dot on its tray icon. When there is one to try, it is on GitHub Releases, marked "Pre-release". You do not need it to use agentdock.

## Install on a Mac

For macOS 13.3 or later, on Apple silicon or Intel.

1. Install GitHub CLI, with [Homebrew](https://brew.sh) or from <https://cli.github.com>:

   ```bash
   brew install gh
   ```

2. Sign in, with the same answers as in [step 2](#2-sign-in-to-github) above:

   ```bash
   gh auth login
   ```

3. On [GitHub Releases](https://github.com/ClementGeyer/agentdock/releases), under **Assets**, download `agentdock_x.y.z_universal.dmg`. Open it and drag agentdock to **Applications**.
4. Open agentdock. It is not signed with an Apple certificate yet, so macOS blocks it the first time. Open **System Settings**, then **Privacy & Security**, scroll down and click **Open Anyway** next to agentdock. This is only needed once, not after updates.

   If there is no such button, this does the same:

   ```bash
   xattr -dr com.apple.quarantine /Applications/agentdock.app
   ```

The bar floats at the bottom right, above the Dock. agentdock has no icon in the Dock: open its panel or quit from its icon in the menu bar.

`agentdock Dev`, for trying versions before their release, is `agentdock.Dev_x.y.z_universal.dmg` in the release marked "Pre-release". Its first start is blocked the same way: `/Applications/agentdock Dev.app`, between quotes, is its name for the command above.

## Use

- **Bar:** how many tasks are in each state, for all projects. Slanted amber bars: coding. Dotted blue ring: in review. Three grey lines: waiting in the queue, when nothing else happens. Green dot: finished in the last 30 minutes. Crescent: every project is asleep. Dotted line: GitHub does not answer.
- **Panel:** the same counts, then every task on two rows: its title and number, then who, with which AI and what is happening. Amber dot: coding. Dotted blue ring: in review. Green check: finished. A dimmed mark means that the task is stuck, and its second row says why, like "merge conflict" or "no progress for 2h". An agent that works but did not push yet says "not pushed yet", and its mark is dimmed when it is idle or has gone quiet. Dependabot, Renovate and the temporary branches of the merge queue are never shown. Under the tasks, how many tasks wait in the queue (click to list them). On the right of each project name, how long ago something was last worked on, like "3h ago". Projects with nothing to show are asleep, one small card each at the bottom, with the same time.
- **One repo alone:** click its colored band, next to its name. The name itself opens the repo on GitHub.
- **Pin:** keeps the panel open. Escape closes it.
- **Tray icon:** a click opens or closes the panel, a right click can quit.
- **Crayon:** appears when the pointer is on a project name. Changes its color or stops following it.
- **Settings:** position, screen, start with Windows or at login, notifications, followed repos, Grok Build agents, feedback and updates.
- **Agents before they push:** the Claude Code and Codex sessions of this computer show by themselves, in the repos you follow. For the cloud agents of Grok Build, create a user API key in the Cursor dashboard and enter it in Settings, under **Grok Build agents**. Without a key, they are simply not read.
- **Send feedback:** in Settings. Submit creates an issue on [ClementGeyer/agentdock](https://github.com/ClementGeyer/agentdock/issues), from your GitHub account, with your message, the version of the app and the name of the system. If that does not work, a button opens the same issue in your browser.

Optionally, repos with the labels `ready`, `in-progress` and `blocked` are followed automatically. Any repo can be followed by hand in Settings, under Followed repos.

## Updates

When it starts, then every 6 hours at most, the app checks [GitHub Releases](https://github.com/ClementGeyer/agentdock/releases) for a new version. Nothing installs by itself: the last row of Settings shows your version and, when there is a newer one, an "Update to x.y.z" button. The button downloads the installer, checks its signature, installs it and restarts agentdock. When the last check did not work, for example offline, the row offers "Check for updates" instead. None of this uses your GitHub login.

## Privacy and the GitHub token

- **Where the token comes from:** the app uses the GitHub CLI login already on your computer. It reads its token by running `gh auth token`.
- **Where it stays:** in the Rust side of the app, in memory. It is never sent to the page, logged or written to disk.
- **What the app does with it:** it only reads GitHub. The one exception is the feedback form: when you press Submit, GitHub CLI creates the issue with your login.
- **Live agents:** to show agents before they push, the app reads the session files of Claude Code / Claude desktop and Codex on this computer, read-only, and lists your Grok Build cloud agents with an API key you can enter, kept in the OS keychain (Windows Credential Manager, macOS Keychain). It keeps only metadata (status, repo, branch, last activity, title) and never sends transcript content anywhere. The key only goes to `api.cursor.com`, and Remove in Settings deletes it from the keychain.
- **No server, no analytics.**
- **What the token can do:** whatever your `gh` login can do. If you want less, sign `gh` in with a [fine-grained token](https://github.com/settings/personal-access-tokens) limited to reading the repos you follow: Actions, Commit statuses, Contents, Issues and Pull requests, all read-only. GitHub does not let these tokens read check results on private repos, and the app does not handle that yet: it can show an error instead of your projects.

## Develop

For immediate testing, quit the installed agentdock Dev and run `npm run tauri:dev`. To test the packaged app locally, run `npm run tauri:build:dev`.

For everyday use, the installed Dev app checks the signed `dev-latest` release. At 04:17 UTC each day, GitHub checks `debug` for app changes since that release. A new build becomes available after Windows and macOS both succeed. To publish sooner, run **Dev Release** in GitHub Actions. Select **force** only to rebuild unchanged code.

Needs Node 22 or later and Rust, with the Visual Studio C++ build tools on Windows or the Xcode command line tools on a Mac.

| Command | What it does |
| --- | --- |
| `npm run dev` | The interface in a browser, on sample data |
| `npm run tauri:dev` | The real app, reloading as you edit. It runs as `agentdock Dev`, so the installed agentdock can stay open. Quit an installed `agentdock Dev` first |
| `npm run lint`, `npm test`, `npm run build` | The checks CI runs |
| `npm run tauri build -- --no-sign` | The installer, in `src-tauri/target/release/bundle/`, under `nsis/` or `dmg/`. Only the release workflow has the key that signs updates |
| `npm run tauri:build:dev` | The installer of `agentdock Dev`, copied to `agentdock-Dev-setup.exe` or `agentdock-Dev.dmg` in this folder |

See [AGENTS.md](AGENTS.md) for the automated queue, desktop work and release checks. The goal and priorities are in [BRIEF.md](BRIEF.md), the design in [docs/DESIGN.md](docs/DESIGN.md) and the code in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## License

[MIT](LICENSE). Made by [Clément Geyer](https://github.com/ClementGeyer), [@clem_cc0](https://x.com/clem_cc0) on X.
