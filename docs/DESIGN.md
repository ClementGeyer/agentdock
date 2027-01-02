# Design

<!-- Applies to every screen. Replace what is no longer true. -->

## Look & feel

A precise, calm instrument, not a dashboard. Quiet when nothing happens; the only movement on screen means real activity. A deep-black dock with a silver outline, dark graphite blocks inside, hairline borders, no gradients on text, no cards inside cards: the project is the only block. Monitoring only: no action buttons, no tabs, no "waiting on you" section, and no red waiting counter.

## Live agents before push

Agents seen before they push (local Claude and Codex sessions, Grok Build cloud agents) join the same unified list, in the same uniform 2-line row, inside their repo's block. How they look is not decided yet and waits for Max's design intent. Until then, nothing new is drawn: no new color, badge, animation or section. They borrow what other runs have, and `src/ui/liveLook.ts` is the only place to change:

| State | Mark | End of line 2 |
| --- | --- | --- |
| Working | Amber coding dot | `working · not pushed yet` |
| Idle, its last turn finished | The same dot, dimmed like a stuck run | `idle · not pushed yet` |
| Stale, in a turn but quiet for 10 minutes | The same dimmed dot | `no recent activity · not pushed yet` |

For desktop sessions the first row shows the session title and model with effort. The second row reads ?Asleep ? +148 ?34 ? debug ? No PR?, with the open PR title when known. The project pencil opens settings for the comparison target. The table above applies to cloud sessions. For cloud sessions the ref is the branch. A cloud agent whose branch is already on GitHub leaves out "not pushed yet". They count as coding on the bar, whose icon stays still when none of them works. A click opens the repo, or the page of a cloud agent.

## Colors & fonts

Geist for text, Geist Mono for numbers and references. Color is reserved for state:

| State | Color |
| --- | --- |
| Coding | amber |
| Review | blue |
| Queued | grey |
| Merged | green |

State is never shown by color alone: there is always a word or a shape. In front of a run, the 14 px shapes are in `Marks.tsx`:

| Mark | Meaning |
| --- | --- |
| Amber commit glyph (horizontal line through a filled dot) | Local-agent direct-commit session |
| Amber dot | Issue / Actions agent coding |
| Dotted blue ring | Pull request in review |
| Normal glyph, dimmed (`opacity: 0.42`, `.glyph-dim`) | Stuck run (merge conflict, no progress, stale draft, failed run, waiting for runner) — reason in plain muted text on line 2 |
| Green check | Finished |

Stuck runs never use a red diamond or red speech bubble.

Projects have their own colors, muted and far from the state colors: indigo, violet, pink, lime, teal, and grey by choice only. A new project gets a random one, and its page offers all six. They only appear on the name band, the border and the crayon. Asleep projects have no colored dot.

Projects with nothing active to show are called "asleep" on screen.

### The state icons

The closed bar and the top of the panel sum active work up without a red waiting counter: coding and in review (plus queued only when it is alone, done when finished recently, and asleep when there is nothing at all). Each has its own icon in `StatusIcons.tsx`, exact drawings with their colors:

| Icon | State | Counts | Color |
| --- | --- | --- | --- |
| Three slanted bars | Coding | Active coding runs and direct-commit sessions (including stuck ones) | amber `#FBBF24`, silver `#D0D7E3`, all at full opacity |
| Dotted ring, like the mark of the run | In review | Pull requests in review (including stuck PRs) | blue `#74A9F7`, the `--review` of the panel |
| Three lines, the last one short | Queued | The queue, only when it is alone | grey `#8A929C`, the `--queued` of the panel |
| Soft haloed dot | Done | Finished in the last 30 minutes | emerald `#9BE8BC`, halo `#4ADE80` |
| Plump filled crescent | Asleep | Projects with nothing active to show | silver `#D0D7E3` |

### Deep black and silver

