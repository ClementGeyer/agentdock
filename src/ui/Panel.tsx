import { type CSSProperties, type ReactNode, type Ref, useState } from "react";
import { isCrowded, isIdle } from "../domain/fold";
import type { Tally } from "../domain/tally";
import { openLink } from "../platform";
import type { useDock } from "../state/useDock";
import { BackIcon, PinIcon, SettingsIcon } from "./icons";
import { projectHues } from "./identity";
import { Marks } from "./Marks";
import { Problem } from "./Problem";
import { ProjectSection } from "./ProjectSection";

type View = "work" | "settings";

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
  const { projects, error } = dock;
  const busy = (projects ?? []).filter((p) => !isIdle(p, now));
  const idle = (projects ?? []).filter((p) => isIdle(p, now));
  const hues = projectHues((projects ?? []).map((p) => p.repo));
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
          <ProjectSection key={p.repo} project={p} hue={hues.get(p.repo) ?? 0} crowded={crowded} now={now} />
        ))}
        {idle.length > 0 && (
          <div className="idle">
            <span>{idle.length} idle</span>
            {idle.map((p) => (
              <button
                type="button"
                key={p.repo}
                style={{ "--hue": hues.get(p.repo) } as CSSProperties}
                onClick={() => openLink(p.url)}
              >
                {p.name}
              </button>
            ))}
          </div>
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
            {dock.sample && <span className="sample">Sample data</span>}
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
      <div className="scroll">
        {error && view !== "settings" && (
          <Problem error={error} syncedAt={dock.syncedAt} now={now} onRetry={dock.refresh} />
        )}
        {view === "work" && work()}
        {view === "settings" && settings}
      </div>
    </section>
  );
}
