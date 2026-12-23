import type { FeedEvent } from "../domain/model";
import { openLink } from "../platform";
import { elapsed } from "./words";

export function Feed({ events, now }: { events: FeedEvent[]; now: number }) {
  if (events.length === 0) {
    return <p className="empty">Nothing has happened yet in the followed projects.</p>;
  }
  return (
    <ol className="feed">
      {events.map((e) => (
        <li key={e.id}>
          <button
            type="button"
            className="event"
            data-kind={e.kind}
            title={e.title}
            onClick={() => openLink(e.url)}
          >
            <span className="event-text">{e.text}</span>
            <span className="item-time">{elapsed(e.at, now)}</span>
            <span className="event-title">
              {e.repo.split("/")[1]} · {e.title}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}
