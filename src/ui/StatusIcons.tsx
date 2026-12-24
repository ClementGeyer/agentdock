import type { ReactNode } from "react";

/** The four states of a project or of the whole team. The colors are part of the drawings. */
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

/** A beacon. */
export const NeedsInputIcon = status(
  <>
    <circle
      className="status-pulse"
      cx="8"
      cy="8"
      r="6.25"
      stroke="#F87171"
      strokeWidth="1"
      strokeOpacity="0.45"
    />
    <circle cx="8" cy="8" r="4.25" stroke="#F87171" strokeWidth="1" strokeOpacity="0.8" />
    <circle cx="8" cy="8" r="2" fill="#F87171" />
  </>,
);

/** Three slanted bars. */
export const WorkingIcon = status(
  <g className="status-breathe">
    <path d="M2.5 11.5 5 4.5h2.2L4.7 11.5Z" fill="#A1A7B3" fillOpacity="0.55" />
    <path d="M6.9 11.5 9.4 4.5h2.2l-2.5 7Z" fill="#FBBF24" />
    <path d="M11.3 11.5 13.8 4.5H16l-2.5 7Z" fill="#FBBF24" fillOpacity="0.7" transform="translate(-1.2 0)" />
  </g>,
);

/** A dot with a soft halo. */
export const DoneIcon = status(
  <>
    <circle cx="8" cy="8" r="5.5" fill="#4ADE80" fillOpacity="0.14" />
    <circle cx="8" cy="8" r="2.75" fill="#9BE8BC" />
  </>,
);

/** A slim crescent with a faint halo. */
export const AsleepIcon = status(
  <>
    <circle cx="8" cy="8" r="5.5" fill="#A1A7B3" fillOpacity="0.09" />
    <path
      d="M7.05 4.53A3.6 3.6 0 1 0 10.62 10.47A3.5 3.5 0 0 1 7.05 4.53Z"
      fill="#C8CDD6"
      fillOpacity="0.86"
    />
  </>,
);
