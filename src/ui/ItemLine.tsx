import type { Item, Project } from "../domain/model";
import { openLink } from "../platform";
import { Glyph } from "./Marks";
import { agentName, elapsed, fullTitle, lastWorkLabel, reference, trackFill, trackStep } from "./words";

const STEPS = ["queued", "coding", "review", "merged"];

// A click opens the most useful page: the run that failed or waits for a runner, else the PR once it exists, the issue before.
const open = (item: Item) => () => {
  const brokenRun = item.stage === "attention" ? item.runUrl : null;
  return openLink(brokenRun ?? item.pull?.url ?? item.url);
};

const glyphOf = (item: Item) => {
  if (item.stage === "attention") return item.broken ? "broken" : "answer";
  return item.stage === "review" ? "review" : "coding";
};

interface Props {
  item: Item;
  now: number;
}

/** Work under way. Always in full, however many tasks run: the list scrolls when they do not all fit. */
export function ActiveLine({ item, now }: Props) {
  const fill = trackFill(item);
  const step = trackStep(item);
  const what = item.progress?.current ?? item.detail;
  const ref = <span className="item-ref">{reference(item)}</span>;
  // What Clément has to read needs the whole width of its row, so the reference goes next to the time.
  const wide = item.stage === "attention";
  return (
    <button
      type="button"
      className="item"
      data-stage={item.stage}
      data-under={item.agent ? true : undefined}
      title={fullTitle(item)}
      onClick={open(item)}
    >
      <Glyph kind={glyphOf(item)} />
      <span className="row">
        <span className="item-title">{item.title}</span>
        <span className="item-side">
          {wide && ref}
          <span className="item-time">{elapsed(item.since, now, item.stage === "coding")}</span>
        </span>
      </span>
      <span className="row">
        <span className="item-status">
          <strong>{item.status}</strong>
          {what && <span className="item-detail">{what}</span>}
        </span>
        {!wide && (
          <span className="item-side">
            {item.progress && (
              <span className="item-steps">{`${item.progress.done}/${item.progress.total}`}</span>
            )}
            {ref}
          </span>
        )}
      </span>
      <span className="track" aria-hidden="true">
        {STEPS.map((name, i) => (
          <span key={name} data-current={i === step || undefined}>
            <i style={{ transform: `scaleX(${fill[i]})` }} />
          </span>
        ))}
      </span>
      {/* Under the track, so that the current step has the width of its row. */}
      {item.agent && <span className="item-model">{agentName(item.agent)}</span>}
    </button>
  );
}

export function QueuedLine({ item }: { item: Item }) {
  return (
    <button type="button" className="item item-queued" title={fullTitle(item)} onClick={open(item)}>
      <span className="row">
        <span className="item-title">{item.title}</span>
        <span className="item-ref">{reference(item)}</span>
      </span>
    </button>
  );
}

/** Finished work: a check, and less weight than what is still moving. */
export function DoneLine({ item, now }: Props) {
  return (
    <button
      type="button"
      className="item item-done"
      data-stage="merged"
      title={fullTitle(item)}
      onClick={open(item)}
    >
      <Glyph kind="done" />
      <span className="row">
        <span className="item-title">{item.title}</span>
        <span className="item-time">{elapsed(item.since, now)}</span>
      </span>
      <span className="item-status">
        {reference(item)} <strong>{item.status}</strong> {item.detail}
        {item.agent && <span className="item-detail">{agentName(item.agent)}</span>}
      </span>
    </button>
  );
}

/** The time since the last real work, on the band of every project: nothing to open. */
export function DoneToday({ project, now }: { project: Project; now: number }) {
  return <p className="done-today">{lastWorkLabel(project.lastWorkAt, now)}</p>;
}
