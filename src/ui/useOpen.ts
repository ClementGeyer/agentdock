import { useCallback, useEffect, useRef, useState } from "react";
import { inApp, onAppEvent } from "../platform";

/** Long enough to ignore a pointer that only passes by. */
const OPEN_AFTER = 60;
const CLOSE_AFTER = 220;
/** A pointer that is out this soon after the panel got shorter has not moved: the edge of the panel has. */
const SHRINK_NOTICED = 250;
/** Then it needs the time to come back. */
const CLOSE_AFTER_SHRINK = 1000;

/** `sinceShrink` is how long ago the panel got shorter, in milliseconds. */
export function delay(wanted: boolean, pinned: boolean, sinceShrink = Number.POSITIVE_INFINITY) {
  if (pinned) return 0;
  if (wanted) return OPEN_AFTER;
  return sinceShrink < SHRINK_NOTICED ? CLOSE_AFTER_SHRINK : CLOSE_AFTER;
}

const isTextField = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement ||
  (target instanceof HTMLInputElement && ["search", "password"].includes(target.type));

/** The dock is open while the pointer is on it, while Clément types in a search field, a message or a key, or while it is
    pinned. Call `onShrink` when the panel gets shorter. */
export function useOpen(pinned: boolean, unpin: () => void) {
  const [inside, setInside] = useState(false);
  const [typing, setTyping] = useState(false);
  const [open, setOpen] = useState(pinned);
  const shrunkAt = useRef(Number.NEGATIVE_INFINITY);
  const wanted = pinned || inside || typing;

  useEffect(() => onAppEvent<boolean>("dock:pointer", setInside), []);

  useEffect(() => {
    const wait = delay(wanted, pinned, performance.now() - shrunkAt.current);
    const timer = setTimeout(() => setOpen(wanted), wait);
    return () => clearTimeout(timer);
  }, [pinned, wanted]);

  // A search makes the list shorter, so the panel can leave the pointer outside in the middle of a word. A message takes
  // a while to write, and the pointer moves away meanwhile.
  useEffect(() => {
    const onFocus = (e: FocusEvent) => setTyping(e.type === "focusin" && isTextField(e.target));
    window.addEventListener("focusin", onFocus);
    window.addEventListener("focusout", onFocus);
    return () => {
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("focusout", onFocus);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      unpin();
      setInside(false);
      setTyping(false);
      setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [unpin]);

  const onShrink = useCallback(() => {
    shrunkAt.current = performance.now();
  }, []);

  // In a browser there is no Rust to follow the pointer.
  const handlers = inApp ? {} : { onMouseEnter: () => setInside(true), onMouseLeave: () => setInside(false) };
  return { open, handlers, onShrink };
}
