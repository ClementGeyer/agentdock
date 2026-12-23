import { useState } from "react";
import { fold } from "../domain/fold";
import type { ProjectColor } from "../domain/identity";
import type { Item, Project } from "../domain/model";
import { openLink } from "../platform";
import { ActiveLine, DoneLine, QueuedLine } from "./ItemLine";
import { ChevronIcon, CrayonIcon } from "./icons";
import { queueCounter } from "./words";

interface Props {
  project: Project;
  color: ProjectColor | undefined;
  crowded: boolean;
  now: number;
  onEdit: () => void;
}

/** A project and its tasks, in one block with its own color. */
export function ProjectSection({ project, color, crowded, now, onEdit }: Props) {
  const [queueOpen, setQueueOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const { active, queued, done, moreDone } = fold(project, now);
  const line = (item: Item) => <DoneLine key={item.key} item={item} now={now} />;

  return (
    <section className="project" aria-label={project.name} data-color={color}>
      <div className="project-band">
        <button type="button" className="project-name" onClick={() => openLink(project.url)}>
          {project.name}
        </button>
        <button
          type="button"
          className="crayon"
          aria-label={`Customize ${project.name}`}
          title="Customize"
          onClick={onEdit}
        >
          <CrayonIcon />
        </button>
      </div>
      {active.map((item) => (
        <ActiveLine key={item.key} item={item} now={now} compact={crowded && item.stage !== "attention"} />
      ))}
      {queued.length > 0 && (
        <button
          type="button"
          className="counter"
          aria-expanded={queueOpen}
          onClick={() => setQueueOpen(!queueOpen)}
        >
          {queueCounter(queued.length, active.length > 0)}
        </button>
      )}
      {queueOpen && queued.map((item) => <QueuedLine key={item.key} item={item} />)}
      {done.length + moreDone.length > 0 && (
        <div className="finished">
          {done.map(line)}
          {doneOpen && moreDone.map(line)}
          {moreDone.length > 0 && (
            <button
              type="button"
              className="more-done"
              aria-expanded={doneOpen}
              aria-label={`${moreDone.length} more finished today`}
              title={`${moreDone.length} more finished today`}
              onClick={() => setDoneOpen(!doneOpen)}
            >
              {!doneOpen && `+${moreDone.length}`}
              <ChevronIcon />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
