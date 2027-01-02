import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));

test("the dock window floats above other windows without a frame", () => {
  const [win] = read("src-tauri/tauri.conf.json").app.windows;
  expect(win).toMatchObject({ alwaysOnTop: true, decorations: false, skipTaskbar: true });
});

test("the page may only open github.com links and the page of a cloud agent", () => {
  const { permissions } = read("src-tauri/capabilities/default.json");
  const opener = permissions.find((p: { identifier?: string }) => p.identifier === "opener:allow-open-url");
  expect(opener.allow).toEqual([{ url: "https://github.com/*" }, { url: "https://cursor.com/agents/*" }]);
});

test("the readers of live agents never hold a whole answer or a whole line, which has what was said in it", () => {
  const dir = "src-tauri/src/live/";
  const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".rs"));
  expect(files).toContain("grok_build.rs");
  const holdsAll = /serde_json::(Value\b|\*|value\b|\{[^}]*\bValue\b)|use serde_json( as |;)/;
  for (const use of [
    "serde_json::Value",
    "use serde_json::{json, Value};",
    "use serde_json::{\n  json,\n  Value,\n};",
  ])
    expect(use).toMatch(holdsAll);
  expect(files.filter((file) => holdsAll.test(readFileSync(dir + file, "utf8")))).toEqual([]);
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
  expect(readFileSync(".gitignore", "utf8").split("\n")).toEqual(
    expect.arrayContaining(["agentdock-Dev-setup.exe", "agentdock-Dev.dmg"]),
  );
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
  expect(icon).toEqual(expect.arrayContaining(["icons/icon.ico", "icons/icon.icns"]));
  expect(icon.filter((path: string) => !existsSync(`src-tauri/${path}`))).toEqual([]);
  expect(read("src-tauri/tauri.dev.conf.json")).not.toHaveProperty("bundle");
  expect(readFileSync("src-tauri/icon.svg", "utf8")).toBe(
    readFileSync("assets/brand/agentdock-icon.svg", "utf8"),
  );
});

test("daily and manual Dev builds use the same debug commit and version on every platform", () => {
  const release = workflow("dev-release");
  expect(release).toContain('cron: "17 4 * * *"');
  expect(release).toContain("workflow_dispatch:");
  expect(release).not.toContain("  push:");
  expect(release).toContain("ref: refs/heads/debug");
  expect(release).toContain("refs/tags/dev-latest HEAD");
  expect(release).toMatch(/source_sha: \$\{\{ needs\.version\.outputs\.sha \}\}/);
  expect(release).toMatch(/dev_version: \$\{\{ needs\.version\.outputs\.version \}\}/);
  expect(workflow("build")).toContain('npm pkg set "version=$DEV_VERSION"');
  expect(workflow("auto-merge-debug")).not.toContain("dev-release.yml");
});

const workflow = (name: string) => readFileSync(`.github/workflows/${name}.yml`, "utf8");

test("every release is built for all the platforms, and published only once they all are", () => {
  for (const release of [workflow("release"), workflow("dev-release")]) {
    expect(release).toContain("uses: ./.github/workflows/build.yml");
    expect(release).toMatch(/publish:\n {4}needs: (build|\[version, build\])\n/);
    expect(release).toContain("node scripts/release.mjs latest release");
    // A platform of its own would be one that the other workflows forget.
    expect(release.match(/runs-on: .+/g)?.filter((line) => line !== "runs-on: ubuntu-latest")).toEqual([]);
  }
  for (const name of ["build", "rust"]) {
    expect(workflow(name)).toContain("jq -c . .github/platforms.json");
    expect(workflow(name)).toMatch(/runs-on: \$\{\{ matrix\.runner \}\}/);
  }
});

test("a pull request has one Rust check for all the platforms, the one that the automatic merge waits for", () => {
  expect(workflow("rust")).toMatch(
    / {2}rust:\n {4}name: rust\n {4}needs: \[plan, check, installers\]\n {4}if: always\(\)/,
  );
  expect(workflow("auto-merge-debug")).toContain("bash .github/scripts/merge-queued.sh");
  expect(readFileSync(".github/scripts/merge-queued.sh", "utf8")).toContain('passed("rust")');
});

test("each platform says how it is built and which updates are its own", () => {
  const platforms: Record<string, string | string[]>[] = read(".github/platforms.json");
  const fields = "name runner rustTargets args bundle installer update updaterKeys".split(" ");
  for (const platform of platforms) expect(Object.keys(platform)).toEqual(fields);
  const keys = platforms.flatMap((p) => p.updaterKeys);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys).toEqual(expect.arrayContaining(["windows-x86_64", "darwin-aarch64", "darwin-x86_64"]));
});

test("the Mac app does not depend on the runners that GitHub is short of", () => {
  const platforms: { name: string; runner: string; rustTargets: string }[] = read(".github/platforms.json");
  const mac = platforms.find((p) => p.name === "macOS");
  expect(mac?.runner).toMatch(/-intel$/);
  expect(mac?.rustTargets.split(",")).toEqual(["aarch64-apple-darwin", "x86_64-apple-darwin"]);
  // What one processor compiled is of no use to the other.
  expect(workflow("rust").match(/rust-\$\{\{ runner\.os \}\}-\$\{\{ runner\.arch \}\}-/g)).toHaveLength(2);
});

test("the page is built for the WebKit of the oldest macOS that can install the app", () => {
  const { bundle } = read("src-tauri/tauri.macos.conf.json");
  // Safari 16.4 came with macOS 13.3. Without a signature, Apple silicon says that the app is damaged.
  expect(bundle.macOS).toEqual({ minimumSystemVersion: "13.3", signingIdentity: "-" });
  expect(readFileSync("vite.config.ts", "utf8")).toContain('target: ["chrome120", "safari16.4"]');
});

test("every file that holds the version says the same one", () => {
  const { version } = read("package.json");
  const lock = read("package-lock.json");
  const crate = (path: string) =>
    /^name = "agentdock"\nversion = "([^"]+)"$/m.exec(readFileSync(path, "utf8"))?.[1];
  expect([lock.version, lock.packages[""].version]).toEqual([version, version]);
  expect([crate("src-tauri/Cargo.toml"), crate("src-tauri/Cargo.lock")]).toEqual([version, version]);
});
