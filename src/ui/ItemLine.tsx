import type { Item } from "../domain/model";
import { openLink } from "../platform";
import { agentName, elapsed, fullTitle, reference, trackFill, trackStep } from "./words";

const STEPS = ["queued", "coding", "review", "merged"];

export function ItemLine({ item, now }: { item: Item; now: number }) {
  const coding = item.stage === "coding";
  const current = item.progress?.current;
  const fill = trackFill(item);
  const step = trackStep(item);
  // The most useful page for its state: the PR once it exists, the issue before.
  const target = item.pull?.url ?? item.url;
  if (item.stage === "queued") {
    return (
      <button type="button" className="item item-queued" data-stage="queued" onClick={() => openLink(target)}>
        <span className="row">
          <span className="item-title">{item.title}</span>
          <span className="item-ref">
            {item.status === "Next" ? "next " : "queued "}
            {reference(item)}
          </span>
        </span>
      </button>
    );
  }
  if (item.stage === "merged") {
    return (
      <button
        type="button"
        className="item item-done"
        data-stage="merged"
        title={fullTitle(item)}
        onClick={() => openLink(target)}
      >
        <span className="row">
          <span className="item-title">{item.title}</span>
          <span className="item-time">{elapsed(item.since, now)}</span>
        </span>
        <span className="row">
          <span className="item-status">
            {reference(item)} <strong>{item.status}</strong> {item.detail}
            {item.agent && <span className="item-detail">{agentName(item.agent)}</span>}
          </span>
        </span>
      </button>
    );
  }
  const what = current ?? item.detail;
  return (
    <button
      type="button"
      className="item"
      data-stage={item.stage}
      title={fullTitle(item)}
      onClick={() => openLink(target)}
    >
      <span className="row">
        <span className="item-title">{item.title}</span>
        <span className="item-time">{elapsed(item.since, now, coding)}</span>
      </span>
      <span className="row">
        <span className="item-status">
          <strong>{item.status}</strong>
          {what && <span className="item-detail">{what}</span>}
        </span>
        {item.progress && (
          <span className="item-steps">{`${item.progress.done}/${item.progress.total}`}</span>
        )}
      </span>
      <span className="row">
        <span className="item-agent">{item.agent ? agentName(item.agent) : ""}</span>
        <span className="item-ref">{reference(item)}</span>
      </span>
      <span className="track" aria-hidden="true">
        {STEPS.map((name, i) => (
          <span key={name} data-current={i === step || undefined}>
            <i style={{ transform: `scaleX(${fill[i]})` }} />
          </span>
        ))}
      </span>
    </button>
  );
}
