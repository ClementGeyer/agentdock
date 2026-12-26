import { type ReactNode, useState } from "react";
import { fold } from "../domain/fold";
import type { ProjectColor } from "../domain/identity";
import type { Item, Project } from "../domain/model";
import { openLink } from "../platform";
import { Crayon } from "./controls";
import { ActiveLine, DoneLine, QueuedLine } from "./ItemLine";
import { ChevronIcon } from "./icons";
import { queueCounter } from "./words";

interface Props {
  project: Project;
  color: ProjectColor | undefined;
  now: number;
  onEdit: () => void;
}

/** The tasks behind a counter. They are always there, so that the drawer can slide both ways, but the keyboard and
    screen readers only reach them when it is open. */
function Drawer({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="drawer" data-open={open || undefined} inert={!open || undefined}>
      <div className="drawer-inner">{children}</div>
    </div>
  );
}

/** A project and its tasks, in one block with its own color. */
export function ProjectSection({ project, color, now, onEdit }: Props) {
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
        <Crayon project={project.name} onClick={onEdit} />
      </div>
      {active.map((item) => (
        <ActiveLine key={item.key} item={item} now={now} />
      ))}
      {queued.length > 0 && (
        <>
          <button
            type="button"
            className="counter"
            aria-expanded={queueOpen}
            onClick={() => setQueueOpen(!queueOpen)}
          >
            {queueCounter(queued.length, active.length > 0)}
          </button>
          <Drawer open={queueOpen}>
            {queued.map((item) => (
              <QueuedLine key={item.key} item={item} />
            ))}
          </Drawer>
        </>
      )}
      {done.length + moreDone.length > 0 && (
        <div className="finished">
          {done.map(line)}
          {moreDone.length > 0 && (
            <>
              <Drawer open={doneOpen}>{moreDone.map(line)}</Drawer>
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
            </>
          )}
        </div>
      )}
    </section>
  );
}
