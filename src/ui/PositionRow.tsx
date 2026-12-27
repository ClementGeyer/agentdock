import type { KeyboardEvent } from "react";
import { cornerToward, PLACES, type PlaceName, placeName } from "../domain/position";
import type { Settings } from "../state/settings";

const NAMES: Record<PlaceName, string> = {
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};
const CORNERS = Object.keys(PLACES) as PlaceName[];

interface Props {
  position: Settings["position"];
  /** The dev build has its own default corner. */
  dev: boolean;
  update: (change: Partial<Settings>) => void;
}

/** Where the bar goes, on a miniature of the screen: each quarter of it is one corner. */
export function PositionRow({ position, dev, update }: Props) {
  const current = placeName(position, dev);
  const choose = (corner: PlaceName) => update({ position: PLACES[corner] });

  // On their own, the arrows would follow the order of the radios, and Up could lead to the left.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const next = cornerToward(e.key, current);
    if (!next) return;
    e.preventDefault();
    if (next === current) return;
    e.currentTarget.querySelector<HTMLInputElement>(`[value="${next}"]`)?.focus();
    choose(next);
  };

  return (
    <div className="setting setting-position">
      <span aria-hidden="true">
        Position
        <small>{NAMES[current]}</small>
      </span>
      <div className="corners" role="radiogroup" aria-label="Position" onKeyDown={onKeyDown}>
        {CORNERS.map((corner) => (
          <input
            key={corner}
            type="radio"
            name="position"
            value={corner}
            aria-label={NAMES[corner]}
            checked={corner === current}
            onChange={() => choose(corner)}
          />
        ))}
      </div>
    </div>
  );
}
