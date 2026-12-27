import { getIdentifier } from "@tauri-apps/api/app";
import { afterEach, expect, test, vi } from "vitest";
import stable from "../src-tauri/tauri.conf.json";
import dev from "../src-tauri/tauri.dev.conf.json";

const tauri = vi.hoisted(() => ({ inApp: true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: () => tauri.inApp }));
vi.mock("@tauri-apps/api/app", () => ({ getIdentifier: vi.fn() }));

/** Reads `platform.ts` again, which looks once if it is in the app. */
async function isDevBuild(inApp: boolean) {
  tauri.inApp = inApp;
  vi.resetModules();
  return (await import("./platform")).isDevBuild();
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(getIdentifier).mockReset();
});

test("in the app, only the identifier tells the dev build, even under a dev server", async () => {
  for (const served of [true, false]) {
    vi.stubEnv("DEV", served);
    vi.mocked(getIdentifier).mockResolvedValue(stable.identifier);
    expect(await isDevBuild(true)).toBe(false);
    vi.mocked(getIdentifier).mockResolvedValue(dev.identifier);
    expect(await isDevBuild(true)).toBe(true);
  }
});

test("a browser is a dev build under npm run dev alone, and never asks Tauri", async () => {
  for (const served of [true, false]) {
    vi.stubEnv("DEV", served);
    expect(await isDevBuild(false)).toBe(served);
  }
  expect(getIdentifier).not.toHaveBeenCalled();
});
