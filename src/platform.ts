import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { availableMonitors } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";

/** False in a normal browser, where the dock runs on sample data for design work. */
export const inApp = isTauri();

export type Side = "left" | "right";

/** Heights include the gap above the dock. */
export interface DockLayout {
  screen: number | null;
  open: boolean;
  barWidth: number;
  barHeight: number;
  panelWidth: number;
  panelHeight: number;
}

export function setDockLayout(layout: DockLayout) {
  if (inApp) void invoke("dock_layout", { layout });
}

export const countScreens = async () => (inApp ? (await availableMonitors()).length : 1);

export function openLink(url: string) {
  if (inApp) void openUrl(url);
  else window.open(url, "_blank", "noopener");
}

/** Subscribes to an event sent by Rust. Returns the function that stops it. */
export function onAppEvent<T>(name: string, handler: (payload: T) => void): () => void {
  if (!inApp) return () => {};
  const stop = listen<T>(name, (event) => handler(event.payload));
  return () => void stop.then((off) => off());
}
