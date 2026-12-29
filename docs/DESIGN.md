# Design

<!-- Applies to every screen. Replace what is no longer true. -->

## Look & feel

A precise instrument, not a dashboard. Quiet when nothing happens; the only movement on screen means real activity. A deep-black dock with a silver outline, dark graphite blocks inside, hairline borders, no gradients on text, no cards inside cards: the project is the only block.

## Colors & fonts

Geist for text, Geist Mono for numbers and references. Color is reserved for state:

| State | Color |
| --- | --- |
| Queued | grey |
| Coding | amber |
| Review | blue |
| Needs you | red |
| Merged | green |

State is never shown by color alone: there is always a word or a shape. In front of a task, the shapes are in `Marks.tsx`:

| Mark | Meaning |
| --- | --- |
| Compact red diamond, "!", like the Needs input icon | Something failed, or waits for a runner |
| Filled red speech bubble, "?" | Waits for an answer |
| Amber dot | Coding |
| Dotted blue ring | In review |
| Green check | Finished |

Projects have their own colors, muted and far from the state colors: indigo, violet, pink, lime, teal, and grey by choice only. A new project gets a random one, and its page offers all six. They only appear on the name band, the border and the crayon. Asleep projects have no colored dot.

Projects with nothing to show are called "asleep" on screen.

### The state icons

The closed bar and the top of the panel sum everything up in four states at most: needs input, coding, in review and done. The queue only shows when it is alone, and asleep when there is nothing at all. Each has its own icon in `StatusIcons.tsx`, exact drawings with their colors:

| Icon | State | Counts | Color |
| --- | --- | --- | --- |
| Compact coral diamond with exclamation (`◆!`) | Needs input | Failed, waits for a runner, or waits for an answer | coral `#F87171` |
| Three slanted bars | Coding | Being coded | amber `#FBBF24`, silver `#D0D7E3`, all at full opacity |
| Dotted ring, like the mark of the task | In review | Pull request in review | blue `#74A9F7`, the `--review` of the panel |
| Three lines, the last one short, like the mark of the task | Queued | The queue, when it is alone | grey `#8A929C`, the `--queued` of the panel |
| Soft haloed dot | Done | Finished in the last 30 minutes | emerald `#9BE8BC`, halo `#4ADE80` |
| Plump filled crescent | Asleep | Projects with nothing to show | silver `#D0D7E3` |

### Deep black and silver

| Token | Value | Use |
| --- | --- | --- |
| `--surface` | `#050507` | Fill of the dock, closed and open |
| `--block` | `#0B0B0F` | Project blocks |
| `--sunken` | `#030304` | Tray of finished work |
| `--raised` | `#141419` | Fill under the pointer, and of fields and messages |
| `--pill` | `#18181F` | Fill of the tooltips |
| `--rim` | `#6E7785` | 1 px outline all around |
| `--rim-dim` | `#4C5361` | Outline of the asleep pill |
| `--rim-hover` | `#848D9C` | Outline of the closed pill under the pointer |
| `--divider` | `#6E7785` | Dividers between the counts of the bar, at 0.7 |
| `--line` | `#3A3F4A` | Hairlines and dividers |
| `--line-dim` | `#26282E` | Top edge of the tray |
| `--hairline` | `#6E7785` at 0.22 | Between the rows of the settings |
| `--control-line` | `#A6AEBC` | Outline of buttons, fields and tooltips |
| `--silver` | `#C8CDD6` | Outline of buttons and fields under the pointer |
| `--focus` | `#E6EBF2` | 2 px keyboard focus ring, everywhere |
| `--text` | `#F5F7FA` | Titles and counts |
| `--muted` | `#A1A7B3` | Second level: reasons, the words of the asleep pill, where `--faint` would be too dim |
| `--faint` | `#8A909C` | Third level: times, references, hints |

Words keep at least 4.5:1 on all five fills, and the outline of controls 3:1. `styles.test.ts` checks it. The empty corners of the small screen in the settings are quieter on purpose: the chosen one is solid, and named in words next to it. No glow, no shadow.

