import { type ReactNode, useState } from "react";
import { fold } from "../domain/fold";
import type { ProjectColor } from "../domain/identity";
import type { Project } from "../domain/model";
import { openLink } from "../platform";
import { Crayon } from "./controls";
import { ActiveLine, DoneLine, DoneToday, QueuedLine } from "./ItemLine";
import { ChevronIcon } from "./icons";
import { markLabel } from "./words";

interface Props {
  project: Project;
  /** Its name on screen, with the owner when another project has the same name. */
  label: string;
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
export function ProjectSection({ project, label, color, now, onEdit }: Props) {
  const [queueOpen, setQueueOpen] = useState(false);
  const { active, queued, done } = fold(project, now);

  return (
    <section className="project" aria-label={label} data-color={color}>
      <div className="project-band">
        <button type="button" className="project-name" onClick={() => openLink(project.url)}>
          {label}
        </button>
        <Crayon project={label} onClick={onEdit} />
        <DoneToday project={project} now={now} />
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
            {markLabel("queued", queued.length)}
            <ChevronIcon />
          </button>
          <Drawer open={queueOpen}>
            {queued.map((item) => (
              <QueuedLine key={item.key} item={item} />
            ))}
          </Drawer>
        </>
      )}
      {done.length > 0 && (
        <div className="finished">
          {done.map((item) => (
            <DoneLine key={item.key} item={item} now={now} />
          ))}
        </div>
      )}
    </section>
  );
}
