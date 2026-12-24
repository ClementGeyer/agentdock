import type { BarState, Segment } from "../domain/tally";
import { DoneIcon, NeedsInputIcon, WorkingIcon } from "./StatusIcons";
import { markLabel } from "./words";

const ICONS: Record<BarState, typeof DoneIcon> = {
  input: NeedsInputIcon,
  working: WorkingIcon,
  done: DoneIcon,
};

/** One state as an icon and a number. The bar and the top of the panel draw it the same way. */
export function StateCount({ state, count, marks, titled }: Segment & { titled?: boolean }) {
  const Icon = ICONS[state];
  const words = marks.map((m) => markLabel(m.kind, m.count)).join(", ");
  return (
    <span
      className="segment"
      data-waiting={marks.every((m) => m.kind === "queued") || undefined}
      title={titled ? words : undefined}
    >
      <Icon />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{words}</span>
    </span>
  );
}
