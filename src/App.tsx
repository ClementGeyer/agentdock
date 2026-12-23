import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { onAppEvent, setDockLayout } from "./platform";
import { useSettings } from "./state/settings";
import { useDock } from "./state/useDock";
import { useNotifications } from "./state/useNotifications";
import { Bar } from "./ui/Bar";
import { Panel } from "./ui/Panel";
import { SettingsView } from "./ui/SettingsView";
import { useOpen } from "./ui/useOpen";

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
  const unpin = useCallback(() => update({ pinned: false }), [update]);
  const { open, hover } = useOpen(settings.pinned, unpin);
  const now = useNow(open);
  useNotifications(dock.projects, settings.notifications);
  useEffect(
    () => onAppEvent("dock:toggle", () => update({ pinned: !settings.pinned })),
    [settings.pinned, update],
  );
  const bar = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);

  // Rust needs the real sizes to know where the pointer is on the dock.
  useLayoutEffect(() => {
    const send = () => {
      if (!bar.current || !panel.current) return;
      // Up to the screen edge, so that throwing the pointer against it works.
      const gap = 2 * Number.parseFloat(getComputedStyle(bar.current).marginInline);
      setDockLayout({
        side: settings.side,
        screen: settings.screen,
        open,
        barWidth: bar.current.offsetWidth + gap,
        barHeight: bar.current.offsetHeight,
        panelHeight: panel.current.offsetHeight,
      });
    };
    const observer = new ResizeObserver(send);
    if (bar.current) observer.observe(bar.current);
    if (panel.current) observer.observe(panel.current);
    send();
    return () => observer.disconnect();
  }, [settings.side, settings.screen, open]);

  return (
    <main className="dock" data-side={settings.side} data-open={open || undefined} {...hover}>
      <Bar ref={bar} projects={dock.projects} offline={dock.error !== null} />
      <Panel
        ref={panel}
        dock={dock}
        open={open}
        pinned={settings.pinned}
        now={now}
        settings={<SettingsView settings={settings} repos={dock.repos} update={update} />}
        onPin={() => update({ pinned: !settings.pinned })}
      />
    </main>
  );
}
