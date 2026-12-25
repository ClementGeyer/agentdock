import type { Item } from "../domain/model";
import { openLink } from "../platform";
import { Glyph } from "./Marks";
import { agentName, elapsed, fullTitle, reference, trackFill, trackStep } from "./words";

const STEPS = ["queued", "coding", "review", "merged"];

// A click opens the most useful page: the PR once it exists, the issue before.
const open = (item: Item) => () => openLink(item.pull?.url ?? item.url);

const glyphOf = (item: Item) => {
  if (item.stage === "attention") return item.broken ? "broken" : "answer";
  return item.stage === "review" ? "review" : "coding";
};

interface Props {
  item: Item;
  now: number;
}

/** Work under way. The compact form keeps one row, for when many tasks run at once. */
export function ActiveLine({ item, now, compact }: Props & { compact: boolean }) {
  const fill = trackFill(item);
  const step = trackStep(item);
  // One row leaves the numbers no place of their own, and a reason needs the whole width.
  const beside = compact || item.stage === "attention";
  // On a full line, the AI and its model go under the track, so the current step has the width of its row.
  const under = beside ? null : item.agent;
  const what = item.progress?.current ?? item.detail;
  const state = [item.status, what].filter(Boolean).join(" · ");
  const time = <span className="item-time">{elapsed(item.since, now, item.stage === "coding")}</span>;
  const steps = item.progress && (
    <span className="item-steps">{`${item.progress.done}/${item.progress.total}`}</span>
  );
  return (
    <button
      type="button"
      className="item"
      data-stage={item.stage}
      data-compact={compact || undefined}
      data-under={under ? true : undefined}
      title={compact ? `${fullTitle(item)}\n${state}\n${reference(item)}` : fullTitle(item)}
      onClick={open(item)}
    >
      <Glyph kind={glyphOf(item)} />
      <span className="row">
        <span className="item-title">{item.title}</span>
        {compact && <span className="sr-only">{state}</span>}
        <span className="item-side">
          {beside && item.agent && <span className="item-agent">{item.agent.name}</span>}
          {compact && steps}
          {beside && !compact && <span className="item-ref">{reference(item)}</span>}
          {time}
        </span>
      </span>
      {!compact && (
        <span className="row">
          <span className="item-status">
            <strong>{item.status}</strong>
            {what && <span className="item-detail">{what}</span>}
          </span>
          {!beside && (
            <span className="item-side">
              {steps}
              <span className="item-ref">{reference(item)}</span>
            </span>
          )}
        </span>
      )}
      <span className="track" aria-hidden="true">
        {STEPS.map((name, i) => (
          <span key={name} data-current={i === step || undefined}>
            <i style={{ transform: `scaleX(${fill[i]})` }} />
          </span>
        ))}
      </span>
      {under && <span className="item-model">{agentName(under)}</span>}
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
