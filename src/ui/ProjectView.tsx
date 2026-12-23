import { PROJECT_COLORS, type ProjectColor } from "../domain/identity";
import type { Project } from "../domain/model";
import { openLink } from "../platform";
import { Toggle } from "./controls";
import { NextIcon } from "./icons";

interface Props {
  project: Project;
  color: ProjectColor | undefined;
  onColor: (color: ProjectColor) => void;
  /** Absent for the pretend projects of the sample data. */
  onUnfollow?: () => void;
}

/** What can be changed about one project. */
export function ProjectView({ project, color, onColor, onUnfollow }: Props) {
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
