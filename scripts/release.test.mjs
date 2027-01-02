import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { affectsApp, collect, latestJson, nextDevVersion, readPlatforms } from "./release.mjs";

const platforms = readPlatforms(".");
const named = (name) => platforms.find((p) => p.name === name);
let root;
let out;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentdock-")));
  out = join(root, "release");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Files in the bundles of a platform, that hold their own name. */
function built(platform, ...paths) {
  for (const path of paths) {
    const file = join(root, named(platform).bundle, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, path);
  }
}

const WINDOWS = ["nsis/agentdock Dev_1.0.8_x64-setup.exe", "nsis/agentdock Dev_1.0.8_x64-setup.exe.sig"];
const MACOS = [
  "dmg/agentdock Dev_1.0.8_universal.dmg",
  "macos/agentdock Dev.app.tar.gz",
  "macos/agentdock Dev.app.tar.gz.sig",
];
const latest = () =>
  latestJson({
    platforms,
    folder: out,
    version: "1.0.8",
    tag: "dev-latest",
    repo: "o/r",
    date: "2026-12-28T00:00:00.000Z",
  });

test("a release has the installer of every platform, and one latest.json for all of them", () => {
  built("Windows", ...WINDOWS);
  built("macOS", ...MACOS, "dmg/bundle_dmg.sh");
  for (const platform of platforms) collect(root, platform, out);
  expect(readdirSync(out).sort()).toEqual([
    "agentdock.Dev.app.tar.gz",
    "agentdock.Dev.app.tar.gz.sig",
    "agentdock.Dev_1.0.8_universal.dmg",
    "agentdock.Dev_1.0.8_x64-setup.exe",
    "agentdock.Dev_1.0.8_x64-setup.exe.sig",
  ]);

  const url = (name) => `https://github.com/o/r/releases/download/dev-latest/${name}`;
  const mac = { signature: MACOS[2], url: url("agentdock.Dev.app.tar.gz") };
  expect(latest()).toEqual({
    version: "1.0.8",
    notes: "",
    pub_date: "2026-12-28T00:00:00.000Z",
    platforms: {
      "windows-x86_64": { signature: WINDOWS[1], url: url("agentdock.Dev_1.0.8_x64-setup.exe") },
      "darwin-aarch64": mac,
      "darwin-x86_64": mac,
    },
  });
});

test("nothing is published when a platform is missing, or has no signature", () => {
  built("Windows", ...WINDOWS);
  collect(root, named("Windows"), out);
  expect(latest).toThrow("Expected one macOS *.app.tar.gz");
  built("macOS", MACOS[0]);
  collect(root, named("macOS"), out);
  expect(latest).toThrow("Expected one macOS *.app.tar.gz");
  writeFileSync(join(out, "agentdock.Dev.app.tar.gz"), "");
  expect(latest).toThrow(/ENOENT.*agentdock\.Dev\.app\.tar\.gz\.sig/);
});

test("a build without the key still gives its installer", () => {
  built("macOS", MACOS[0]);
  expect(collect(root, named("macOS"), out)).toEqual(["agentdock.Dev_1.0.8_universal.dmg"]);
  built("Windows", WINDOWS[0]);
  expect(collect(root, named("Windows"), out)).toEqual(["agentdock.Dev_1.0.8_x64-setup.exe"]);
  expect(readFileSync(join(out, "agentdock.Dev_1.0.8_x64-setup.exe"), "utf8")).toBe(WINDOWS[0]);
});

test("a missing installer and one left by an earlier build both stop the release", () => {
  expect(() => collect(root, named("Windows"), out)).toThrow("Expected one Windows *-setup.exe");
  built("Windows", ...WINDOWS, "nsis/agentdock Dev_1.0.7_x64-setup.exe");
  expect(() => collect(root, named("Windows"), out)).toThrow("found 2");
});

test("daily builds ignore housekeeping and include changes to the shipped app", () => {
  for (const file of [
    "docs/DESIGN.md",
    "src/config.test.ts",
    "src-tauri/fixtures/a.json",
    ".github/workflows/ci.yml",
  ]) {
    expect(affectsApp(file)).toBe(false);
  }
  for (const file of [
    "src/ui/Bar.tsx",
    "src/styles.css",
    "src-tauri/src/lib.rs",
    "src-tauri/tauri.dev.conf.json",
    "package-lock.json",
    "assets/icon.svg",
  ]) {
    expect(affectsApp(file)).toBe(true);
  }
});

test("Dev versions advance independently of stable versions", () => {
  expect(nextDevVersion("1.2.3", "1.2.3")).toBe("1.2.4");
  expect(nextDevVersion("1.2.3", "1.2.9")).toBe("1.2.10");
  expect(nextDevVersion("1.3.0", "1.2.9")).toBe("1.3.0");
  expect(() => nextDevVersion("1.2.3", "")).toThrow();
});
