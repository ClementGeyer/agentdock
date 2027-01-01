import type { MarkKind, Tally } from "../domain/tally";
import { DoneIcon, QueuedIcon, ReviewIcon, WorkingIcon } from "./StatusIcons";
import { markLabel } from "./words";

const ICONS: Record<MarkKind, typeof DoneIcon> = {
  coding: WorkingIcon,
  review: ReviewIcon,
  queued: QueuedIcon,
  done: DoneIcon,
};

/** One state as an icon and a number. The bar and the top of the panel draw it the same way. */
export function StateCount({ kind, count, still, titled }: Tally & { titled?: boolean }) {
  const Icon = ICONS[kind];
  const words = markLabel(kind, count);
  return (
    <span className="segment" data-still={still || undefined} title={titled ? words : undefined}>
      <Icon />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{words}</span>
    </span>
  );
}
