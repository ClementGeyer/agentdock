import type { ReactNode } from "react";

/** The states of a project or of the whole team. The colors are part of the drawings. */
const status =
  (children: ReactNode) =>
  ({ size = 16 }: { size?: number }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      shapeRendering="geometricPrecision"
    >
      {children}
    </svg>
  );

/** A compact diamond with an exclamation mark. No rings: they read as a recording light. */
export const NeedsInputIcon = status(
  <g className="status-pulse">
    <path
      d="M8 3.4 12.6 8 8 12.6 3.4 8Z"
      fill="#F87171"
      fillOpacity="0.12"
      stroke="#F87171"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <path d="M8 5.75v2.15" stroke="#F87171" strokeWidth="1.25" strokeLinecap="round" />
    <circle cx="8" cy="9.75" r="0.7" fill="#F87171" />
  </g>,
);

/** Three slanted bars. */
export const WorkingIcon = status(
  <g className="status-breathe">
    <path d="M2.5 11.5 5 4.5h2.2L4.7 11.5Z" fill="#D0D7E3" />
    <path d="M6.9 11.5 9.4 4.5h2.2l-2.5 7Z" fill="#FBBF24" />
    <path d="M11.3 11.5 13.8 4.5H16l-2.5 7Z" fill="#FBBF24" transform="translate(-1.2 0)" />
  </g>,
);

/** The dashed ring of a task in review, centered on (8, 8), in the blue of `--review`. */
export const ReviewIcon = status(
  <circle
    cx="8"
    cy="8"
    r="4.5"
    stroke="#74A9F7"
    strokeWidth="1.7"
    strokeLinecap="round"
    pathLength="24"
    strokeDasharray="1.6 1.4"
  />,
);

/** The three lines of a task in queue, moved to the middle of 16 px, in the grey of `--queued`. */
export const QueuedIcon = status(
  <path d="M3.5 4.5h9M3.5 8h9M3.5 11.5h5" stroke="#8A929C" strokeWidth="1.7" strokeLinecap="round" />,
);

/** A dot with a soft halo. */
export const DoneIcon = status(
  <>
    <circle cx="8" cy="8" r="5.5" fill="#4ADE80" fillOpacity="0.14" />
    <circle cx="8" cy="8" r="2.75" fill="#9BE8BC" />
  </>,
);

/** A plump crescent moon. No ring around it and no thin arc: at 14 px they read as a spinner. */
export const AsleepIcon = status(
  <path d="M7.65 2.80A5.70 5.70 0 1 0 13.19 8.84A4.20 4.20 0 0 1 7.65 2.80Z" fill="#D0D7E3" />,
);
