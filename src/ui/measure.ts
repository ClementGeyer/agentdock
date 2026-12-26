import type { DockLayout } from "../platform";
import type { Settings } from "../state/settings";

/** The tallest panel, outline included, as in `dock.rs`. */
export const PANEL_MAX_HEIGHT = 760;
/** Lower than any real page: the header and a single asleep project already take more. */
export const PANEL_MIN_HEIGHT = 120;

interface Size {
  offsetWidth: number;
  offsetHeight: number;
}

interface Sizes {
  bar: Size;
  panel: Size;
  /** What the outline adds to a width or a height. The sizes of the bar and the panel leave it out. */
  border: number;
}

interface State {
  settings: Settings;
  open: boolean;
  /** On a page that keeps the height of the one before it. */
  locked: boolean;
  /** The last height of the panel. Null before the first measure. */
  last: number | null;
}

/** The sizes the page draws, and the ones Rust needs to follow the pointer, from what is really on screen. The panel is
    always as tall as its content. Only a locked page changes that, never the pin or a taller moment before. */
export function measure({ bar, panel, border }: Sizes, { settings, open, locked, last }: State) {
  // Even, like the panel: at 150%, an odd width would end on half a pixel.
  const barWidth = 2 * Math.ceil(bar.offsetWidth / 2);
  const barHeight = bar.offsetHeight;
  const content = Math.min(
    Math.max(panel.offsetHeight, PANEL_MIN_HEIGHT - border),
    PANEL_MAX_HEIGHT - border,
  );
  // Not measured on a locked page: a window that is smaller for a moment would shrink it for good.
  const panelHeight = locked ? (last ?? content) : content;
  const css = {
    "--bar-width": `${barWidth}px`,
    "--bar-height": `${barHeight}px`,
    "--panel-height": `${panelHeight}px`,
    "--locked-height": `${panelHeight}px`,
  };
  const layout: DockLayout = {
    screen: settings.screen,
    position: settings.position,
    open,
    barWidth: barWidth + border,
    barHeight: barHeight + border,
    panelWidth: panel.offsetWidth + border,
    panelHeight: panelHeight + border,
  };
  return { panelHeight, css, layout };
}
