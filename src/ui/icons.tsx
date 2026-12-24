import type { ReactNode } from "react";

const icon = (children: ReactNode) => () => (
  <svg
    viewBox="0 0 16 16"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const PinIcon = icon(<path d="M6 2.5h4l-.6 4 2.1 2.3H4.5l2.1-2.3L6 2.5ZM8 8.8v4.7" />);
export const LockIcon = icon(
  <>
    <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
    <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
  </>,
);
export const UnlockIcon = icon(
  <>
    <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
    <path d="M5.5 7V5a2.5 2.5 0 0 1 4.9-.7" />
  </>,
);
export const SettingsIcon = icon(
  <>
    <path d="M2.5 5h5M11.5 5h2M2.5 11h2M8.5 11h5" />
    <circle cx="9.5" cy="5" r="1.8" />
    <circle cx="6.5" cy="11" r="1.8" />
  </>,
);
export const BackIcon = icon(<path d="M9.5 3.5 5 8l4.5 4.5" />);
export const ChevronIcon = icon(<path d="m4.5 6.5 3.5 3.5 3.5-3.5" />);
export const NextIcon = icon(<path d="M6.5 3.5 11 8l-4.5 4.5" />);
export const CrayonIcon = icon(
  <path d="m3 13 .7-3.1 6.9-6.9a1.4 1.4 0 0 1 2 0l.4.4a1.4 1.4 0 0 1 0 2l-6.9 6.9L3 13ZM9.4 4.2l2.4 2.4" />,
);
