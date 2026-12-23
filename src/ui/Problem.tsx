import type { GitHubError } from "../github/client";
import { openLink } from "../platform";
import { elapsed } from "./words";

interface Props {
  error: GitHubError;
  syncedAt: number | null;
  now: number;
  onRetry: () => void;
}

export function Problem({ error, syncedAt, now, onRetry }: Props) {
  const retry = (
    <button type="button" className="button" onClick={onRetry}>
      Try again
    </button>
  );
  if (error.kind === "ghMissing") {
    return (
      <div className="problem">
        <p>agentdock uses GitHub CLI to sign in, and it is not installed.</p>
        <div>
          <button
            type="button"
            className="button"
            onClick={() => openLink("https://github.com/cli/cli#installation")}
          >
            How to install it
          </button>
          {retry}
        </div>
      </div>
    );
  }
  if (error.kind === "signedOut") {
    return (
      <div className="problem">
        <p>
          You are signed out of GitHub. Run <code>gh auth login</code> in a terminal, then try again.
        </p>
        <div>{retry}</div>
      </div>
    );
  }
  const reason =
    error.kind === "offline"
      ? "GitHub cannot be reached."
      : error.kind === "rateLimited"
        ? "GitHub asked to slow down. Updates will resume by themselves."
        : `GitHub returned an error: ${error.message}.`;
  const age =
    syncedAt && ` Showing what was known ${elapsed(new Date(syncedAt).toISOString(), now, true)} ago.`;
  return (
    <div className="problem">
      <p>
        {reason}
        {age}
      </p>
      <div>{retry}</div>
    </div>
  );
}
