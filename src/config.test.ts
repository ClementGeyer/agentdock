import { existsSync, readFileSync } from "node:fs";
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

test("the dev build installs beside the stable app", () => {
  const stable = read("src-tauri/tauri.conf.json");
  const dev = read("src-tauri/tauri.dev.conf.json");
  expect(stable).toMatchObject({ productName: "agentdock", identifier: "dev.agentdock.app" });
  expect(dev).toMatchObject({ productName: "agentdock Dev", identifier: "dev.agentdock.app.dev" });
});

test("both dev commands use the config of the dev build, so they never meet the stable app", () => {
  const { scripts } = read("package.json");
  expect(scripts["tauri:dev"]).toBe("tauri dev --config src-tauri/tauri.dev.conf.json");
  expect(scripts["tauri:build:dev"]).toContain("--config src-tauri/tauri.dev.conf.json");
});

test("the dev build ends by copying its installer, to a file that git ignores", () => {
  const { scripts } = read("package.json");
  expect(scripts["tauri:build:dev"]).toMatch(/^tauri build .+ && node scripts\/copy-dev-installer\.mjs$/);
  expect(readFileSync(".gitignore", "utf8").split("\n")).toContain("agentdock-Dev-setup.exe");
});

test("the dev build has the same windows as the stable app, apart from the title", () => {
  // Tauri replaces arrays as a whole: a field missing from the dev window would be lost, not inherited.
  const { windows } = read("src-tauri/tauri.conf.json").app;
  const [main, ...others] = windows;
  expect(read("src-tauri/tauri.dev.conf.json").app.windows).toEqual([
    { ...main, title: "agentdock Dev" },
    ...others,
  ]);
});

test("the dev build has its own updates, with the key and the CSP of the stable app", () => {
  const { app, plugins } = read("src-tauri/tauri.dev.conf.json");
  expect(plugins.updater.endpoints).toEqual([
    "https://github.com/ClementGeyer/agentdock/releases/download/dev-latest/latest.json",
  ]);
  expect(plugins.updater.endpoints.join()).not.toContain("/releases/latest/");
  expect(Object.keys(plugins.updater)).toEqual(["endpoints"]);
  expect(Object.keys(app)).toEqual(["windows"]);
});

test("the installers of both builds use the icons of the approved logo", () => {
  const { icon } = read("src-tauri/tauri.conf.json").bundle;
  expect(icon).toContain("icons/icon.ico");
  expect(icon.filter((path: string) => !existsSync(`src-tauri/${path}`))).toEqual([]);
  expect(read("src-tauri/tauri.dev.conf.json")).not.toHaveProperty("bundle");
  expect(readFileSync("src-tauri/icon.svg", "utf8")).toBe(
    readFileSync("assets/brand/agentdock-icon.svg", "utf8"),
  );
});

test("an automatic merge starts the dev release, which skips a version that is already out", () => {
  const merge = readFileSync(".github/workflows/auto-merge-debug.yml", "utf8");
  const release = readFileSync(".github/workflows/dev-release.yml", "utf8");
  // GitHub starts no push workflow for a merge made with GITHUB_TOKEN.
  const [, afterMerge = ""] = merge.split('gh pr merge "$N"');
  expect(afterMerge).toContain('gh workflow run dev-release.yml --repo "$REPO" --ref debug -f force=false');
  expect(release).toMatch(/workflow_dispatch:.*\n {4}inputs:\n {6}force:\n/);
  expect(release).toContain('[ "$FORCE" != "true" ] && [ "$CUR_NAME" = "agentdock Dev v$VER" ]');
});

test("every file that holds the version says the same one", () => {
  const { version } = read("package.json");
  const lock = read("package-lock.json");
  const crate = (path: string) =>
    /^name = "agentdock"\nversion = "([^"]+)"$/m.exec(readFileSync(path, "utf8"))?.[1];
  expect([lock.version, lock.packages[""].version]).toEqual([version, version]);
  expect([crate("src-tauri/Cargo.toml"), crate("src-tauri/Cargo.lock")]).toEqual([version, version]);
});
