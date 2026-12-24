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

State is never shown by color alone: there is always a word or a shape. In the panel, the shapes are in `Marks.tsx`:

| Mark | Meaning |
| --- | --- |
| Filled red square, "!" | Something failed |
| Filled red speech bubble, "?" | Waits for an answer |
| Amber ring, one segment per task up to eight | Coding |
| Dotted blue ring | In review |
| Green check | Finished in the last 30 minutes |
| Three lines | Queue, only when nothing else happens |

They are one family: 22 px, one line weight, a white number in the middle. Only what needs Clément is filled. Finished work and the queue have no outline, so they step back.

Projects have their own colors, muted and far from the state colors: indigo, violet, pink, lime, teal, and grey by choice only. A new project gets a random one, and its page offers all six. They only appear on the name band, the border and the dot of an asleep project.

Projects with nothing to show are called "asleep" in the UI, never "idle".

### The closed bar

Three states at most, then asleep. Each has its own icon in `StatusIcons.tsx`, exact drawings with their colors:

| Icon | State | Counts | Color |
| --- | --- | --- | --- |
| Double-ring beacon | Needs input | Failed, or waits for an answer | coral `#F87171` |
| Three slanted bars | Working | Coding and in review, or the queue when it is alone | amber `#FBBF24`, silver `#A1A7B3` |
| Soft haloed dot | Done | Finished in the last 30 minutes | emerald `#9BE8BC`, halo `#4ADE80` |
| Slim haloed crescent | Asleep | Projects with nothing to show | silver `#C8CDD6` |

| Token | Value | Use |
| --- | --- | --- |
| `--surface` | `#050507` | Fill of the dock, closed and open |
| `--rim` | `#7C828E` | 1 px outline all around, and the dividers at 0.6 |
| `--rim-dim` | `#4A4F59` | Outline of the asleep pill |
| `--silver` | `#C8CDD6` | Outline under the pointer |
| `--focus` | `#E2E6EC` | 2 px keyboard focus ring, everywhere |

Counts are `#F5F7FA`, the words of the asleep pill `#A1A7B3`. No glow, no shadow.

## Layout & responsive

Collapsed: a Dynamic Island bar at the top center of the screen, 12 px below the top edge. It floats, so its outline runs all the way around.

- Active: a capsule of about 244 × 30 px, wider only when the counts need it. One segment per state that has a count, in the order of the table: a 16 px icon and its number, with a hairline divider between segments. A dotted line at the end means offline.
- Asleep: a 24 px pill as wide as its words, with a 14 px crescent and "3 asleep", or "All asleep" when there is no project to count. Never while offline.

No names and no headline. Open: a 400 px panel under the same center, which starts with its marks in a row. Text stays readable at 100% to 200% Windows scaling.

## Motion

- The dock is one surface. The bar grows downward from the top center into the panel and shrinks back: never two shapes crossing.
- Only the size of the surface moves. What is inside keeps its size and its place under the top center.
- Words leave before the edge reaches them and arrive once there is room.
- Fast start, long soft landing, no bounce: `--glide`, 340 ms to open, 260 ms to close.
- On the closed bar, only light changes, never the place: the working bars breathe (1.6 s) while something really runs, the outer ring of the beacon pulses (2.4 s). Done, asleep and a queue alone are still.
- With reduced motion, everything happens at once and nothing loops.

## Components to reuse

- `Bar`: the closed dock
- `StatusIcons`: the four icons of the closed bar, at 16 px or any other `size`
- `Marks`: the counts by state, at the top of the panel
- `ProjectSection`: a project block. Its name stays in sight while its tasks scroll
- `ActiveLine`: work under way, in two rows, with the four-step track (queued, coding, review, merged) on its bottom edge. One row when more than three tasks are active. Tasks that need Clément always keep their reason
- `DoneLine`: finished work, in a sunken tray. Three per project at most, for 30 minutes. The rest of the day opens from a number and an arrow
- `.counter`: the queue, or older work, as a number that opens on click
- `.idle`: every project with nothing to show, on one line
- `ProjectView`: the page of a project, behind the crayon on its band. What concerns one project goes there, never in the settings
- `Toggle`, `Choice` in `src/ui/controls.tsx`
- `.setting`, `.choice`, `.button`, `.problem` in `src/styles.css`
