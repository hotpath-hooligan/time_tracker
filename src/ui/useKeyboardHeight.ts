import { useEffect, useState } from 'react';

/**
 * How much of the page's bottom edge the keyboard covers. 0 where the page shrinks to make room
 * for it (the Android app); on the web, the keyboard usually slides over the page instead.
 */
export function useKeyboardHeight(enabled: boolean): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!enabled || !viewport) return;
    const update = () => {
      if (viewport.scale > 1.01) return; // zoomed in: the difference isn't the keyboard
      setHeight(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, [enabled]);
  return height;
}
