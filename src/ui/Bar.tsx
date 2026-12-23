import type { Ref } from "react";
import type { Tally } from "../domain/tally";
import { Marks } from "./Marks";

interface Props {
  ref: Ref<HTMLDivElement>;
  marks: Tally[];
  offline: boolean;
}

/** The closed dock: how much is running, what just finished and what needs a look. */
export function Bar({ ref, marks, offline }: Props) {
  return (
    <div className="bar" ref={ref} aria-hidden="true">
      <Marks marks={marks} />
      {marks.length === 0 && !offline && <span className="bar-quiet" />}
      {offline && <span className="bar-offline" />}
    </div>
  );
}
