# Design

<!-- Applies to every screen. Replace what is no longer true. -->

## Look & feel

A precise instrument, not a dashboard. Quiet when nothing happens; the only movement on screen means real activity. Dark graphite surfaces, hairline borders, no gradients on text, no cards inside cards: the project is the only block.

## Colors & fonts

Geist for text, Geist Mono for numbers and references. Color is reserved for state:

| State | Color |
| --- | --- |
| Queued | grey |
| Coding | amber |
| Review | blue |
| Needs you | red |
| Merged | green |

State is never shown by color alone: there is always a word or a shape. The shapes are in `Marks.tsx`:

| Mark | Meaning |
| --- | --- |
| Filled red square, "!" | Something failed |
| Filled red speech bubble, "?" | Waits for an answer |
| Amber ring, one segment per task up to eight | Coding |
| Dotted blue ring | In review |
| Green check | Finished in the last 30 minutes |
| Three lines | Queue, only when nothing else happens |

They are one family: 22 px, one line weight, a white number in the middle. Only what needs Clément is filled. Finished work and the queue have no outline, so they step back.

Projects have their own colors, muted and far from the state colors: indigo, violet, pink, lime, teal, and grey by choice only. A new project gets a random one, and its page offers all six. They only appear on the name band, the border and the dot of an idle project.

## Layout & responsive

Collapsed: a 40 px bar that counts, without names. No headline either: the panel starts with the same marks as the bar, in a row. Open: a 400 px panel. Text stays readable at 100% to 200% Windows scaling.

## Motion

- The dock is one surface. The bar grows into the panel and shrinks back: never two shapes crossing.
- Only the size of the surface moves. What is inside keeps its size and its place in the corner.
- Words leave before the edge reaches them and arrive once there is room.
- Fast start, long soft landing, no bounce: `--glide`, 340 ms to open, 260 ms to close.
- With reduced motion, everything happens at once.

## Components to reuse

- `Marks`: the counts by state, on the bar and at the top of the panel
- `ProjectSection`: a project block. Its name stays in sight while its tasks scroll
- `ActiveLine`: work under way, in two rows, with the four-step track (queued, coding, review, merged) on its bottom edge. One row when more than three tasks are active. Tasks that need Clément always keep their reason
- `DoneLine`: finished work, in a sunken tray. Three per project at most, for 30 minutes. The rest of the day opens from a number and an arrow
- `.counter`: the queue, or older work, as a number that opens on click
- `.idle`: every project with nothing to show, on one line
- `ProjectView`: the page of a project, behind the crayon on its band. What concerns one project goes there, never in the settings
- `Toggle`, `Choice` in `src/ui/controls.tsx`
- `.setting`, `.choice`, `.button`, `.problem` in `src/styles.css`
