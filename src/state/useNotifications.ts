import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { useEffect, useRef } from "react";
import type { Item, Project } from "../domain/model";
import { newsworthy } from "../domain/news";
import { inApp } from "../platform";

/** Above this, one summary is kinder than a pile of notifications. */
const MAX_SINGLE = 3;

export function describe(items: Item[]): { title: string; body: string }[] {
  if (items.length > MAX_SINGLE) {
    const attention = items.filter((i) => i.stage === "attention").length;
    const merged = items.length - attention;
    const parts = [attention > 0 && `${attention} need you`, merged > 0 && `${merged} merged`].filter(
      Boolean,
    );
    return [{ title: `${items.length} updates`, body: parts.join(", ") }];
  }
  return items.map((i) => ({
    title: `${i.status}: ${i.title}`,
    body: [i.repo.split("/")[1], i.detail].filter(Boolean).join(" · "),
  }));
}

async function notify(items: Item[]) {
  if (!inApp || items.length === 0) return;
  const allowed = (await isPermissionGranted()) || (await requestPermission()) === "granted";
  if (allowed) for (const message of describe(items)) sendNotification(message);
}

export function useNotifications(projects: Project[] | null, enabled: boolean) {
  const before = useRef<Project[] | null>(null);
  useEffect(() => {
    if (enabled && projects && before.current) void notify(newsworthy(before.current, projects, Date.now()));
    before.current = projects;
  }, [projects, enabled]);
}
