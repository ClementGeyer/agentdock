import { type PointerEvent, useEffect, useReducer, useRef, useState } from "react";
import { isDrag } from "../domain/position";
import { dragDock, inApp, onAppEvent } from "../platform";

/** Long enough to ignore a pointer that only passes by. */
const OPEN_AFTER = 60;
/** Only a closed bar can be dragged, so an unlocked one leaves the time to press it before the panel covers it. */
const OPEN_AFTER_UNLOCKED = 300;
const CLOSE_AFTER = 220;

export interface Hover {
  inside: boolean;
  /** The left button is down on the closed bar. */
  pressed: boolean;
  /** The bar was dragged since the pointer came. */
  dragged: boolean;
}

export const AWAY: Hover = { inside: false, pressed: false, dragged: false };

export function follow(hover: Hover, event: "enter" | "leave" | "press" | "drag" | "release"): Hover {
  switch (event) {
    case "enter":
      return { ...hover, inside: true };
    // Never during a drag: Rust says it once the button is up.
    case "leave":
      return AWAY;
    case "press":
      return { ...hover, pressed: true };
    case "drag":
      return { ...hover, dragged: true };
    case "release":
      return { ...hover, pressed: false };
  }
}

/** A press may become a drag, and the panel must not pop open where the bar was just dropped. */
export const wantsOpen = (hover: Hover) => hover.inside && !hover.pressed && !hover.dragged;

export function delay(wanted: boolean, pinned: boolean, locked: boolean) {
  if (pinned) return 0;
  if (!wanted) return CLOSE_AFTER;
  return locked ? OPEN_AFTER : OPEN_AFTER_UNLOCKED;
}

/** The dock is open while the pointer is on it, or while it is pinned. Closed and unlocked, it can be dragged. */
export function useOpen(pinned: boolean, locked: boolean, unpin: () => void) {
  const [hover, send] = useReducer(follow, AWAY);
  const [open, setOpen] = useState(pinned);
  const from = useRef<{ x: number; y: number } | null>(null);
  const wanted = pinned || wantsOpen(hover);

  useEffect(() => onAppEvent<boolean>("dock:pointer", (inside) => send(inside ? "enter" : "leave")), []);

  // Rust has the last word on what was a drag.
  useEffect(
    () =>
      onAppEvent("dock:moved", () => {
        send("drag");
        send("release");
      }),
    [],
  );

  useEffect(() => {
    const timer = setTimeout(() => setOpen(wanted), delay(wanted, pinned, locked));
    return () => clearTimeout(timer);
  }, [pinned, locked, wanted]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      unpin();
      send("leave");
      setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [unpin]);

  const onPointerMove = (e: PointerEvent) => {
    if (from.current && isDrag(e.screenX - from.current.x, e.screenY - from.current.y)) send("drag");
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!from.current) return;
    onPointerMove(e);
    from.current = null;
    send("release");
    dragDock(false);
  };
  const handlers = inApp
    ? {
        onPointerDown: (e: PointerEvent) => {
          if (open || locked || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = { x: e.screenX, y: e.screenY };
          send("press");
          dragDock(true);
        },
        onPointerMove,
        onPointerUp,
        onPointerCancel: onPointerUp,
      }
    : // In a browser there is no Rust to follow the pointer or to move the dock.
      { onMouseEnter: () => send("enter"), onMouseLeave: () => send("leave") };
  return { open, dragging: hover.pressed && hover.dragged, handlers };
}
