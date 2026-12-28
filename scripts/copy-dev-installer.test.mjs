import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { copyDevInstaller } from "./copy-dev-installer.mjs";

let root;
let nsis;
let target;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "agentdock-")));
  nsis = join(root, "src-tauri", "target", "release", "bundle", "nsis");
  target = join(root, "agentdock-Dev-setup.exe");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A file in the NSIS folder that holds its own name, last changed at `seconds`. */
function built(name, seconds) {
  mkdirSync(nsis, { recursive: true });
  writeFileSync(join(nsis, name), name);
  utimesSync(join(nsis, name), seconds, seconds);
}

/** Runs the script as npm does, from a copy in `root`, since it finds the repo from its own place. */
function run(repo = root) {
  mkdirSync(join(root, "scripts"));
  copyFileSync("scripts/copy-dev-installer.mjs", join(root, "scripts", "copy-dev-installer.mjs"));
  return spawnSync(process.execPath, [join(repo, "scripts", "copy-dev-installer.mjs")], { encoding: "utf8" });
}

test("the newest installer is copied, whatever its name", () => {
  built("agentdock Dev_1.1.0_x64-setup.exe", 100);
  built("agentdock Dev_1.0.0_x64-setup.EXE", 300);
  built("agentdock_1.2.0_x64-setup.exe", 200);
  expect(copyDevInstaller(root, "win32")).toEqual({ source: "agentdock Dev_1.0.0_x64-setup.EXE", target });
  expect(readFileSync(target, "utf8")).toBe("agentdock Dev_1.0.0_x64-setup.EXE");
});

test("only files that end in .exe count", () => {
  built("setup.exe", 100);
  built("setup.exe.sig", 300);
  mkdirSync(join(nsis, "folder.exe"));
  expect(copyDevInstaller(root, "win32").source).toBe("setup.exe");
});

test("two installers of the same time always give the same one", () => {
  built("b.exe", 100);
  built("c.exe", 100);
  built("a.exe", 100);
  expect(copyDevInstaller(root, "win32").source).toBe("c.exe");
});

test("the copy of an earlier build is replaced", () => {
  writeFileSync(target, "an earlier and longer installer");
  built("setup.exe", 100);
  copyDevInstaller(root, "win32");
  expect(readFileSync(target, "utf8")).toBe("setup.exe");
});

test("a missing folder and a folder without installer each say so", () => {
  expect(() => copyDevInstaller(root, "win32")).toThrow(`NSIS folder not found: ${nsis}`);
  built("setup.nsi", 100);
  expect(() => copyDevInstaller(root, "win32")).toThrow(`No .exe installer in ${nsis}`);
  expect(existsSync(target)).toBe(false);
});

test.skipIf(process.platform === "darwin")("the command prints where the installer is", () => {
  built("setup.exe", 100);
  expect(run()).toMatchObject({
    status: 0,
    stdout: `Copied dev installer: ${target} (from setup.exe)\n`,
    stderr: "",
  });
  expect(existsSync(target)).toBe(true);
});

test.skipIf(process.platform === "darwin")("the command also works through a link to the repo", () => {
  built("setup.exe", 100);
  const link = join(root, "link");
  symlinkSync(root, link, "junction");
  expect(run(link)).toMatchObject({ status: 0, stderr: "" });
  expect(existsSync(target)).toBe(true);
});

test.skipIf(process.platform === "darwin")(
  "the command fails with the reason when there is nothing to copy",
  () => {
    expect(run()).toMatchObject({
      status: 1,
      stdout: "",
      stderr: `Could not copy the dev installer. NSIS folder not found: ${nsis}\n`,
    });
  },
);

test("on a Mac, it is the disk image", () => {
  const dmg = join(root, "src-tauri", "target", "release", "bundle", "dmg");
  expect(() => copyDevInstaller(root, "darwin")).toThrow(`DMG folder not found: ${dmg}`);
  built("setup.exe", 100);
  mkdirSync(dmg, { recursive: true });
  writeFileSync(join(dmg, "agentdock Dev_1.0.8_aarch64.dmg"), "disk image");
  const copied = { source: "agentdock Dev_1.0.8_aarch64.dmg", target: join(root, "agentdock-Dev.dmg") };
  expect(copyDevInstaller(root, "darwin")).toEqual(copied);
  expect(readFileSync(copied.target, "utf8")).toBe("disk image");
});
