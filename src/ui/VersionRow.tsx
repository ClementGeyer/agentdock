import { updateRow } from "../domain/update";
import type { Updater } from "../state/useUpdater";

/** The version of the app, and what is known about a newer one. */
export function VersionRow({ updater }: { updater: Updater }) {
  const { words, hint, action } = updateRow(updater.state);
  return (
    <div className="setting setting-version">
      <span>
        Version {updater.version}
        {hint && <small>{hint}</small>}
      </span>
      {action && (
        <button type="button" className="button" onClick={updater[action.does]}>
          {action.label}
        </button>
      )}
      {words && <span role="status">{words}</span>}
    </div>
  );
}
