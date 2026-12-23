import { useState } from "react";
import type { Item, Project } from "../domain/model";
import { openLink } from "../platform";
import { ItemLine } from "./ItemLine";

const QUEUE_SHOWN = 2;

export function ProjectSection({ project, now }: { project: Project; now: number }) {
  const [expanded, setExpanded] = useState(false);
  const by = (test: (i: Item) => boolean) => project.items.filter(test);
  const live = by((i) => i.stage !== "queued" && i.stage !== "merged");
  const queued = by((i) => i.stage === "queued");
  const merged = by((i) => i.stage === "merged");

  const shown = expanded ? project.items : [...live, ...queued.slice(0, QUEUE_SHOWN)];
  const hiddenQueue = queued.length - QUEUE_SHOWN;
  const more = [
    hiddenQueue > 0 && `${hiddenQueue} more queued`,
    merged.length > 0 && `${merged.length} done today`,
  ].filter((t) => t !== false);

  return (
    <section className="project" aria-label={project.name}>
      <button type="button" className="project-name" onClick={() => openLink(project.url)}>
        {project.name}
      </button>
      {shown.map((item) => (
        <ItemLine key={item.key} item={item} now={now} />
      ))}
      {more.length > 0 && (
        <button
          type="button"
          className="more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show less" : more.join(", ")}
        </button>
      )}
    </section>
  );
}
