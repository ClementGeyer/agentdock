import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isIdle } from "./domain/fold";
import { colorNewProjects } from "./domain/identity";
import { withLive } from "./domain/live";
import { tally } from "./domain/tally";
import { onAppEvent, setDockLayout } from "./platform";
import { useSettings } from "./state/settings";
import { useDevBuild } from "./state/useDevBuild";
import { useDock } from "./state/useDock";
import { useLive } from "./state/useLive";
import { useNotifications } from "./state/useNotifications";
import { useUpdater } from "./state/useUpdater";
import { Bar } from "./ui/Bar";
import { measure } from "./ui/measure";
import { Panel, type View } from "./ui/Panel";
import { useOpen } from "./ui/useOpen";
import { usePlacement } from "./ui/usePlacement";

/** Ticks every second while someone is looking. */
function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export function App() {
  const [settings, update] = useSettings();
  const dev = useDevBuild();
  const dock = useDock(settings);
  const targets = useMemo(
    () =>
      Object.fromEntries(
        (dock.projects ?? []).map((p) => [
          p.repo.toLowerCase(),
          settings.targets[p.repo] ?? p.targets?.[0] ?? "main",
        ]),
      ),
    [dock.projects, settings.targets],
  );
  const live = useLive(targets);
  const updater = useUpdater(!dock.sample);
  const unpin = useCallback(() => update({ pinned: false }), [update]);
  const { open, handlers, onShrink } = useOpen(settings.pinned, unpin);
  const now = useNow(open);
  const [view, setView] = useState<View>("work");
  useNotifications(dock.projects, settings.notifications);
  useEffect(
    () => onAppEvent("dock:toggle", () => update({ pinned: !settings.pinned })),
    [settings.pinned, update],
  );
  useEffect(() => {
    const colors = colorNewProjects(dock.projects?.map((p) => p.repo) ?? [], settings.colors);
    if (colors !== settings.colors) update({ colors });
  }, [dock.projects, settings.colors, update]);
  const root = useRef<HTMLElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const height = useRef<number | null>(null);
  const { up, pivot, shown } = usePlacement(settings.position, dev);

  // The page draws the bar and the panel at their real sizes, and Rust needs them to follow the pointer.
  useLayoutEffect(() => {
    const send = () => {
      if (!root.current || !surface.current || !bar.current || !panel.current) return;
      const { panelHeight, css, layout } = measure(
        {
          bar: bar.current,
          panel: panel.current,
          border: 2 * Number.parseFloat(getComputedStyle(surface.current).borderTopWidth),
        },
        { settings, open },
      );
      // Its edge can pass the pointer, which must not close the dock at once.
      if (height.current !== null && panelHeight < height.current) onShrink();
      height.current = panelHeight;
      for (const [name, value] of Object.entries(css)) root.current.style.setProperty(name, value);
      setDockLayout(layout);
    };
    const observer = new ResizeObserver(send);
    if (bar.current) observer.observe(bar.current);
    if (panel.current) observer.observe(panel.current);
    send();
    return () => observer.disconnect();
  }, [settings, open, onShrink]);

  const clock = Math.max(now, live.readAt, dock.syncedAt ?? 0);
  const shownProjects = dock.projects && withLive(dock.projects, live.sessions, dock.viewer, clock, targets);
  const projects = shownProjects ?? [];
  const seenAt = open ? now : (dock.syncedAt ?? now);
  const marks = tally(projects, seenAt);
  const asleep = projects.filter((p) => isIdle(p, seenAt)).length;

  return (
    <main
      className="dock"
      ref={root}
      data-open={open || undefined}
      data-up={up || undefined}
      data-hidden={!shown || undefined}
      style={{ "--pivot": pivot } as CSSProperties}
      {...handlers}
    >
      <div className="capsule">
        <Bar ref={bar} marks={marks} asleep={asleep} offline={dock.error !== null} open={open} />
      </div>
      <div className="surface" ref={surface}>
        <Panel
          ref={panel}
          dock={{ ...dock, projects: shownProjects }}
          marks={marks}
          open={open}
          now={now}
          dev={dev}
          settings={settings}
          grokBuild={live.grokBuild}
          updater={updater}
          update={update}
          view={view}
          setView={setView}
        />
      </div>
    </main>
  );
}
