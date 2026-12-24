import { type Ref, useState } from "react";
import { isCrowded, isIdle } from "../domain/fold";
import { isLocked, lock } from "../domain/position";
import { segments, type Tally } from "../domain/tally";
import { openLink } from "../platform";
import type { Settings } from "../state/settings";
import { isFollowed, type useDock } from "../state/useDock";
import { Crayon } from "./controls";
import { BackIcon, LockIcon, PinIcon, SettingsIcon, UnlockIcon } from "./icons";
import { Problem } from "./Problem";
import { ProjectSection } from "./ProjectSection";
import { ProjectView } from "./ProjectView";
import { ReposView } from "./ReposView";
import { SettingsView } from "./SettingsView";
import { StateCount } from "./StateCount";
import { AsleepIcon } from "./StatusIcons";
import { Tooltip } from "./Tooltip";
import { asleepLabel, markLabel } from "./words";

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
  const locked = isLocked(settings.position);
  const lockLabel = locked ? "Unlock position" : "Lock position";
  // The most urgent one.
  const lead = marks[0];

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
          <section className="asleep">
            <h2>{asleepLabel(idle.length)}</h2>
            {idle.map((p) => (
              <div className="asleep-row" key={p.repo} data-color={colors[p.repo]}>
                <AsleepIcon size={14} />
                <i className="asleep-dot" />
                <button type="button" className="asleep-name" onClick={() => openLink(p.url)}>
                  {p.name}
                </button>
                <span className="asleep-tag">Asleep</span>
                <Crayon project={p.name} onClick={() => setView({ project: p.repo })} />
              </div>
            ))}
          </section>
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
            {segments(marks).map((s) => (
              <StateCount key={s.state} {...s} titled />
            ))}
            {/* The counts already say it to screen readers. */}
            {lead && (
              <p>
                <strong className="headline" aria-hidden="true">
                  {markLabel(lead.kind, lead.count)}
                </strong>
                {dock.sample && <small>Sample data</small>}
              </p>
            )}
            {!lead && idle.length > 0 && (
              <>
                <AsleepIcon />
                <p>
                  <strong className="headline">All asleep</strong>
                  <small>{asleepLabel(idle.length)}</small>
                </p>
              </>
            )}
            {dock.sample && !lead && <span className="sample">Sample data</span>}
          </div>
        )}
        <Tooltip label={lockLabel}>
          <button
            type="button"
            className="icon lock"
            aria-pressed={locked}
            aria-label={lockLabel}
            onClick={() => update({ position: lock(settings.position, !locked) })}
          >
            {locked ? <UnlockIcon /> : <LockIcon />}
          </button>
        </Tooltip>
        <Tooltip label={settings.pinned ? "Close when the pointer leaves" : "Keep open"}>
          <button
            type="button"
            className="icon"
            aria-pressed={settings.pinned}
            aria-label="Keep open"
            onClick={() => update({ pinned: !settings.pinned })}
          >
            <PinIcon />
          </button>
        </Tooltip>
        {!title && (
          <Tooltip label="Settings">
            <button type="button" className="icon" aria-label="Settings" onClick={() => setView("settings")}>
              <SettingsIcon />
            </button>
          </Tooltip>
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
