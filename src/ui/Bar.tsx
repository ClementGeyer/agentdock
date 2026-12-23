import type { Ref } from "react";
import type { Project } from "../domain/model";
import { leadStage } from "../domain/stage";
import { monogram } from "./words";

const VISIBLE = 6;

interface Props {
  ref: Ref<HTMLDivElement>;
  projects: Project[] | null;
  offline: boolean;
}

/** The closed dock: one mark per project that has something going on. */
export function Bar({ ref, projects, offline }: Props) {
  const active = (projects ?? []).filter((p) => {
    const lead = leadStage(p);
    return lead !== null && lead !== "merged";
  });
  return (
    <div className="bar" ref={ref} aria-hidden="true">
      {active.slice(0, VISIBLE).map((p) => (
        <span className="bar-project" key={p.repo} data-stage={leadStage(p)}>
          {monogram(p.name)}
        </span>
      ))}
      {active.length > VISIBLE && <span className="bar-more">+{active.length - VISIBLE}</span>}
      {active.length === 0 && !offline && <span className="bar-quiet" />}
      {offline && <span className="bar-offline" />}
    </div>
  );
}
