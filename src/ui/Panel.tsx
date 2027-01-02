import { type Ref, useState } from "react";
import { isIdle } from "../domain/fold";
import type { Project } from "../domain/model";
import { projectLabels } from "../domain/stage";
import type { Tally } from "../domain/tally";
import { openLink } from "../platform";
import type { Settings } from "../state/settings";
import { isFollowed, type useDock } from "../state/useDock";
import type { GrokBuildKey } from "../state/useLive";
import type { Updater } from "../state/useUpdater";
import { Crayon } from "./controls";
import { FeedbackView } from "./FeedbackView";
import { BackIcon, ChevronIcon, PinIcon, SettingsIcon } from "./icons";
import { Problem } from "./Problem";
import { Drawer, ProjectSection } from "./ProjectSection";
import { ProjectSettings, ProjectView } from "./ProjectView";
import { ReposView } from "./ReposView";
import { SettingsView } from "./SettingsView";
import { StateCount } from "./StateCount";
import { AsleepIcon } from "./StatusIcons";
import { Tooltip } from "./Tooltip";
import { allAsleepLabel, asleepLabel, lastWorkLabel } from "./words";

/** A project has two pages: its runs, and its settings behind the crayon. */
export type View =
  "work" | "settings" | "repos" | "feedback" | { project: string; page: "runs" | "settings" };

/** The work view has no title, and the pages of a project have its name. */
const TITLES = { work: undefined, settings: "Settings", repos: "Followed repos", feedback: "Feedback" };

interface Props {
  ref: Ref<HTMLElement>;
  dock: ReturnType<typeof useDock>;
  marks: Tally[];
  open: boolean;
  now: number;
  /** Says so in the header, on every page. */
  dev: boolean;
  settings: Settings;
  grokBuild: GrokBuildKey;
  updater: Updater;
  update: (change: Partial<Settings>) => void;
  view: View;
  setView: (view: View) => void;
}

export function Panel(props: Props) {
  const { ref, dock, marks, open, now, dev, settings, grokBuild, updater, update, view, setView } = props;
  const { projects, error } = dock;
  const { colors } = settings;
  // Falls back to the list when the project is gone.
  const shown = typeof view === "object" ? projects?.find((p) => p.repo === view.project) : undefined;
  const page = typeof view === "object" ? view.page : undefined;
  const labels = projectLabels(projects ?? []);
  const labelOf = (p: Project) => labels.get(p.repo) ?? p.name;
  const title = typeof view === "string" ? TITLES[view] : shown && labelOf(shown);
  const back: View = view === "repos" || view === "feedback" ? "settings" : "work";
  const unfollow = (repo: string) => {
    update({ follow: { ...settings.follow, [repo]: false } });
    setView("work");
  };
  const busy = (projects ?? []).filter((p) => !isIdle(p, now));
  const idle = (projects ?? []).filter((p) => isIdle(p, now));
  const [asleepOpen, setAsleepOpen] = useState(true);
  const asleep = allAsleepLabel(idle.length);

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
        <div className="empty">
          <p>No repositories followed yet. Pick the GitHub repos you want to watch.</p>
          <button type="button" className="button" onClick={() => setView("repos")}>
            Pick repositories
          </button>
        </div>
      );
    }
    return (
      <>
        {busy.map((p) => (
          <ProjectSection
            key={p.repo}
            project={p}
            label={labelOf(p)}
            color={colors[p.repo]}
            now={now}
            onOpen={() => setView({ project: p.repo, page: "runs" })}
            onEdit={() => setView({ project: p.repo, page: "settings" })}
          />
        ))}
        {idle.length > 0 && (
          <section className="asleep">
            <h2>
              <button
                type="button"
                className="counter"
                aria-expanded={asleepOpen}
                onClick={() => setAsleepOpen(!asleepOpen)}
              >
                {asleepLabel(idle.length)}
                <ChevronIcon />
              </button>
            </h2>
            <Drawer open={asleepOpen}>
              {idle.map((p) => {
                const time = lastWorkLabel(p.lastWorkAt, now);
                return (
                  <div className="asleep-row" key={p.repo} data-color={colors[p.repo]}>
                    <div className="project-band">
                      <button
                        title={labelOf(p)}
                        type="button"
                        className="project-name"
                        onClick={() => openLink(p.url)}
                      >
                        {labelOf(p)}
                      </button>
                      <Crayon
                        project={labelOf(p)}
                        onClick={() => setView({ project: p.repo, page: "settings" })}
                      />
                      <p className="done-today" title={time}>
                        {p.lastWorkAt ? (
                          time
                        ) : (
                          <>
                            <span aria-hidden="true">—</span>
                            <span className="sr-only">{time}</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })}
            </Drawer>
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
            <h1>
              {shown && page === "runs" ? (
                <button type="button" onClick={() => openLink(shown.url)}>
                  {title}
                </button>
              ) : (
                title
              )}
            </h1>
          </>
        ) : (
          <div className="marks">
            {marks.map((m) => (
              <StateCount key={m.kind} {...m} titled />
            ))}
            {marks.length === 0 && idle.length > 0 && (
              <span className="marks-asleep" role="img" aria-label={asleep} title={asleep}>
                <AsleepIcon />
              </span>
            )}
            {dock.sample && <span className="sample">Sample data</span>}
          </div>
        )}
        {dev && <span className="dev-badge">DEV</span>}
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
      {/* The key: each page starts at its top, wherever the last one was scrolled to. */}
      <div className="scroll" key={typeof view === "string" ? view : `${view.page} ${view.project}`}>
        {error && !title && (
          <Problem error={error} syncedAt={dock.syncedAt} now={now} onRetry={dock.refresh} />
        )}
        {!title && work()}
        {view === "settings" && (
          <SettingsView
            settings={settings}
            dev={dev}
            followed={dock.repos.filter((r) => isFollowed(r, settings.follow)).length}
            grokBuild={grokBuild}
            updater={updater}
            update={update}
            onRepos={() => setView("repos")}
            onFeedback={() => setView("feedback")}
          />
        )}
        {view === "repos" && <ReposView settings={settings} repos={dock.repos} update={update} />}
        {view === "feedback" && <FeedbackView version={updater.version} />}
        {shown && page === "runs" && (
          <ProjectView project={shown} label={labelOf(shown)} color={colors[shown.repo]} now={now} />
        )}
        {shown && page === "settings" && (
          <ProjectSettings
            project={shown}
            color={colors[shown.repo]}
            target={settings.targets[shown.repo] ?? shown.targets?.[0] ?? "main"}
            onTarget={(target) => update({ targets: { ...settings.targets, [shown.repo]: target } })}
            onColor={(color) => update({ colors: { ...colors, [shown.repo]: color } })}
            onUnfollow={dock.sample ? undefined : () => unfollow(shown.repo)}
          />
        )}
      </div>
    </section>
  );
}