The tray icon is the logo in black. `agentdock Dev` adds a small violet dot, `#8B5CF6`, in its bottom right corner: no state has that color. The menu bar of macOS gives the logo and its dot the one color of its icons.

## Layout & responsive

Collapsed: a Dynamic Island bar, at the bottom right by default: 12 px from the edge of the screen and 12 px above the taskbar or the Dock, where it never covers the tabs of a browser. It floats, so its outline runs all the way around.

- Active: a capsule 30 px high, as wide as its counts plus 12 px on each side. One segment per state that has a count, in the order of the table: a 16 px icon and its number, with a hairline divider between segments. A dotted line at the end means offline.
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

Open: a panel 396 px wide with its outline and 18 px round at all four corners, since no side touches the edge of the screen. It is as tall as its content, up to 760 px or the room there is, and follows it at every frame when a drawer opens or closes: never an empty space under the last row. From top to bottom:

- A 52 px header with a divider under it. Busy: the icons and counts of the bar, with no summary text. Everything asleep: the crescent alone, with "All asleep" and the count as its label for screen readers and the pointer. Sample data, only in a browser, keeps its "Sample data" tag. Then the icons: Pin, Settings. A pressed pin is amber. `agentdock Dev` has a `DEV` badge left of the pin, on every page: a small outlined pill in `--muted`, without a color.
- One block per busy project. The colored header of each busy project shows the crayon right after the name, on hover or keyboard focus, and, flush with its right edge, the relative time since the last real work in small, subtle text, and no separate timestamp line sits at the bottom of the block. When they do not all fit, the list scrolls under the header, with a thin dark scrollbar. Tasks never shrink to make room.
- "3 asleep", then one compact card per asleep project, styled like the active project header: tinted project-colored header bar background, project-colored name, and a subtle rounded card border. Each card shows the crescent, the name, and the crayon right after it on hover or keyboard focus, with no "Asleep" text on the right and no colored dot. A card header never wraps, a long name is cut. Flush with the right edge of its colored header, the card shows the relative time since the last real work in small, subtle text, such as "12m ago", "3h ago" or "2d ago", or "No agent runs yet" when none is in the fetched window. An asleep card is that single header row: nothing sits under it.

The name of a project is the name of its repo alone. When two followed repos of different owners share it, both show `owner/repo`, busy or asleep, and on their own page.

On every active task line, however many run, the AI, its model and, when configured, its effort (`Claude Opus 5.6 · xhigh`) sit on their own line under the progress track, in 11 px `--faint`, so the status and the current step keep the width of their row, next to the step count and the reference. Without an AI, that line is not there.

No repo followed: "No repositories followed yet. Pick the GitHub repos you want to watch." in `--muted`, and under it a "Pick repositories" button that opens Followed repos. It never talks about labels.

Text stays readable at 100% to 200% display scaling.

### Settings

Settings and Followed repos, which opens from Settings or from the empty panel, each size to their own compact natural content height, independent of the height of the work view (even when a drawer there is expanded). There is never an empty gap above the version row. When the content is taller than the room there is, the rows scroll inside, under the header. Returning to the work view restores its live content height. The page of a project has its own height.

The header has Back, "Settings" and Pin, at the same 52 px. Then one row per setting, with a hairline between them:

- Position: the name of the chosen corner under the title, in 12 px `--muted`. On the right, level with the switches, a flat miniature of the screen: 108 × 66 px, 7 px corners, `--block` fill, outline `#6E7785` at 0.45. No wallpaper, taskbar or icon. Each quarter of it selects its corner, with a 20 × 6 px pill in it: solid `--text` for the chosen one, a quiet outline (`#6E7785` at 0.35) for the others, brighter under the pointer. The arrow keys go to the corner on their side.
- Screen, only with more than one.
- Start with Windows ("Start at login" on a Mac), Notifications, Followed repos, Send feedback.
- The version, the last row of Settings, directly under the settings rows, with no empty gap above it.

Followed repos says first that the three labels are optional, then lists every repo as `owner/repo`, the followed ones first.

