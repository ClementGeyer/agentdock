import {
  type ButtonHTMLAttributes,
  cloneElement,
  type ReactElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/** Between the icon and its pill, as in `.tip` in styles.css. */
const GAP = 6;
/** The left padding of the header. */
const PADDING = 16;

/** Whether a pill fits between the left padding of the panel and its icon. */
export const fitsLeft = (iconLeft: number, pillWidth: number) => iconLeft - GAP - pillWidth >= PADDING;

/** The words of one icon button, in a pill drawn inside the panel: the edge of the window would cut a native one.
    styles.css shows it while the pointer or the keyboard is on the button. */
export function Tooltip(props: {
  label: string;
  children: ReactElement<ButtonHTMLAttributes<HTMLButtonElement>>;
}) {
  const id = useId();
  const tip = useRef<HTMLSpanElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const [below, setBelow] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  // After every render: the words change with the pin, and the icon moves between the views.
  useLayoutEffect(() => {
    if (tip.current && pill.current) setBelow(!fitsLeft(tip.current.offsetLeft, pill.current.offsetWidth));
  });

  // On the window, because the pointer can show the pill while the keyboard is elsewhere. Escape still closes the dock.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDismissed(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const button = cloneElement(props.children, {
    "aria-describedby": id,
    onPointerEnter: () => setDismissed(false),
    onFocus: () => setDismissed(false),
  });
  return (
    <span className="tip" ref={tip} data-below={below || undefined} data-dismissed={dismissed || undefined}>
      {button}
      <span role="tooltip" id={id} ref={pill}>
        {props.label}
      </span>
    </span>
  );
}
