import type { RawPull, RepoData } from "../github/types";
import { accountKey } from "./agent";
import { nameInside } from "./attribution";
import { isActive } from "./fold";
import type { Item } from "./model";
import { workBranches } from "./sessions";

/** Two people whose work under way touches the same file of a repo. */

/** Is a pull request the one of a branch where everybody pushes, like `debug` into `main`? */
export const isSharedBranch = (pull: RawPull, data: RepoData) =>
  pull.headRepository?.nameWithOwner === data.repo && workBranches(data).includes(pull.headRefName);

/** The files of a pull request. None for a branch where everybody pushes, like `debug` into `main`: it has those of all. */
export function pullFiles(pull: RawPull, data: RepoData): string[] {
  if (isSharedBranch(pull, data)) return [];
  return (pull.files?.nodes ?? []).map((f) => f.path);
}

/** Only when GitHub names both of them. */
const areTwoPeople = ({ person: a }: Item, { person: b }: Item) =>
  Boolean(a && b && accountKey(a.login) !== accountKey(b.login));

/** A pull request that closes two issues is on both of their lines. Two sessions have none, which is not the same one. */
const isSamePull = ({ pull: a }: Item, { pull: b }: Item) => Boolean(a && b && a.number === b.number);

const shareFile = ({ files: a }: Item, { files: b }: Item) =>
  a !== undefined && b !== undefined && [...a].some((path) => b.has(path));

/** Is there a session beside the changes of someone else? Only then are the files of its commits worth a request. */
export const canOverlap = (items: Item[]) =>
  items.some(
    (item) =>
      item.pushed &&
      items.some((other) => isActive(other) && (other.pull || other.pushed) && areTwoPeople(item, other)),
  );

/** Names on each line who else touches one of its files. With several people, the first one in the order of the lines. */
export function withOverlaps(items: Item[]): Item[] {
  const active = items.filter(isActive);
  return items.map((item) => {
    if (!isActive(item)) return item;
    const other = active.find((o) => !isSamePull(item, o) && areTwoPeople(item, o) && shareFile(item, o));
    return other?.person ? { ...item, overlapWith: nameInside(other.person) } : item;
  });
}
