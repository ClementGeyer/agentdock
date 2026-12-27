import { useId, useRef, useState } from "react";
import {
  CATEGORIES,
  type Category,
  feedbackLink,
  MAX_MESSAGE,
  readyMessage,
  systemName,
} from "../domain/feedback";
import { asGitHubError, type ErrorKind } from "../github/client";
import { openLink, submitFeedback } from "../platform";

type State =
  | { step: "writing" }
  | { step: "sending" }
  | { step: "sent"; url: string }
  | { step: "failed"; kind: ErrorKind };

/** Never what `gh` said: it can hold local paths. */
const reason = (kind: ErrorKind) =>
  kind === "ghMissing"
    ? "GitHub CLI is not installed, so your feedback could not be sent."
    : kind === "signedOut"
      ? "GitHub CLI is signed out, so your feedback could not be sent."
      : "Your feedback could not be sent.";

/** The one place that writes to GitHub, and only on a click on Submit. */
export function FeedbackView({ version }: { version: string }) {
  const [category, setCategory] = useState<Category>("Feedback");
  const [typed, setTyped] = useState("");
  const [state, setState] = useState<State>({ step: "writing" });
  // Known at once, while the disabled button waits for the next drawing: two quick clicks are still one issue.
  const busy = useRef(false);
  const field = useId();
  const message = readyMessage(typed);
  const sending = state.step === "sending";

  if (state.step === "sent") {
    return (
      <div className="feedback" role="status">
        <p>Thank you, your feedback was sent.</p>
        <button type="button" className="button" onClick={() => openLink(state.url)}>
          Open issue #{state.url.split("/").pop()}
        </button>
      </div>
    );
  }

  const submit = async () => {
    if (!message || busy.current) return;
    busy.current = true;
    setState({ step: "sending" });
    try {
      setState({ step: "sent", url: await submitFeedback(category, message) });
    } catch (e) {
      setState({ step: "failed", kind: asGitHubError(e).kind });
    }
    busy.current = false;
  };
  const link = message
    ? feedbackLink({ category, message, version, os: systemName(navigator.userAgent) })
    : null;

  return (
    <div className="feedback">
      <fieldset className="choice" aria-label="Category" disabled={sending}>
        {CATEGORIES.map((c) => (
          <button key={c} type="button" aria-pressed={c === category} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </fieldset>
      <div className="feedback-label">
        <label htmlFor={field}>Message</label>
        <span>
          {typed.length} / {MAX_MESSAGE}
        </span>
      </div>
      {/* Disabled and not read-only: it must not have the keyboard when it leaves, which would keep the dock open. */}
      <textarea
        id={field}
        rows={7}
        maxLength={MAX_MESSAGE}
        value={typed}
        disabled={sending}
        onChange={(e) => setTyped(e.target.value)}
      />
      {state.step === "failed" && (
        <div className="problem" role="alert">
          <p>
            {reason(state.kind)} You can still send it from your browser.
            {link?.cut &&
              " The page opens with the start of your message: copy the rest from the field above."}
          </p>
          <div>
            <button
              type="button"
              className="button"
              disabled={!link}
              onClick={() => link && openLink(link.url)}
            >
              Open on GitHub
            </button>
          </div>
        </div>
      )}
      <button type="button" className="button" disabled={!message || sending} onClick={() => void submit()}>
        {sending ? "Sending…" : "Submit"}
      </button>
      <p className="feedback-note">Submitted via your GitHub account to ClementGeyer/agentdock</p>
    </div>
  );
}
