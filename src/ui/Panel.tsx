import { type ReactNode, type Ref, useState } from "react";
import { leadStage } from "../domain/stage";
import type { Tally } from "../domain/tally";
import type { useDock } from "../state/useDock";
import { Feed } from "./Feed";
import { BackIcon, PinIcon, SettingsIcon } from "./icons";
import { Marks } from "./Marks";
import { Problem } from "./Problem";
import { ProjectSection } from "./ProjectSection";

type View = "work" | "activity" | "settings";

interface Props {
  ref: Ref<HTMLElement>;
  dock: ReturnType<typeof useDock>;
  marks: Tally[];
  open: boolean;
  pinned: boolean;
  now: number;
  settings: ReactNode;
  onPin: () => void;
}

export function Panel({ ref, dock, marks, open, pinned, now, settings, onPin }: Props) {
  const [view, setView] = useState<View>("work");
  const { projects, feed, error } = dock;
  const busy = (projects ?? []).filter((p) => leadStage(p) !== null);
  const quiet = (projects ?? []).filter((p) => leadStage(p) === null);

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
          <ProjectSection key={p.repo} project={p} now={now} />
        ))}
        {quiet.length > 0 && (
          <p className="quiet">
            {busy.length > 0 ? "Quiet: " : "Nothing is running in "}
            {quiet.map((p) => p.name).join(", ")}
          </p>
        )}
      </>
    );
  };

  return (
    <section className="panel" ref={ref} inert={!open} aria-label="agentdock">
      <header>
        {view === "settings" ? (
          <>
            <button type="button" className="icon" aria-label="Back" onClick={() => setView("work")}>
              <BackIcon />
            </button>
            <h1>Settings</h1>
          </>
        ) : (
          <div className="marks">
            <Marks marks={marks} />
            {projects && marks.length === 0 && <span className="marks-quiet">Nothing running</span>}
          </div>
        )}
        <button
          type="button"
          className="icon"
          aria-pressed={pinned}
          aria-label="Keep open"
          title={pinned ? "Close when the pointer leaves" : "Keep open"}
          onClick={onPin}
        >
          <PinIcon />
        </button>
        {view !== "settings" && settings && (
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
      {view !== "settings" && (
        <nav>
          <button type="button" aria-current={view === "work" || undefined} onClick={() => setView("work")}>
            Work
          </button>
          <button
            type="button"
            aria-current={view === "activity" || undefined}
            onClick={() => setView("activity")}
          >
            Activity
          </button>
          {dock.sample && <span className="sample">Sample data</span>}
        </nav>
      )}
      <div className="scroll">
        {error && view !== "settings" && (
          <Problem error={error} syncedAt={dock.syncedAt} now={now} onRetry={dock.refresh} />
        )}
        {view === "work" && work()}
        {view === "activity" && <Feed events={feed} now={now} />}
        {view === "settings" && settings}
      </div>
    </section>
  );
}
