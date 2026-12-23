import type { ReactNode } from "react";
import type { MarkKind, Tally } from "../domain/tally";
import { markLabel } from "./words";

/** Above this the segments are too short to count, and the number says it. */
const SEGMENTS = 8;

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

/** One segment per running task, or fine dots while a review runs. */
function Ring({ kind, count }: { kind: "coding" | "review"; count: number }) {
  const segments = Math.min(count, SEGMENTS);
  const dash = kind === "review" ? { pathLength: 72, strokeDasharray: "1.6 2.4" } : {};
  const split =
    segments > 1
      ? { pathLength: segments * 10, strokeDasharray: `${10 - segments * 0.55} ${segments * 0.55}` }
      : {};
  return (
    <svg viewBox="0 0 22 22" width="22" height="22" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="10" {...(kind === "review" ? dash : split)} />
    </svg>
  );
}

function Token({ kind, count }: Tally) {
  if (kind === "coding" || kind === "review") {
    return (
      <span className="token" aria-hidden="true">
        <Ring kind={kind} count={count} />
        {count}
      </span>
    );
  }
  if (kind === "broken" || kind === "answer") {
    // Alone, the sign says more than a 1.
    return (
      <span className="token" aria-hidden="true">
        {count > 1 ? count : kind === "broken" ? "!" : "?"}
      </span>
    );
  }
  return (
    <span className="token-quiet" aria-hidden="true">
      <Glyph kind={kind} />
      {count}
    </span>
  );
}

/** The same marks on the closed bar, stacked, and at the top of the panel, in a row. */
export function Marks({ marks }: { marks: Tally[] }) {
  return marks.map(({ kind, count }) => (
    <span className="mark" key={kind} data-kind={kind} title={markLabel(kind, count)}>
      <Token kind={kind} count={count} />
      <span className="sr-only">{markLabel(kind, count)}</span>
    </span>
  ));
}
