// What the release workflows do with the installers, for every platform of `.github/platforms.json`.
//   node scripts/release.mjs collect <platform> <folder>       after a build: takes its files out of the bundles
//   node scripts/release.mjs latest <folder> <version> <tag>   before a release: writes latest.json for the updater
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const readPlatforms = (root) =>
  JSON.parse(readFileSync(join(root, ".github", "platforms.json"), "utf8"));

/** GitHub replaces the spaces of a file name with dots, and latest.json has to say the same name. */
const published = (name) => name.replaceAll(" ", ".");
const ending = (pattern) => basename(pattern).replace("*", "");

/** The one file of a folder with this ending. Two would mean that one is from an earlier build. */
function only(folder, end, what) {
  const found = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(end)) : [];
  if (found.length !== 1) {
    throw new Error(`Expected one ${what} *${end} in ${folder}, found ${found.length}`);
  }
  return found[0];
}

/** Copies the installer of a platform, its update and, when the build is signed, the signature of that update. */
export function collect(root, platform, out) {
  mkdirSync(out, { recursive: true });
  const names = new Set();
  const copy = (folder, name) => {
    copyFileSync(join(folder, name), join(out, published(name)));
    names.add(published(name));
  };
  const find = (pattern) => {
    const folder = join(root, platform.bundle, dirname(pattern));
    return { folder, name: only(folder, ending(pattern), platform.name) };
  };
  const installer = find(platform.installer);
  copy(installer.folder, installer.name);
  // A build without the key has no update to publish: on macOS, not even the file.
  const folder = join(root, platform.bundle, dirname(platform.update));
  const signature = `${ending(platform.update)}.sig`;
  const signed = existsSync(folder) && readdirSync(folder).some((name) => name.endsWith(signature));
  if (signed) {
    const update = find(platform.update);
    copy(update.folder, update.name);
    copy(update.folder, `${update.name}.sig`);
  }
  return [...names];
}

/** What the updater of every installed app reads. Fails when a platform is missing, so that no port is left behind. */
export function latestJson({ platforms, folder, version, tag, repo, date }) {
  const entries = platforms.flatMap((platform) => {
    const name = only(folder, ending(platform.update), platform.name);
    const signature = readFileSync(join(folder, `${name}.sig`), "utf8").trim();
    const url = `https://github.com/${repo}/releases/download/${tag}/${name}`;
    return platform.updaterKeys.map((key) => [key, { signature, url }]);
  });
  return { version, notes: "", pub_date: date, platforms: Object.fromEntries(entries) };
}

// Ignore documentation, tests, fixtures and automation that cannot change the shipped app.
export function affectsApp(path) {
  if (/\.(test|spec)\.[^.]+$|\.md$|^src-tauri\/fixtures\//.test(path)) return false;
  return /^(src\/|src-tauri\/|assets\/|public\/|index\.html$|package(-lock)?\.json$|tsconfig.*\.json$|vite\.config\.ts$|\.nvmrc$|\.github\/platforms\.json$)/.test(
    path,
  );
}

export function nextDevVersion(source, published) {
  const parse = (value) => {
    if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error(`Invalid version: ${value}`);
    return value.split(".").map(Number);
  };
  const [major, minor, patch] = parse(source);
  const [a, b, c] = parse(published);
  if (major > a || (major === a && (minor > b || (minor === b && patch > c)))) return source;
  return `${a}.${b}.${c + 1}`;
}

function main([command, ...args]) {
  const root = resolve(import.meta.dirname, "..");
  if (command === "changed") return readFileSync(0, "utf8").split("\n").some(affectsApp);
  if (command === "next") {
    const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    return nextDevVersion(version, args[0]);
  }
  const platforms = readPlatforms(root);
  if (command === "collect") {
    const [name, out] = args;
    const platform = platforms.find((p) => p.name === name);
    if (!platform) throw new Error(`${name} is not in .github/platforms.json`);
    return collect(root, platform, out).join("\n");
  }
  if (command === "latest") {
    const [folder, version, tag] = args;
    const repo = process.env.GITHUB_REPOSITORY;
    const latest = latestJson({ platforms, folder, version, tag, repo, date: new Date().toISOString() });
    writeFileSync(join(folder, "latest.json"), `${JSON.stringify(latest, null, 2)}\n`);
    return `latest.json: ${Object.keys(latest.platforms).join(", ")}`;
  }
  throw new Error(`Unknown command: ${command}`);
}

// Only when Node runs this file, not when a test imports it.
if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  try {
    console.log(main(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