| Token | Value | Use |
| --- | --- | --- |
| `--surface` | `#050507` | Fill of the dock, closed and open |
| `--block` | `#0B0B0F` | Project blocks |
| `--sunken` | `#030304` | Quiet hand-commit footer and finished tray |
| `--raised` | `#141419` | Fill under the pointer, and of fields and messages |
| `--pill` | `#18181F` | Fill of the tooltips |
| `--rim` | `#6E7785` | 1 px outline all around |
| `--rim-dim` | `#4C5361` | Outline of the asleep pill |
| `--rim-hover` | `#848D9C` | Outline of the closed pill under the pointer |
| `--divider` | `#6E7785` | Dividers between the counts of the bar, at 0.7 |
| `--line` | `#3A3F4A` | Hairlines and dividers |
| `--line-dim` | `#26282E` | Top edge of the quiet footer / tray |
| `--hairline` | `#6E7785` at 0.22 | Between the rows of the settings |
| `--control-line` | `#A6AEBC` | Outline of buttons, fields and tooltips |
| `--silver` | `#C8CDD6` | Outline of buttons and fields under the pointer |
| `--focus` | `#E6EBF2` | 2 px keyboard focus ring, everywhere |
| `--text` | `#F5F7FA` | Titles and counts |
| `--muted` | `#A1A7B3` | Second level: row 2 metadata and stuck reasons, the words of the asleep pill |
| `--faint` | `#8A909C` | Third level: times, refs, quiet hand-commit footer, hints |

Words keep at least 4.5:1 on all five fills, and the outline of controls 3:1. `styles.test.ts` checks it. The empty corners of the small screen in the settings are quieter on purpose: the chosen one is solid, and named in words next to it. No glow, no shadow.

The tray icon is the logo in black. `agentdock Dev` adds a small violet dot, `#8B5CF6`, in its bottom right corner: no state has that color. The menu bar of macOS gives the logo and its dot the one color of its icons.

## Layout & responsive

Collapsed: a Dynamic Island bar, at the bottom right by default: 12 px from the edge of the screen and 12 px above the taskbar or the Dock, where it never covers the tabs of a browser. It floats, so its outline runs all the way around.

- Active: a capsule 30 px high, as wide as its counts plus 12 px on each side. One segment per state that has a count (coding, review, etc. — never a red waiting segment): a 16 px icon and its number, with a hairline divider between segments. A dotted line at the end means offline.
- Asleep: a 24 px pill as wide as its words plus the same 12 px, with a 14 px crescent and "3 asleep", or "All asleep" when there is no project to count. Never while offline.

No names and no headline.

The bar stays where the settings put it: one of the four corners, always 12 px inside the work area of its screen. It opens toward the free space:

| Position | The panel |
| --- | --- |
| Bottom right, by default | Grows upward from the bottom edge of the bar, shares its right edge |
| Bottom left, by default in `agentdock Dev` | Grows upward, shares the left edge |
| Top right | Grows downward from the top edge of the bar, shares its right edge |
| Top left | Grows downward, shares the left edge |

What the bar shares with the panel stays still when an active capsule gets wider or narrower.

Open: a panel 396 px wide with its outline and 18 px round at all four corners, since no side touches the edge of the screen. It is as tall as its content, up to 760 px or the room there is, and follows it at every frame when content changes: never an empty space under the last row. There are no tabs, no action buttons, and no "waiting on you" section. From top to bottom:

