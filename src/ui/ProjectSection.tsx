import { type CSSProperties, useState } from "react";
import { fold } from "../domain/fold";
import type { Item, Project } from "../domain/model";
import { openLink } from "../platform";
import { ActiveLine, DoneLine, QueuedLine } from "./ItemLine";
import { queueCounter } from "./words";

interface Props {
  project: Project;
  hue: number;
  crowded: boolean;
  now: number;
}

/** A project and its tasks, in one block with its own color. */
export function ProjectSection({ project, hue, crowded, now }: Props) {
  const [queueOpen, setQueueOpen] = useState(false);
  const [olderOpen, setOlderOpen] = useState(false);
  const { active, queued, fresh, older } = fold(project, now);
  const done = (item: Item) => <DoneLine key={item.key} item={item} now={now} />;

  return (
    <section className="project" aria-label={project.name} style={{ "--hue": hue } as CSSProperties}>
      <button type="button" className="project-name" onClick={() => openLink(project.url)}>
        {project.name}
      </button>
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
      {fresh.length + older.length > 0 && (
        <div className="finished">
          {fresh.map(done)}
          {older.length > 0 && (
            <button
              type="button"
              className="counter"
              aria-expanded={olderOpen}
              onClick={() => setOlderOpen(!olderOpen)}
            >
              {older.length}
              {fresh.length > 0 && " more"} done today
            </button>
          )}
          {olderOpen && older.map(done)}
        </div>
      )}
    </section>
  );
}
