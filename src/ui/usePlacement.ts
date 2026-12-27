import { useEffect, useState } from "react";
import { PLACES, type Position, placeName } from "../domain/position";
import { inApp, onAppEvent } from "../platform";

interface Placement {
  /** The panel grows upward from the bar. */
  up: boolean;
  /** Where the bar is along the panel: 0 at its left edge, 1 at its right edge. */
  pivot: number;
  /** Hidden while the bar changes place inside its window, which would show it at the wrong place for a frame. */
  shown: boolean;
}

/** In a browser there is no screen to be placed on: the dock only opens in the right direction. */
export function previewPlacement(position: Position | null, dev: boolean): Placement {
  const { anchor, align } = PLACES[placeName(position, dev)];
  return { up: anchor === "bottom", pivot: align === "left" ? 0 : 1, shown: true };
}

/** Where the dock is in its window. Only Rust knows, because it depends on the screen. */
export function usePlacement(position: Position | null, dev: boolean) {
  const [placement, setPlacement] = useState<Placement>({ up: true, pivot: 1, shown: false });
  useEffect(
    () =>
      onAppEvent<Placement>("dock:placed", ({ up, pivot, shown }) =>
        // Rust repeats it with every check of the screen.
        setPlacement((old) =>
          old.up === up && old.pivot === pivot && old.shown === shown ? old : { up, pivot, shown },
        ),
      ),
    [],
  );
  return inApp ? placement : previewPlacement(position, dev);
}
