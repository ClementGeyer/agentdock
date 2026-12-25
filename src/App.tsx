import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isIdle } from "./domain/fold";
import { colorNewProjects } from "./domain/identity";
import { tally } from "./domain/tally";
import { onAppEvent, setDockLayout } from "./platform";
import { useSettings } from "./state/settings";
import { useDock } from "./state/useDock";
import { useNotifications } from "./state/useNotifications";
import { useUpdater } from "./state/useUpdater";
import { Bar } from "./ui/Bar";
import { keepsHeight, Panel, type View } from "./ui/Panel";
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
  const dock = useDock(settings);
  const updater = useUpdater(!dock.sample);
  const unpin = useCallback(() => update({ pinned: false }), [update]);
  const { open, handlers } = useOpen(settings.pinned, unpin);
  const now = useNow(open);
  const [view, setView] = useState<View>("work");
  const locked = keepsHeight(view);
  useNotifications(dock.projects, settings.notifications);
  useEffect(
    () => onAppEvent("dock:toggle", () => update({ pinned: !settings.pinned })),
    [settings.pinned, update],
  );
  useEffect(() => {
    const colors = colorNewProjects(dock.projects?.map((p) => p.repo) ?? [], settings.colors);
    if (colors !== settings.colors) update({ colors });
  }, [dock.projects, settings.colors, update]);
  const surface = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const tallest = useRef(0);
  const { up, pivot, shown } = usePlacement(settings.position);

  // The surface moves between the real sizes of the bar and the panel, and Rust needs them to follow the pointer.
  useLayoutEffect(() => {
    const send = () => {
      if (!surface.current || !bar.current || !panel.current) return;
      // Even, like the panel: at 150%, an odd width would end on half a pixel.
      const barWidth = 2 * Math.ceil(bar.current.offsetWidth / 2);
      const barHeight = bar.current.offsetHeight;
      // A shorter page must not slip away from under the pointer: that would close the dock. Pinned, it cannot close.
      const { offsetHeight } = panel.current;
      tallest.current = open && !settings.pinned ? Math.max(tallest.current, offsetHeight) : 0;
      const panelHeight = tallest.current || offsetHeight;
      surface.current.style.setProperty("--bar-width", `${barWidth}px`);
      surface.current.style.setProperty("--bar-height", `${barHeight}px`);
      surface.current.style.setProperty("--panel-height", `${panelHeight}px`);
      // What Settings keeps: the last height before it opened, even after a visit to a smaller screen.
      if (!locked) surface.current.style.setProperty("--locked-height", `${panelHeight}px`);
      const border = 2 * Number.parseFloat(getComputedStyle(surface.current).borderTopWidth);
      setDockLayout({
        screen: settings.screen,
        position: settings.position,
        open,
        barWidth: barWidth + border,
        barHeight: barHeight + border,
        panelWidth: panel.current.offsetWidth + border,
        panelHeight: panelHeight + border,
      });
    };
    const observer = new ResizeObserver(send);
    if (bar.current) observer.observe(bar.current);
    if (panel.current) observer.observe(panel.current);
    send();
    return () => observer.disconnect();
  }, [settings.screen, settings.position, settings.pinned, open, locked]);

  const projects = dock.projects ?? [];
  const seenAt = open ? now : (dock.syncedAt ?? now);
  const marks = tally(projects, seenAt);
  const asleep = projects.filter((p) => isIdle(p, seenAt)).length;

  return (
    <main
      className="dock"
      data-open={open || undefined}
      data-up={up || undefined}
      data-hidden={!shown || undefined}
      style={{ "--pivot": pivot } as CSSProperties}
    >
      <div className="surface" ref={surface} {...handlers}>
        <Bar ref={bar} marks={marks} asleep={asleep} offline={dock.error !== null} open={open} />
        <Panel
          ref={panel}
          dock={dock}
          marks={marks}
          open={open}
          now={now}
          settings={settings}
          updater={updater}
          update={update}
          view={view}
          setView={setView}
        />
      </div>
    </main>
  );
}
