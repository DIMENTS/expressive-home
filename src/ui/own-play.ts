import type { ReactiveController, ReactiveControllerHost } from 'lit';

/** What the motion of own CSS follows (`animation-play-state: var(--own-play, running)`); every part of an element inherits it. */
export const OWN_PLAY = '--own-play';
/** What the wave of the app itself follows: only whether it is in view. */
export const WAVE_PLAY = '--wave-play';
/** Whether anything in a sheet of own CSS does. */
export const followsPlay = (sheet: string): boolean => sheet.includes(`var(${OWN_PLAY},`);

/** One for the whole page; there while something is watched. */
let observer: IntersectionObserver | null = null;
const watched = new Map<Element, string>();

function look(entries: readonly IntersectionObserverEntry[]): void {
  for (const { target, isIntersecting } of entries) {
    // what was seen before somebody stopped watching can still come in
    const play = watched.get(target);
    if (play === undefined) continue;
    const { style } = target as HTMLElement;
    // in view it follows the whole app again, which may stand still as well: so never "running"
    if (isIntersecting) style.removeProperty(play);
    else style.setProperty(play, 'paused');
  }
}

/** Holds what moves by `play` in an element for as long as it is out of view. Returns how to stop. An element is watched for one thing. */
export function watchPlay(element: HTMLElement | SVGElement, play = OWN_PLAY): () => void {
  if (typeof IntersectionObserver !== 'function') return () => {};
  observer ??= new IntersectionObserver(look);
  watched.set(element, play);
  observer.observe(element);
  return () => {
    if (!watched.delete(element)) return;
    observer?.unobserve(element);
    element.style.removeProperty(play);
    if (watched.size > 0) return;
    observer?.disconnect();
    observer = null;
  };
}

/** Does that for a part of the page whose inside own CSS can draw: from the moment something first moves in it, for as long as `free` says that it does. */
export class WatchedPlay implements ReactiveController {
  private stop: (() => void) | null = null;

  constructor(private readonly host: ReactiveControllerHost & HTMLElement, private readonly free: () => boolean) {
    host.addController(this);
  }

  hostConnected(): void {
    // once, however often it comes on the page
    this.host.shadowRoot?.addEventListener('animationstart', this.moves);
  }

  hostUpdated(): void {
    if (!this.free()) this.letGo();
  }

  hostDisconnected(): void {
    this.letGo();
  }

  private readonly moves = (): void => {
    if (this.free()) this.stop ??= watchPlay(this.host);
  };

  private letGo(): void {
    this.stop?.();
    this.stop = null;
  }
}
