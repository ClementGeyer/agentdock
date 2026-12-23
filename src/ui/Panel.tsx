import { type Ref, useState } from "react";
import { isCrowded, isIdle } from "../domain/fold";
import type { Tally } from "../domain/tally";
import { openLink } from "../platform";
import type { Settings } from "../state/settings";
import { isFollowed, type useDock } from "../state/useDock";
import { BackIcon, CrayonIcon, PinIcon, SettingsIcon } from "./icons";
import { Marks } from "./Marks";
import { Problem } from "./Problem";
import { ProjectSection } from "./ProjectSection";
import { ProjectView } from "./ProjectView";
import { ReposView } from "./ReposView";
import { SettingsView } from "./SettingsView";

type View = "work" | "settings" | "repos" | { project: string };

interface Props {
  ref: Ref<HTMLElement>;
  dock: ReturnType<typeof useDock>;
  marks: Tally[];
  open: boolean;
  now: number;
  settings: Settings;
  update: (change: Partial<Settings>) => void;
}

export function Panel({ ref, dock, marks, open, now, settings, update }: Props) {
  const [view, setView] = useState<View>("work");
  const { projects, error } = dock;
  const { colors } = settings;
  // Falls back to the list when the project is gone.
  const edited = typeof view === "object" ? projects?.find((p) => p.repo === view.project) : undefined;
  const title = view === "settings" ? "Settings" : view === "repos" ? "Followed repos" : edited?.name;
  const back: View = view === "repos" ? "settings" : "work";
  const unfollow = (repo: string) => {
    update({ follow: { ...settings.follow, [repo]: false } });
    setView("work");
  };
  const busy = (projects ?? []).filter((p) => !isIdle(p, now));
  const idle = (projects ?? []).filter((p) => isIdle(p, now));
  const crowded = isCrowded(busy);

  const work = () => {
    if (!projects) {
      return error ? null : (
        <div className="loading" role="status">
          <span className="sr-only">Loading your projects</span>
          <i /> <i /> <i />
        </div>
      );
    }
    if (projects.length === 0) {
      return (
        <p className="empty">
          No project to follow yet. Repos with the labels ready, in-progress and blocked appear here by
          themselves. You can also pick repos in the settings.
        </p>
      );
    }
    return (
      <>
        {busy.map((p) => (
          <ProjectSection
            key={p.repo}
            project={p}
            color={colors[p.repo]}
            crowded={crowded}
            now={now}
            onEdit={() => setView({ project: p.repo })}
          />
        ))}
        {idle.length > 0 && (
          <div className="idle">
            <span>{idle.length} idle</span>
            {idle.map((p) => (
              <span className="idle-project" key={p.repo} data-color={colors[p.repo]}>
                <button type="button" onClick={() => openLink(p.url)}>
                  {p.name}
                </button>
                <button
                  type="button"
                  className="crayon"
                  aria-label={`Customize ${p.name}`}
                  title="Customize"
                  onClick={() => setView({ project: p.repo })}
                >
                  <CrayonIcon />
                </button>
              </span>
            ))}
          </div>
        )}
      </>
    );
  };

  return (
    <section className="panel" ref={ref} inert={!open} aria-label="agentdock">
      <header>
        {title ? (
          <>
            <button type="button" className="icon" aria-label="Back" onClick={() => setView(back)}>
              <BackIcon />
            </button>
            <h1>{title}</h1>
          </>
        ) : (
          <div className="marks">
            <Marks marks={marks} />
            {projects && marks.length === 0 && <span className="marks-quiet">Nothing running</span>}
            {dock.sample && <span className="sample">Sample data</span>}
          </div>
        )}
        <button
          type="button"
          className="icon"
          aria-pressed={settings.pinned}
          aria-label="Keep open"
          title={settings.pinned ? "Close when the pointer leaves" : "Keep open"}
          onClick={() => update({ pinned: !settings.pinned })}
        >
          <PinIcon />
        </button>
        {!title && (
          <button
            type="button"
            className="icon"
            aria-label="Settings"
            title="Settings"
            onClick={() => setView("settings")}
          >
            <SettingsIcon />
          </button>
        )}
      </header>
      <div className="scroll">
        {error && !title && (
          <Problem error={error} syncedAt={dock.syncedAt} now={now} onRetry={dock.refresh} />
        )}
        {!title && work()}
        {view === "settings" && (
          <SettingsView
            settings={settings}
            followed={dock.repos.filter((r) => isFollowed(r, settings.follow)).length}
            update={update}
            onRepos={() => setView("repos")}
          />
        )}
        {view === "repos" && <ReposView settings={settings} repos={dock.repos} update={update} />}
        {edited && (
          <ProjectView
            project={edited}
            color={settings.colors[edited.repo]}
            onColor={(color) => update({ colors: { ...settings.colors, [edited.repo]: color } })}
            onUnfollow={dock.sample ? undefined : () => unfollow(edited.repo)}
          />
        )}
      </div>
    </section>
  );
}
