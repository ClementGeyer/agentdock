import { useEffect, useState } from "react";
import { updateRow } from "../domain/update";
import type { Updater } from "../state/useUpdater";

/** How long "Up to date" stays before the button is back. */
const ANSWER_FOR = 6_000;

/** The version of the app, and what is known about a newer one. */
export function VersionRow({ updater }: { updater: Updater }) {
  const { state } = updater;
  // From the click to the end of its answer. It is kept here, not in the updater: leaving the settings forgets it.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked || state.step === "checking") return;
    if (state.step !== "current") {
      setAsked(false);
      return;
    }
    const timer = setTimeout(() => setAsked(false), ANSWER_FOR);
    return () => clearTimeout(timer);
  }, [asked, state]);
  const { words, hint, action } = updateRow(state, updater.version, asked);
  return (
    <div className="setting setting-version">
      <span>
        Version {updater.version}
        {hint && <small>{hint}</small>}
      </span>
      {action && (
        <button
          type="button"
          className="button"
          onClick={() => {
            setAsked(action.does === "check");
            updater[action.does]();
          }}
        >
          {action.label}
        </button>
      )}
      {words && <span role="status">{words}</span>}
    </div>
  );
}