Feedback, which only opens from Settings, is one short form: the category (Bug, Feature, Feedback), the message with its count, Submit, and in 11 px `--faint` where it goes. A problem shows right above Submit, with a button that opens GitHub instead. Once sent, a thank you and a button to the new issue take the place of the form.

## Motion

- The dock opens like a flyout of Windows 11. The panel fades in over the bar and slides 6 px away from the edge of the screen the bar is on. It leaves the same way.
- 150 ms both ways, there at once and then settling, without a bounce: `--flyout` and `--flyout-ease`. It starts 60 ms after the pointer arrives, and 220 ms after it leaves.
- Only opacity and transform move. Nothing changes size during the animation, and the words arrive with the panel.
- The bar stays until the panel covers it, and is back as soon as the panel leaves: never a moment with nothing on screen.
- The queue opens like a drawer, from a "1 task in queue" / "N tasks in queue" toggle with an arrow: the height in 200 ms and the opacity in 160 ms, both ways, with the curve of the flyout for the height. The arrow turns in 180 ms.
- When the panel gets shorter and leaves the pointer outside, it waits a second for the pointer to come back.
- It stays open during a search in Followed repos, or while a feedback is written, even with the pointer outside, until the field is left.
- On the state icons, only light changes, never the place: the coding bars breathe between full opacity and 0.8 (1.6 s), the diamond pulses (2.4 s). Review, queued, done and asleep are still.
- With reduced motion, everything happens at once and nothing loops.

## Components to reuse

- `Bar`: the closed dock
- `StatusIcons`: the state icons, at 16 px or any other `size`
- `StateCount`: a state icon and its number, on the bar and at the top of the panel
- `Glyph`: the small mark in front of a task
- `ProjectSection`: a project block. Its name stays in sight while its tasks scroll
- `ActiveLine`: work under way, always in full. It has the title row, the status row with the step count and the reference on the right, the four-step track (queued, coding, review, merged), and the model line under the track. Without a model line, the track is on the bottom edge. On tasks that need Clément, the reason has the whole width of its row, up to three lines, and the reference is on the title row. A click opens the pull request, or the issue before there is one. On "Waiting for runner", it opens the run that is still queued, and on "Run failed", "Run timed out" and "Run cancelled", the run with its logs
- `DoneLine`: finished work, in a sunken tray. Three per project at most, for 30 minutes. Older finished tasks are no longer summarized as "N tasks done today". The relative time since the last real work ("12m ago", "3h ago", "2d ago"), or "No agent runs yet" when none is in the fetched window, is no longer a line here: it sits on the right of the colored header of the project, on busy and asleep projects alike
- `DoneToday`: that relative-time text, in `ItemLine.tsx`, on the right of the colored header of busy and asleep projects alike. Background maintenance does not count as real work: scheduled runs, `Next issue`, auto-merge, branch cleanup and skipped runs
- `.counter`: the queue, as a "N tasks in queue" toggle with an arrow that opens a drawer listing each queued issue (title and `#number`, opening the issue on GitHub)
- `Drawer`: the tasks behind a number, in `ProjectSection.tsx`. It slides, and its closed tasks are out of reach of the keyboard
- `.asleep-row`: a project with nothing to show, as a compact single-row tinted project-colored card (no colored dot), with the relative time since the last real work, or "No agent runs yet", on the right of its colored header
- `ProjectView`: the page of a project, behind the crayon on its band or row. What concerns one project goes there, never in the settings
- `PositionRow`: the miniature screen of the settings, where a click on a corner puts the bar there
- `FeedbackView`: the feedback form. Its categories are real buttons that look like a `Choice`
- `Crayon`, `Toggle`, `Choice` in `src/ui/controls.tsx`. A choice too long for one row wraps onto two, still at 12 px. The crayon sits right after the name of the project, and only shows while the pointer is on its band or row, or when the keyboard is on it
- `Tooltip`: the words of a header icon, in a pill inside the panel that opens to the left of the icon. Never a native `title` there: the edge of the window cuts it
- `VersionRow`: the last row of the settings. The version, then words or a button, never both. Its height does not change
- `.setting`, `.choice`, `.button`, `.problem` in `src/styles.css`
