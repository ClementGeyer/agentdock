import { getIdentifier } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { availableMonitors } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { Category } from "./domain/feedback";
import type { LiveSession } from "./domain/live";
import type { Position } from "./domain/position";

/** False in a normal browser, where the dock runs on sample data for design work. */
export const inApp = isTauri();

/** True in `agentdock Dev`, whose identifier ends in `.dev`, like `is_dev` in `lib.rs`. A browser has no identifier:
    there it is true under `npm run dev`. */
export const isDevBuild = async () =>
  inApp ? (await getIdentifier()).endsWith(".dev") : import.meta.env.DEV;

/** Sizes include the outline. */
export interface DockLayout {
  screen: number | null;
  /** Null is the default place of the build, which Rust knows by itself. */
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

/** Ends this app and starts the one that an update put in its place. */
export const restartApp = () => invoke<void>("restart_app");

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

/** The Claude and Codex sessions of this computer. */
export const readLocalAgents = (targets: Record<string, string>) =>
  invoke<LiveSession[]>("live_sessions", { targets });

/** Why Grok Build gives no fresh answer. `Problem` in `grok_build.rs` has the same ones. */
export type KeyProblem = "notAKey" | "keychain" | "refused" | "limited" | "unreachable";

export interface GrokBuildAnswer {
  hasKey: boolean;
  problem: KeyProblem | null;
  sessions: LiveSession[];
}

/** The cloud agents of the user. Rust asks Grok Build every 30 seconds at most, and never without a key. */
export const readGrokBuildAgents = () => invoke<GrokBuildAnswer>("grok_build_agents");

/** Puts the API key in the keychain of the system, or takes it out with null. Nothing can read it back from here. */
export const saveGrokBuildKey = (key: string | null) =>
  key === null ? invoke<void>("grok_build_remove_key") : invoke<void>("grok_build_set_key", { key });

/** Subscribes to an event sent by Rust. Returns the function that stops it. */
export function onAppEvent<T>(name: string, handler: (payload: T) => void): () => void {
  if (!inApp) return () => {};
  const stop = listen<T>(name, (event) => handler(event.payload));
  return () => void stop.then((off) => off());
}
