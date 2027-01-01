import { fold, isIdle } from "../domain/fold";
import { PROJECT_COLORS, type ProjectColor } from "../domain/identity";
import type { Project } from "../domain/model";
import { openLink } from "../platform";
import { Toggle } from "./controls";
import { NextIcon } from "./icons";
import { Runs } from "./ProjectSection";
import { activeLabel, lastWorkLabel } from "./words";

interface ViewProps {
  project: Project;
  label: string;
  color: ProjectColor | undefined;
  now: number;
}

/** One project alone, with all its tasks. Its name is in the header of the panel, so its block has no band. */
export function ProjectView({ project, label, color, now }: ViewProps) {
  return (
    <>
      <p className="repo-meta-line">
        {activeLabel(fold(project, now).active.length)}
        {project.pushedAt && <span>pushed {lastWorkLabel(project.pushedAt, now)}</span>}
      </p>
      {!isIdle(project, now) && (
        <section className="project" aria-label={label} data-color={color}>
          <Runs project={project} now={now} />
        </section>
      )}
    </>
  );
}

interface SettingsProps {
  project: Project;
  color: ProjectColor | undefined;
  onColor: (color: ProjectColor) => void;
  /** Absent for the pretend projects of the sample data. */
  onUnfollow?: () => void;
}

/** What can be changed about one project. */
export function ProjectSettings({ project, color, onColor, onUnfollow }: SettingsProps) {
  return (
    <div className="settings">
      <fieldset className="setting">
        <legend>Color</legend>
        <span aria-hidden="true">Color</span>
        <span className="swatches">
          {PROJECT_COLORS.map((c) => (
            <label key={c} title={c}>
              <input
                type="radio"
                name="color"
                className="sr-only"
                aria-label={c}
                checked={color === c}
                onChange={() => onColor(c)}
              />
              <span className="swatch" data-color={c} />
            </label>
          ))}
        </span>
      </fieldset>
      {onUnfollow && (
        <Toggle on onChange={onUnfollow} hint="Can be followed again from the settings">
          Follow this project
        </Toggle>
      )}
      <button type="button" className="setting setting-link" onClick={() => openLink(project.url)}>
        Open on GitHub
        <NextIcon />
      </button>
    </div>
  );
}
