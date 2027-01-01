import { useState } from "react";
import type { KeyProblem } from "../platform";
import type { GrokBuildKey } from "../state/useLive";

const PROBLEMS: Record<KeyProblem, string> = {
  notAKey: "This does not look like an API key",
  keychain: "The keychain of this computer did not answer",
  refused: "Grok Build refused this key",
  limited: "Grok Build asked to slow down, trying again soon",
  unreachable: "Grok Build does not answer, trying again soon",
};

/** The API key that shows the cloud agents of Grok Build. It goes to the keychain and never comes back to the page. */
export function GrokBuildRow({ grokBuild }: { grokBuild: GrokBuildKey }) {
  const { hasKey, save } = grokBuild;
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  /** Of the last try. Afterwards, the last reading knows better. */
  const [failed, setFailed] = useState<KeyProblem | null>(null);
  const problem = failed ?? grokBuild.problem;
  const usual = hasKey ? "Your cloud agents are shown" : "Optional: an API key shows your cloud agents";

  const close = () => {
    setEditing(false);
    setTyped("");
    setFailed(null);
  };
  const submit = async (key: string | null) => {
    setSaving(true);
    const answer = await save(key);
    setSaving(false);
    // The key is in the keychain, even when Grok Build does not like it: the row says so once closed.
    if (answer === "notAKey" || answer === "keychain") setFailed(answer);
    else close();
  };

  return (
    <form
      className="setting setting-key"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed.trim() && !saving) void submit(typed);
      }}
    >
      <span>
        Grok Build agents
        <small role={problem ? "alert" : undefined}>{problem ? PROBLEMS[problem] : usual}</small>
      </span>
      {editing ? (
        <>
          <input
            type="password"
            className="search"
            aria-label="Grok Build API key"
            placeholder="API key"
            autoComplete="off"
            spellCheck={false}
            // biome-ignore lint/a11y/noAutofocus: the button that was just clicked asks for this field
            autoFocus
            value={typed}
            disabled={saving}
            onChange={(e) => setTyped(e.target.value)}
          />
          <span className="setting-buttons">
            <button type="submit" className="button" disabled={!typed.trim() || saving}>
              {saving ? "Saving…" : "Save"}
            </button>
            <button type="button" className="button" disabled={saving} onClick={close}>
              Cancel
            </button>
          </span>
        </>
      ) : (
        <span className="setting-buttons">
          <button type="button" className="button" disabled={saving} onClick={() => setEditing(true)}>
            {hasKey ? "Replace" : "Add key"}
          </button>
          {hasKey && (
            <button type="button" className="button" disabled={saving} onClick={() => void submit(null)}>
              Remove
            </button>
          )}
        </span>
      )}
    </form>
  );
}
