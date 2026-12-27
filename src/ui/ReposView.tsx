import { useState } from "react";
import type { RepoChoice } from "../github/client";
import type { Settings } from "../state/settings";
import { isFollowed } from "../state/useDock";
import { Toggle } from "./controls";

interface Props {
  settings: Settings;
  repos: RepoChoice[];
  update: (change: Partial<Settings>) => void;
}

export function ReposView({ settings, repos, update }: Props) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const found = repos
    .filter((r) => r.repo.toLowerCase().includes(wanted))
    .sort((a, b) => Number(isFollowed(b, settings.follow)) - Number(isFollowed(a, settings.follow)));

  return (
    <div className="settings">
      <p className="hint">
        Optional: repos with the labels ready, in-progress and blocked are followed automatically. You can
        follow any other repo below.
      </p>
      {repos.length === 0 ? (
        <p className="hint">Your repos appear here once GitHub is connected.</p>
      ) : (
        <>
          <input
            type="search"
            className="search"
            placeholder="Find a repo"
            aria-label="Find a repo"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {found.map((r) => (
            <Toggle
              key={r.repo}
              on={isFollowed(r, settings.follow)}
              onChange={(on) => update({ follow: { ...settings.follow, [r.repo]: on } })}
            >
              {r.repo}
            </Toggle>
          ))}
          {found.length === 0 && <p className="hint">No repo matches “{search}”.</p>}
        </>
      )}
    </div>
  );
}
