import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));

test("the dock window floats above other windows without a frame", () => {
  const [win] = read("src-tauri/tauri.conf.json").app.windows;
  expect(win).toMatchObject({ alwaysOnTop: true, decorations: false, skipTaskbar: true });
});

test("the page may only open github.com links", () => {
  const { permissions } = read("src-tauri/capabilities/default.json");
  const opener = permissions.find((p: { identifier?: string }) => p.identifier === "opener:allow-open-url");
  expect(opener.allow).toEqual([{ url: "https://github.com/*" }]);
});

test("every file that holds the version says the same one", () => {
  const { version } = read("package.json");
  const lock = read("package-lock.json");
  const crate = (path: string) =>
    /^name = "agentdock"\nversion = "([^"]+)"$/m.exec(readFileSync(path, "utf8"))?.[1];
  expect([lock.version, lock.packages[""].version]).toEqual([version, version]);
  expect([crate("src-tauri/Cargo.toml"), crate("src-tauri/Cargo.lock")]).toEqual([version, version]);
});
