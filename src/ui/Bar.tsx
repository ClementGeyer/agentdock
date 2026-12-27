import { Fragment, type Ref } from "react";
import { segments, type Tally } from "../domain/tally";
import { StateCount } from "./StateCount";
import { AsleepIcon } from "./StatusIcons";
import { asleepLabel } from "./words";

interface Props {
  ref?: Ref<HTMLDivElement>;
  marks: Tally[];
  /** How many projects have nothing to show. */
  asleep: number;
  offline: boolean;
  open: boolean;
}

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
  const parts = segments(marks).map((s) => <StateCount key={s.state} {...s} />);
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
