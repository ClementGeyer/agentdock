// The last step of `npm run tauri:build:dev`: puts the installer it just built where it is easy to find.
import { copyFileSync, existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const NSIS = { name: "NSIS", folder: "nsis", end: ".exe", target: "agentdock-Dev-setup.exe" };
const DMG = { name: "DMG", folder: "dmg", end: ".dmg", target: "agentdock-Dev.dmg" };

/** Copies the newest installer built in the repo at `root` to its top folder, over the one of an earlier build. */
export function copyDevInstaller(root, system = process.platform) {
  const kind = system === "darwin" ? DMG : NSIS;
  const folder = resolve(root, "src-tauri/target/release/bundle", kind.folder);
  if (!existsSync(folder)) throw new Error(`${kind.name} folder not found: ${folder}`);

  const [newest] = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(kind.end))
    .map(({ name }) => ({ name, time: statSync(join(folder, name)).mtimeMs }))
    // At the same time, the last name wins, so that the answer never depends on the order of the folder.
    .sort((a, b) => b.time - a.time || (a.name < b.name ? 1 : -1));
  if (!newest) throw new Error(`No ${kind.end} installer in ${folder}`);

  const target = resolve(root, kind.target);
  copyFileSync(join(folder, newest.name), target);
  return { source: newest.name, target };
}

// Only when Node runs this file, not when a test imports it. Node follows links to find
// `import.meta.filename` but not `argv[1]`: without `realpathSync`, a linked repo would copy nothing.
if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  try {
    const { source, target } = copyDevInstaller(resolve(import.meta.dirname, ".."));
    console.log(`Copied dev installer: ${target} (from ${source})`);
  } catch (error) {
    console.error(`Could not copy the dev installer. ${error.message}`);
    process.exitCode = 1;
  }
}
