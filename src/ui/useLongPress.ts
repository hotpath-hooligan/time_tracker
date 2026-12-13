import { useRef, type MouseEvent, type PointerEvent } from 'react';

const HOLD_MS = 500;
/** A finger that moves further than this is scrolling or swiping, not holding. */
const MOVE_TOLERANCE_PX = 10;

/**
 * Handlers for an element that does one thing on tap and another on long-press. A right-click
 * (or Android's own long-press menu event) also counts as a long-press, so it works with a mouse.
 * The click that follows a long-press is swallowed, so the tap action doesn't run too.
 */
export function useLongPress(onLongPress: (() => void) | undefined) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  if (!onLongPress) return {};

  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    start.current = null;
  };
  // The timer and the contextmenu event can both arrive for one press: act once.
  const fire = () => {
    cancel();
    if (fired.current) return;
    fired.current = true;
    onLongPress();
  };

  return {
    onPointerDown(e: PointerEvent) {
      fired.current = false;
      cancel();
      if (e.button !== 0) return;
      start.current = { x: e.clientX, y: e.clientY };
      timer.current = window.setTimeout(fire, HOLD_MS);
    },
    onPointerMove(e: PointerEvent) {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu(e: MouseEvent) {
      e.preventDefault();
      fire();
    },
    onClickCapture(e: MouseEvent) {
      if (!fired.current) return;
      fired.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
