import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { availableMonitors } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { Category } from "./domain/feedback";
import type { Position } from "./domain/position";

/** False in a normal browser, where the dock runs on sample data for design work. */
export const inApp = isTauri();

/** Sizes include the outline. */
export interface DockLayout {
  screen: number | null;
  position: Position | null;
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

/** Creates an issue on agentdock with the user's own `gh` login, and returns its address. Only for a click on Submit. */
export async function submitFeedback(category: Category, message: string): Promise<string> {
  if (!inApp) throw new Error("There is no gh in a browser");
  return invoke<string>("submit_feedback", { category, message });
}

/** Subscribes to an event sent by Rust. Returns the function that stops it. */
export function onAppEvent<T>(name: string, handler: (payload: T) => void): () => void {
  if (!inApp) return () => {};
  const stop = listen<T>(name, (event) => handler(event.payload));
  return () => void stop.then((off) => off());
}
