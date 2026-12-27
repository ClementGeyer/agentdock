// The last step of `npm run tauri:build:dev`: puts the installer it just built where it is easy to find.
import { copyFileSync, existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/** Copies the newest installer built in the repo at `root` to its top folder, over the one of an earlier build. */
export function copyDevInstaller(root) {
  const folder = resolve(root, "src-tauri/target/release/bundle/nsis");
  if (!existsSync(folder)) throw new Error(`NSIS folder not found: ${folder}`);

  const [newest] = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".exe"))
    .map(({ name }) => ({ name, time: statSync(join(folder, name)).mtimeMs }))
    // At the same time, the last name wins, so that the answer never depends on the order of the folder.
    .sort((a, b) => b.time - a.time || (a.name < b.name ? 1 : -1));
  if (!newest) throw new Error(`No .exe installer in ${folder}`);

  const target = resolve(root, "agentdock-Dev-setup.exe");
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