- **Header (52 px)** with a divider under it. Busy: the state icons and counts (e.g. coding and review — no red waiting counter), with no summary text. Everything asleep: the crescent alone, with "All asleep" and the count as its label for screen readers and the pointer. Sample data, only in a browser, keeps its "Sample data" tag. Then the icons: Pin, Settings. A pressed pin is amber. `agentdock Dev` has a `DEV` badge left of the pin, on every page: a small outlined pill in `--muted`, without a color.
- **Single unified list (`.scroll`)**: active repos first, then asleep repos. When they do not all fit, the list scrolls under the header with a thin dark scrollbar. Rows never shrink to make room.
- **Active repo block (`.project`)**: colored `.project-band` showing the repo name (clicking the repo name still opens the repo on GitHub), the crayon right after the name on hover or keyboard focus, and flush right the relative time since the last real work (`4m ago`, `11m ago`) with a subtle, muted chevron on hover/focus (never styled like a button — no border, no fill, per the monitoring-only rule). Clicking the band area outside the repo name and crayon (or that subtle chevron) opens the expanded repo view. Below the band sit its runs:
  - **Uniform 2-line run rows (`.item`)**: every run — issue → Actions → PR, local-agent direct-commit session, local-agent PR, or cloud-agent PR — uses the exact same 2-line layout with a 14 px glyph on the left:
    - **Line 1 (`.row1`)**: single-line truncated title (`.item-title`) + monospace ref (`.item-right`) flush right (`main`, `PR #208`, `#199`).
    - **Line 2 (`.row2`)**: `Person · AI tool · what's happening` in `--muted`, e.g. `You · Claude Code · 12 commits · pushed 4m ago`, `Sarah · Copilot · merge conflict`, `Tom · Cursor · in review`, `Sarah · Devin · no progress for 2h`, `You · Claude Code · running unit tests`.
    - **Stuck runs**: a run is stuck on a failed run or check, waiting for runner, merge conflict, a `blocked` issue, **no progress for 2 hours**, or a **draft PR older than 3 days**. Keep its normal stage glyph dimmed (`.glyph-dim`, `opacity: 0.42`; dimmed grey dot `#8A909C` for a stuck coding run, dimmed blue ring for a stuck PR) with the reason in plain muted text on line 2.
    - **Same-file overlap**: goes inline at the end of line 2 (`You · Claude Code · 6 commits · also edited by Sarah`), never a heavy warning box. It takes the place of "pushed 11m ago", and is cut last. A stuck run only gives its reason. What is left out is in the tooltip.
    - Clicking a run opens its GitHub target (PR, issue, commit/branch, or failed run) in the browser. No progress track bar, no separate model line under a track, and no inline action buttons.
  - **Quiet human commits footer (`.quiet-footer`)**: when a person pushed hand commits without an AI trailer, one sunken single-line footer at the bottom of the repo block: `You pushed 2 commits to main` on the left and `18m ago` in monospace on the right.
  - **Bot noise hidden**: Dependabot, Renovate, and merge-queue (`gh-readonly-queue/*`) activity are hidden completely, with no "hidden" count or footer line.
- **Expanded repo view**: opens calmly by clicking the repo header band area (outside the repo name and crayon) or its subtle muted chevron — never a bordered button. Clicking the repo name itself always opens the repository on GitHub. Header has Back (`<`), the repo name (clicking it opens GitHub), `DEV` badge (in dev build), and Pin. Directly below the header sits a quiet metadata line (`.repo-meta-line`) with the active run count on the left (`5 active runs`) and the last push time in monospace on the right (`pushed 11m ago`), followed by one `.project` block containing all of that repo's uniform 2-line run rows.
- "3 asleep" and its arrow toggle a three-column grid of compact 31 px tall tinted bands with 4 px gaps, open by default. Show the 11 px project name above the 9 px last work time, or a dash for no runs. The 8 px crayon appears at the bottom right on hover or keyboard focus. Keep the crescent in the header only.

The name of a project is the name of its repo alone. When two followed repos of different owners share it, both show `owner/repo`, busy or asleep, and on their own page.

No repo followed: "No repositories followed yet. Pick the GitHub repos you want to watch." in `--muted`, and under it a "Pick repositories" button that opens Followed repos. It never talks about labels.

Text stays readable at 100% to 200% display scaling.

### Settings

Settings and Followed repos, which opens from Settings or from the empty panel, each size to their own compact natural content height, independent of the height of the work view. There is never an empty gap above the version row. When the content is taller than the room there is, the rows scroll inside, under the header. Returning to the work view restores its live content height. The page of a project has its own height.

The header has Back, "Settings" and Pin, at the same 52 px. Then one row per setting, with a hairline between them:

