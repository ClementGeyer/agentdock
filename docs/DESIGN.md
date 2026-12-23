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

## Components to reuse

- `ItemLine`: one issue, with the four-step track (queued, coding, review, merged) that fills with real progress
- `ProjectSection`: a project and its lines
- `Bar`: the closed dock
- `.setting`, `.choice`, `.button`, `.problem` in `src/styles.css`
