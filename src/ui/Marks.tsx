import type { ReactNode } from "react";
import type { MarkKind } from "../domain/tally";

/** The mark of a count, or "commits" for what an AI pushes straight to a branch, which counts as coding. */
export type GlyphKind = MarkKind | "commits";

const SHAPES: Record<GlyphKind, ReactNode> = {
  coding: <circle cx="7" cy="7" r="3" fill="currentColor" />,
  commits: (
    <>
      <circle cx="7" cy="7" r="3" fill="currentColor" />
      <path d="M1 7h12" stroke="currentColor" />
    </>
  ),
  review: <circle cx="7" cy="7" r="4.5" stroke="currentColor" pathLength="24" strokeDasharray="1.6 1.4" />,
  done: <path d="m3 7.4 2.7 2.7L11 4.4" stroke="currentColor" />,
  queued: <path d="M2.5 3.5h9M2.5 7h9M2.5 10.5h5" stroke="currentColor" />,
};

/** The small mark in front of a task. A stuck one keeps the shape of its stage, dimmed. */
export function Glyph({ kind, dim = false }: { kind: GlyphKind; dim?: boolean }) {
  return (
    <svg
      className={dim ? "glyph glyph-dim" : "glyph"}
      viewBox="0 0 14 14"
      width="14"
      height="14"
      fill="none"
      aria-hidden="true"
    >
      {SHAPES[kind]}
    </svg>
  );
}
