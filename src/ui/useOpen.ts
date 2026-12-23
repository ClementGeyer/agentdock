import { useEffect, useState } from "react";
import { inApp, onAppEvent } from "../platform";

/** Long enough to ignore a pointer that only passes by. */
const OPEN_AFTER = 120;
const CLOSE_AFTER = 320;

/** The dock is open while the pointer is on it, or while it is pinned. */
export function useOpen(pinned: boolean, unpin: () => void) {
  const [inside, setInside] = useState(false);
  const [open, setOpen] = useState(pinned);

  useEffect(() => onAppEvent<boolean>("dock:pointer", setInside), []);

  useEffect(() => {
    const wanted = pinned || inside;
    const timer = setTimeout(() => setOpen(wanted), pinned ? 0 : wanted ? OPEN_AFTER : CLOSE_AFTER);
    return () => clearTimeout(timer);
  }, [pinned, inside]);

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
  const hover = inApp ? {} : { onMouseEnter: () => setInside(true), onMouseLeave: () => setInside(false) };
  return { open, hover };
}
