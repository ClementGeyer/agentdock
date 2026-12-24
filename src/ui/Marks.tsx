import type { ReactNode } from "react";
import type { MarkKind } from "../domain/tally";

const BUBBLE = "M7 1a6 6 0 1 1-3.1 11.1L1.4 12.8l.6-2.6A6 6 0 0 1 7 1Z";

const SHAPES: Record<MarkKind, ReactNode> = {
  broken: (
    <>
      <rect x="1" y="1" width="12" height="12" rx="4" fill="currentColor" />
      <path className="glyph-cut" d="M7 4v3.4M7 9.9v.1" />
    </>
  ),
  answer: (
    <>
      <path d={BUBBLE} fill="currentColor" />
      <path className="glyph-cut" d="M5.4 5.7a1.65 1.65 0 1 1 2.4 1.5c-.6.3-.8.6-.8 1M7 10v.1" />
    </>
  ),
  coding: <circle cx="7" cy="7" r="3" fill="currentColor" />,
  review: <circle cx="7" cy="7" r="4.5" stroke="currentColor" pathLength="24" strokeDasharray="1.6 1.4" />,
  done: <path d="m3 7.4 2.7 2.7L11 4.4" stroke="currentColor" />,
  queued: <path d="M2.5 3.5h9M2.5 7h9M2.5 10.5h5" stroke="currentColor" />,
};

/** The small mark in front of a task. */
export function Glyph({ kind }: { kind: MarkKind }) {
  return (
    <svg className="glyph" viewBox="0 0 14 14" width="14" height="14" fill="none" aria-hidden="true">
      {SHAPES[kind]}
    </svg>
  );
}