- Position: the name of the chosen corner under the title, in 12 px `--muted`. On the right, level with the switches, a flat miniature of the screen: 108 × 66 px, 7 px corners, `--block` fill, outline `#6E7785` at 0.45. No wallpaper, taskbar or icon. Each quarter of it selects its corner, with a 20 × 6 px pill in it: solid `--text` for the chosen one, a quiet outline (`#6E7785` at 0.35) for the others, brighter under the pointer. The arrow keys go to the corner on their side.
- Screen, only with more than one.
- Start with Windows ("Start at login" on a Mac), Notifications, Followed repos, Grok Build agents, Send feedback.
- Grok Build agents has "Add key", or "Replace" and "Remove" once there is a key. While a key is typed, a hidden field with Save and Cancel goes under the words. A problem takes the place of the hint.
- The version, the last row of Settings, directly under the settings rows, with no empty gap above it.

Followed repos lists every repo as `owner/repo`, the followed ones first. Workflow labels are optional: any repo can be followed regardless of whether it uses issue labels.

Feedback, which only opens from Settings, is one short form: the category (Bug, Feature, Feedback), the message with its count, Submit, and in 11 px `--faint` where it goes. A problem shows right above Submit, with a button that opens GitHub instead. Once sent, a thank you and a button to the new issue take the place of the form.

## Motion

- The dock opens like a flyout of Windows 11. The panel fades in over the bar and slides 6 px away from the edge of the screen the bar is on. It leaves the same way.
- 150 ms both ways, there at once and then settling, without a bounce: `--flyout` and `--flyout-ease`. It starts 60 ms after the pointer arrives, and 220 ms after it leaves.
- Only opacity and transform move. Nothing changes size during the animation, and the words arrive with the panel.
- The bar stays until the panel covers it, and is back as soon as the panel leaves: never a moment with nothing on screen.
- When the panel gets shorter and leaves the pointer outside, it waits a second for the pointer to come back.
- It stays open during a search in Followed repos, or while a feedback or a key is written, even with the pointer outside, until the field is left.
- On the state icons, only light changes, never the place: the coding bars breathe between full opacity and 0.8 (1.6 s), unless every run they count is stuck, or a live agent that does not work. Review, queued, done, asleep, and dimmed stuck icons are still.
- With reduced motion, everything happens at once and nothing loops.

## Components to reuse

- `Bar`: the closed dock
- `StatusIcons`: the state icons, at 16 px or any other `size`
- `StateCount`: a state icon and its number, on the bar and at the top of the panel
- `Glyph`: the 14 px mark in front of a run (commit glyph, coding dot, dotted review ring, green check, plus `.glyph-dim` for stuck runs)
- `ProjectSection`: a project block in the unified list. Its name band stays in sight while its runs scroll, followed by uniform 2-line run rows and an optional `.quiet-footer` for hand commits
- `ItemLine`: the uniform 2-line run row (title + ref on line 1, `Person · AI tool · what's happening` on line 2) and `DoneToday` (relative time on the right of each active repo band)
- `.asleep-row` centers the name and relative time in a tinted tile. The name opens GitHub and the crayon opens project settings.
- `ProjectView`: the expanded repo view (header with Back + repo name + Pin, `.repo-meta-line` with active run count and last push time, full list of runs) and per-project settings behind the crayon
- `PositionRow`: the miniature screen of the settings, where a click on a corner puts the bar there
- `GrokBuildRow`: the API key of Grok Build in the settings
- `FeedbackView`: the feedback form. Its categories are real buttons that look like a `Choice`
- `Crayon`, `Toggle`, `Choice` in `src/ui/controls.tsx`. A choice too long for one row wraps onto two, still at 12 px. The crayon sits right after the name of the project, and only shows while the pointer is on its band or row, or when the keyboard is on it
- `Tooltip`: the words of a header icon, in a pill inside the panel that opens to the left of the icon. Never a native `title` there: the edge of the window cuts it
- `VersionRow`: the last row of the settings. The version, then words or a button, never both. Its height does not change
- `.setting`, `.choice`, `.button`, `.problem` in `src/styles.css`
