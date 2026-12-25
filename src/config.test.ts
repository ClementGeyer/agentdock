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

test("the page may only do what the dock needs", () => {
  const { permissions } = read("src-tauri/capabilities/default.json");
  expect(
    permissions.map((p: string | { identifier: string }) => (typeof p === "string" ? p : p.identifier)),
  ).toEqual([
    "core:default",
    "notification:default",
    "autostart:default",
    "updater:default",
    "opener:allow-open-url",
  ]);
});

test("updates come from the latest release on GitHub, signed with the maintainer's key", () => {
  const { bundle, plugins } = read("src-tauri/tauri.conf.json");
  expect(bundle.createUpdaterArtifacts).toBe(true);
  expect(Object.keys(plugins.updater)).toEqual(["endpoints", "pubkey"]);
  expect(plugins.updater.endpoints).toEqual([
    "https://github.com/ClementGeyer/agentdock/releases/latest/download/latest.json",
  ]);
  expect(Buffer.from(plugins.updater.pubkey, "base64").toString()).toBe(
    "untrusted comment: minisign public key: 1773705F74FC1AE5\nRWTlGvx0X3BzF6iBxavfFhMQ5lbYz4Ml0Yy3ubJ8cn7/OcdUQm/V+qiW\n",
  );
});

test("every file that holds the version says the same one", () => {
  const { version } = read("package.json");
  const lock = read("package-lock.json");
  const crate = (path: string) =>
    /^name = "agentdock"\nversion = "([^"]+)"$/m.exec(readFileSync(path, "utf8"))?.[1];
  expect([lock.version, lock.packages[""].version]).toEqual([version, version]);
  expect([crate("src-tauri/Cargo.toml"), crate("src-tauri/Cargo.lock")]).toEqual([version, version]);
});
