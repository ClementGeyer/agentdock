import { Fragment, type Ref } from "react";
import { type BarState, segments, type Tally } from "../domain/tally";
import { AsleepIcon, DoneIcon, NeedsInputIcon, WorkingIcon } from "./StatusIcons";
import { asleepLabel, markLabel } from "./words";

interface Props {
  ref?: Ref<HTMLDivElement>;
  marks: Tally[];
  /** How many projects have nothing to show. */
  asleep: number;
  offline: boolean;
  open: boolean;
}

const ICONS: Record<BarState, typeof DoneIcon> = {
  input: NeedsInputIcon,
  working: WorkingIcon,
  done: DoneIcon,
};

/** The closed dock: what needs a look, how much is running and what just finished. */
export function Bar({ ref, marks, asleep, offline, open }: Props) {
  // Open, the panel says the same with more words.
  const shared = { className: "bar", ref, "aria-hidden": open };
  if (marks.length === 0 && !offline) {
    return (
      <div {...shared} data-state="asleep">
        <AsleepIcon size={14} />
        {asleepLabel(asleep)}
      </div>
    );
  }
  const parts = segments(marks).map(({ state, count, marks: own }) => {
    const Icon = ICONS[state];
    return (
      <span className="segment" key={state} data-waiting={own.every((m) => m.kind === "queued") || undefined}>
        <Icon />
        <span aria-hidden="true">{count}</span>
        <span className="sr-only">{own.map((m) => markLabel(m.kind, m.count)).join(", ")}</span>
      </span>
    );
  });
  if (offline) {
    parts.push(
      <span className="bar-offline" key="offline">
        <span className="sr-only">Not up to date</span>
      </span>,
    );
  }
  return (
    <div {...shared} data-state="active">
      {parts.map((part, i) => (
        <Fragment key={part.key}>
          {i > 0 && <i className="bar-divider" />}
          {part}
        </Fragment>
      ))}
    </div>
  );
}
