import { useState } from "react";
import { fold } from "../domain/fold";
import type { Project } from "../domain/model";
import { openLink } from "../platform";
import { ItemLine } from "./ItemLine";

export function ProjectSection({ project, now }: { project: Project; now: number }) {
  const [expanded, setExpanded] = useState(false);
  const { shown, hidden } = fold(project, now);

  return (
    <section className="project" aria-label={project.name}>
      <button type="button" className="project-name" onClick={() => openLink(project.url)}>
        {project.name}
      </button>
      {(expanded ? project.items : shown).map((item) => (
        <ItemLine key={item.key} item={item} now={now} />
      ))}
      {hidden && (
        <button
          type="button"
          className="more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show less" : hidden}
        </button>
      )}
    </section>
  );
}
