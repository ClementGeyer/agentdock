import type { Item, LiveState } from "../domain/model";
import type { GlyphKind } from "./Marks";

interface Look {
  mark: GlyphKind;
  dim: boolean;
  words: string;
}

/** How a live agent looks in each state. PROVISIONAL: it only borrows what other lines have, until the design of these
    states is decided in `docs/DESIGN.md`. This table is the only place to change then. */
export const LIVE_LOOK: Record<LiveState, Look> = {
  working: { mark: "coding", dim: false, words: "working" },
  idle: { mark: "coding", dim: true, words: "idle" },
  stale: { mark: "coding", dim: true, words: "no recent activity" },
};

const NOT_PUSHED = "not pushed yet";

/** "working · not pushed yet" */
export const liveWords = ({ state, pushed }: NonNullable<Item["live"]>) =>
  [LIVE_LOOK[state].words, !pushed && NOT_PUSHED].filter(Boolean).join(" · ");
