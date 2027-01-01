import { type ReactNode, useState } from "react";
import { fold } from "../domain/fold";
import type { ProjectColor } from "../domain/identity";
import type { Project } from "../domain/model";
import { openLink } from "../platform";
import { Crayon } from "./controls";
import { DoneToday, ItemLine, QueuedLine, QuietFooter } from "./ItemLine";
import { ChevronIcon, NextIcon } from "./icons";
import { markLabel } from "./words";

interface Props {
  project: Project;
  /** Its name on screen, with the owner when another project has the same name. */
  label: string;
  color: ProjectColor | undefined;
  now: number;
  /** Opens the page with its runs alone. */
  onOpen: () => void;
  onEdit: () => void;
}

/** The tasks behind a counter. They are always there, so that the drawer can slide both ways, but the keyboard and
    screen readers only reach them when it is open. */
export function Drawer({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="drawer" data-open={open || undefined} inert={!open || undefined}>
      <div className="drawer-inner">{children}</div>
    </div>
  );
}

/** The tasks of a project: under way, in the queue, then just finished, and under them what was pushed by hand. The ones
    under way are always in full, however many they are: the list scrolls when they do not all fit. */
export function Runs({ project, now }: { project: Project; now: number }) {
  const [queueOpen, setQueueOpen] = useState(false);
  const { active, queued, done } = fold(project, now);

  return (
    <>
      {active.map((item) => (
        <ItemLine key={item.key} item={item} now={now} />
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
            <ItemLine key={item.key} item={item} now={now} />
          ))}
        </div>
      )}
      {project.handCommits && <QuietFooter commits={project.handCommits} now={now} />}
    </>
  );
}

/** A project and its tasks, in one block with its own color. */
export function ProjectSection({ project, label, color, now, onOpen, onEdit }: Props) {
  return (
    <section className="project" aria-label={label} data-color={color}>
      <div className="project-band">
        <button type="button" className="project-name" onClick={() => openLink(project.url)}>
          {label}
        </button>
        <Crayon project={label} onClick={onEdit} />
        <DoneToday project={project} now={now} />
        {/* The whole band, under the name and the crayon: see .band-open. */}
        <button type="button" className="band-open" aria-label={`Show the runs of ${label}`} onClick={onOpen}>
          <NextIcon />
        </button>
      </div>
      <Runs project={project} now={now} />
    </section>
  );
}
