import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';

/** Space between two days as they slide, so each reads as its own page. The CSS reads it too. */
export const PAGE_GAP_PX = 32;
/** A drag at least this long changes the day; a shorter one springs back, unless it was a flick. */
const SWIPE_MIN_PX = 60;
const FLICK_PX_PER_MS = 0.4;
const FLICK_MIN_PX = 20;
/** How far a finger moves before the touch counts as a sideways swipe or a scroll. */
const DECIDE_PX = 10;
const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

interface Drag {
  x: number;
  y: number;
  dx: number;
  /** Speed of the last move, px/ms: a quick flick changes the day even if short. */
  vx: number;
  t: number;
  /** Decided once the finger has moved DECIDE_PX: 'x' follows the finger, 'y' is a scroll. */
  axis: 'x' | 'y' | null;
  follow: boolean;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Swiping between days on Today. The pager holds three pages, the day before, the day and the
 * day after, side by side on a track. A sideways drag anywhere on the screen moves the track with
 * the finger; letting go slides on to the next day or springs back. The arrows slide the same way.
 * `onSlid` is called once a slide has finished, to change the date; when the new date renders,
 * the track is put back under it in the same frame, so nothing jumps.
 */
export function useDayPager({ date, disabled, onSlid }: { date: string; disabled: boolean; onSlid: (dir: 1 | -1) => void }) {
  const pagerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const animation = useRef<Animation | null>(null);

  // The pages either side show only while the track moves (CSS: .day-pager.moving).
  const setMoving = (on: boolean) => pagerRef.current?.classList.toggle('moving', on);

  /** Slides to the day after (1) or before (-1), on from where a drag left the track. */
  function slide(dir: 1 | -1, fromPx = 0, speed = 0) {
    const track = trackRef.current;
    if (animation.current) return;
    if (!track || reducedMotion()) return onSlid(dir);
    setMoving(true);
    const to = -dir * (track.offsetWidth + PAGE_GAP_PX);
    // Carry on at the speed of the flick, if it was faster than the usual pace.
    const duration = clamp(Math.abs(to - fromPx) / Math.max(Math.abs(speed), 1.5), 120, 260);
    const a = track.animate([{ transform: `translateX(${fromPx}px)` }, { transform: `translateX(${to}px)` }], {
      duration,
      easing: EASE_OUT,
      fill: 'forwards', // holds the new day in place until the date changes (below)
    });
    track.style.transform = '';
    animation.current = a;
    a.onfinish = () => onSlid(dir);
  }

  /** Ends a drag without changing the day. */
  function cancelDrag() {
    const d = drag.current;
    drag.current = null;
    if (d?.axis === 'x' && d.follow) springBack(d.dx);
  }

  function springBack(fromPx: number) {
    const track = trackRef.current;
    if (!track) return;
    const a = track.animate([{ transform: `translateX(${fromPx}px)` }, { transform: 'translateX(0)' }], {
      duration: 200,
      easing: EASE_OUT,
    });
    track.style.transform = '';
    animation.current = a;
    a.onfinish = () => {
      animation.current = null;
      setMoving(false);
    };
  }

  // The new date has rendered: the day that slid in is now the middle page, so put the track
  // back to rest before the browser paints.
  useLayoutEffect(() => {
    animation.current?.cancel();
    animation.current = null;
    if (trackRef.current) trackRef.current.style.transform = '';
    setMoving(false);
  }, [date]);

  // Anywhere on the screen (the day can be much shorter than it), but not while a dialog is
  // open, or from a form field or the bottom bar.
  const onTouchStart = useEffectEvent((e: TouchEvent) => {
    const target = e.target as Element;
    const ignore =
      disabled ||
      animation.current ||
      e.touches.length > 1 ||
      target.closest('dialog, input, select, textarea, .tab-bar');
    const { clientX: x, clientY: y } = e.touches[0];
    drag.current = ignore ? null : { x, y, dx: 0, vx: 0, t: e.timeStamp, axis: null, follow: !reducedMotion() };
  });

  const onTouchMove = useEffectEvent((e: TouchEvent) => {
    const d = drag.current;
    if (!d) return;
    if (e.touches.length > 1) return cancelDrag();
    const dx = e.touches[0].clientX - d.x;
    const dy = e.touches[0].clientY - d.y;
    if (!d.axis) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < DECIDE_PX) return;
      d.axis = Math.abs(dx) > 1.5 * Math.abs(dy) ? 'x' : 'y';
      if (d.axis === 'y') return void (drag.current = null); // a scroll
      if (d.follow) setMoving(true);
    }
    // Smoothed a little: single touch events are uneven.
    d.vx = 0.7 * ((dx - d.dx) / Math.max(1, e.timeStamp - d.t)) + 0.3 * d.vx;
    d.t = e.timeStamp;
    d.dx = dx;
    if (d.follow && trackRef.current) trackRef.current.style.transform = `translateX(${dx}px)`;
  });

  const onTouchEnd = useEffectEvent(() => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.axis !== 'x') return;
    const dir = d.dx < 0 ? 1 : -1; // swipe left for the next day
    const flick = Math.abs(d.vx) >= FLICK_PX_PER_MS && Math.abs(d.dx) >= FLICK_MIN_PX && Math.sign(d.vx) === Math.sign(d.dx);
    if (Math.abs(d.dx) >= SWIPE_MIN_PX || flick) slide(dir, d.dx, d.vx);
    else if (d.follow) springBack(d.dx);
  });

  const onTouchCancel = useEffectEvent(() => cancelDrag());

  useEffect(() => {
    const listeners = {
      touchstart: (e: TouchEvent) => onTouchStart(e),
      touchmove: (e: TouchEvent) => onTouchMove(e),
      touchend: () => onTouchEnd(),
      touchcancel: () => onTouchCancel(),
    };
    for (const [type, fn] of Object.entries(listeners)) document.addEventListener(type, fn as EventListener, { passive: true });
    return () => {
      for (const [type, fn] of Object.entries(listeners)) document.removeEventListener(type, fn as EventListener);
    };
  }, []);

  return { pagerRef, trackRef, slide };
}
