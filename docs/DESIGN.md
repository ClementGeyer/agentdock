# Design

<!-- Applies to every screen. Replace what is no longer true. -->

## Look & feel

A precise instrument, not a dashboard. Quiet when nothing happens; the only movement on screen means real activity. Dark graphite surfaces, hairline borders, no gradients on text, no cards inside cards.

## Colors & fonts

Geist for text, Geist Mono for numbers and references. Color is reserved for state:

| State | Color |
| --- | --- |
| Queued | grey |
| Coding | amber |
| Review | blue |
| Needs you | red |
| Merged | green |

State is never shown by color alone: there is always a word or a shape.

## Layout & responsive

Collapsed: a 40 px bar. Open: a 400 px panel. Text stays readable at 100% to 200% Windows scaling.

## Motion

- The dock is one surface. The bar grows into the panel and shrinks back: never two shapes crossing.
- Only the size of the surface moves. What is inside keeps its size and its place in the corner.
- Words leave before the edge reaches them and arrive once there is room.
- Fast start, long soft landing, no bounce: `--glide`, 340 ms to open, 260 ms to close.
- With reduced motion, everything happens at once.

## Components to reuse

- `ItemLine`: one issue. Title and time, state and progress, AI and numbers, then the four-step track (queued, coding, review, merged) that fills with real progress
- `.item-done`: finished work, smaller, for 30 minutes. Then it folds into "done today"
- `ProjectSection`: a project and its lines
- `Bar`: the closed dock
- `.setting`, `.choice`, `.button`, `.problem` in `src/styles.css`
