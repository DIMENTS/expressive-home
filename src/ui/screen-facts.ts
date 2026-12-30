/** Whether a finger is what the browser is mostly used with, or null where it does not say. */
const fingerMedia = (): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null);

/** Whether this screen is used with a finger, and the shorter side of the screen itself in pixels. */
export function screenTouch(): { touched: boolean; side: number } {
  return {
    touched: fingerMedia()?.matches ?? false,
    side: Math.min(window.screen.width, window.screen.height),
  };
}

/** Reports, until `signal`, whatever can make something else of that: a mouse that comes or goes, and another screen or window. */
export function watchTouch(changed: () => void, signal: AbortSignal): void {
  const media = fingerMedia();
  media?.addEventListener('change', changed);
  window.addEventListener('resize', changed);
  signal.addEventListener('abort', () => {
    media?.removeEventListener('change', changed);
    window.removeEventListener('resize', changed);
  }, { once: true });
}
