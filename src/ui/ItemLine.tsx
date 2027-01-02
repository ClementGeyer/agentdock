import type { HandCommits, Item, Project } from "../domain/model";
import { openLink } from "../platform";
import { LIVE_LOOK } from "./liveLook";
import { Glyph, type GlyphKind } from "./Marks";
import {
  desktopWords,
  fullLine,
  fullTitle,
  handCommitsLabel,
  lastWorkLabel,
  overlapLabel,
  workLabel,
} from "./words";

// A click opens the most useful page: the run of a stuck task, else the PR once it exists, the issue before. For a live
// agent, it is its own page in the cloud, or the repo.
const open = (item: Item) => () => {
  const stuckRun = item.stuck ? item.runUrl : null;
  return openLink(stuckRun ?? item.pull?.url ?? item.url);
};

const glyphOf = (item: Item): GlyphKind => {
  if (item.live) return LIVE_LOOK[item.live.state].mark;
  if (item.stage === "merged") return "done";
  if (item.pushed) return "commits";
  return item.stage === "review" ? "review" : "coding";
};

/** A task on two rows, the same for every kind of work: its title and where it is, then who, with which AI and what is
    happening. Finished work only has less weight. */
export function ItemLine({ item, now }: { item: Item; now: number }) {
  const d = item.desktop;
  const words = d && desktopWords(d, item.pullTitle);
  const overlap = !d && overlapLabel(item);
  return (
    <button
      type="button"
      className={item.stage === "merged" ? "item item-done" : "item"}
      data-stage={item.stage}
      title={fullLine(item, now)}
      onClick={open(item)}
    >
      <Glyph
        kind={glyphOf(item)}
        dim={d ? LIVE_LOOK[d.state].dim : item.live ? LIVE_LOOK[item.live.state].dim : item.stuck}
      />
      <span className="row1">
        <span className="item-title">{d?.title ?? item.title}</span>
        <span className="item-right">{d?.model ?? item.ref}</span>
      </span>
      <span className="row2">
        <span className="row2-work">
          {words ? (
            <>
              {words.state} ·{" "}
              {d?.changes ? (
                <>
                  <span className="added">+{d.changes.additions}</span>{" "}
                  <span className="removed">−{d.changes.deletions}</span>
                </>
              ) : (
                words.delta
              )}
              {words.tail}
            </>
          ) : (
            workLabel(item, now)
          )}
        </span>
        {overlap && <span className="row2-overlap">{` · ${overlap}`}</span>}
      </span>
    </button>
  );
}

/** A task in the queue has nothing to say yet: one row is enough. */
export function QueuedLine({ item }: { item: Item }) {
  return (
    <button type="button" className="item item-queued" title={fullTitle(item)} onClick={open(item)}>
      <span className="row1">
        <span className="item-title">{item.title}</span>
        <span className="item-right">{item.ref}</span>
      </span>
    </button>
  );
}

/** What a person pushed by hand, under all the tasks. It is no task: nothing to open, and no mark. */
export function QuietFooter({ commits, now }: { commits: HandCommits; now: number }) {
  return (
    <p className="quiet-footer">
      <span>{handCommitsLabel(commits)}</span>
      <span>{lastWorkLabel(commits.since, now)}</span>
    </p>
  );
}

/** The time since the last real work, on the band of every project. */
export function DoneToday({ project, now }: { project: Project; now: number }) {
  return <p className="done-today">{lastWorkLabel(project.lastWorkAt, now)}</p>;
}
