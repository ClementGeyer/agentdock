import type { ReactNode } from "react";
import type { MarkKind, Tally } from "../domain/tally";
import { markLabel } from "./words";

/** Above this the stack stops growing and the number says the rest. */
const STACK = 5;

const SHAPES: Record<MarkKind, ReactNode> = {
  coding: <rect x="4" y="4" width="6" height="6" rx="2" fill="currentColor" />,
  broken: (
    <>
      <path d="M7 1.6 13 12.2H1Z" fill="currentColor" stroke="currentColor" />
      <path className="glyph-cut" d="M7 5.6v2.9M7 10.5v.1" />
    </>
  ),
  answer: (
    <>
      <circle cx="7" cy="7" r="6" fill="currentColor" />
      <path className="glyph-cut" d="M5.3 5.6a1.75 1.75 0 1 1 2.5 1.6c-.6.3-.8.6-.8 1.1M7 10.3v.1" />
    </>
  ),
  review: (
    <>
      <circle cx="7" cy="7" r="5.2" stroke="currentColor" />
      <path d="M7 4.2a2.8 2.8 0 0 1 0 5.6Z" fill="currentColor" />
    </>
  ),
  done: <path d="m2.5 7.4 3 3 6-6.6" stroke="currentColor" />,
  queued: <path d="M2.5 4h9M2.5 7h9M2.5 10h5" stroke="currentColor" />,
};

export function Glyph({ kind }: { kind: MarkKind }) {
  return (
    <svg className="glyph" viewBox="0 0 14 14" width="14" height="14" fill="none" aria-hidden="true">
      {SHAPES[kind]}
    </svg>
  );
}

/** The same marks on the closed bar, stacked, and at the top of the panel, in a row. */
export function Marks({ marks }: { marks: Tally[] }) {
  return marks.map(({ kind, count }) => (
    <span className="mark" key={kind} data-kind={kind} title={markLabel(kind, count)}>
      {kind === "coding" ? (
        <span className="stack" aria-hidden="true">
          {Array.from({ length: Math.min(count, STACK) }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: identical blocks without a state
            <i key={i} />
          ))}
        </span>
      ) : (
        <Glyph kind={kind} />
      )}
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{markLabel(kind, count)}</span>
    </span>
  ));
}
