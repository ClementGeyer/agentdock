import { useEffect, useState } from "react";
import { inApp, onAppEvent } from "../platform";

/** Long enough to ignore a pointer that only passes by. */
const OPEN_AFTER = 60;
const CLOSE_AFTER = 220;

export function delay(wanted: boolean, pinned: boolean) {
  if (pinned) return 0;
  return wanted ? OPEN_AFTER : CLOSE_AFTER;
}

/** The dock is open while the pointer is on it, or while it is pinned. */
export function useOpen(pinned: boolean, unpin: () => void) {
  const [inside, setInside] = useState(false);
  const [open, setOpen] = useState(pinned);
  const wanted = pinned || inside;

  useEffect(() => onAppEvent<boolean>("dock:pointer", setInside), []);

  useEffect(() => {
    const timer = setTimeout(() => setOpen(wanted), delay(wanted, pinned));
    return () => clearTimeout(timer);
  }, [pinned, wanted]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      unpin();
      setInside(false);
      setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [unpin]);

  // In a browser there is no Rust to follow the pointer.
  const handlers = inApp ? {} : { onMouseEnter: () => setInside(true), onMouseLeave: () => setInside(false) };
  return { open, handlers };
}
