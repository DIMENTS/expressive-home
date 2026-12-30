import type { HistoryWindow } from '../../src/ui/app/popup-history';

/** A step of a load of the page, as it is kept in the browser. */
export const mark = (load: string, step: number) => ({ mhPopup: { load, step } });

/**
 * A window that goes through its history as a browser does: later, from where it is by then, and with one `popstate` per
 * time. After that it puts the page back at the height it had there, unless that is left to the page. `entries` is what
 * the browser holds, up to where the page is.
 */
export function fakeHistory(...entries: unknown[]) {
  if (entries.length === 0) entries.push(null);
  let at = entries.length - 1;
  /** Of every entry how far the page was scrolled when it was left, and who puts it back there. */
  const scrolled = entries.map((): { y: number; by: ScrollRestoration } => ({ y: 0, by: 'auto' }));
  /** Of every entry which one of the page itself it is: a step of a frame leaves the page where it is. */
  const own = entries.map((_entry, index) => index);
  const asked: number[] = [];
  const listeners = new Set<(event: PopStateEvent) => void>();
  const world = {
    entries,
    /** Every `go` the page asked for. */
    went: [] as number[],
    /** What the page gave with every step besides its state; an address would be the second. */
    given: [] as unknown[][],
    /** It went further back than the page. */
    left: false,
    /** What `pushState` does instead. */
    push: null as null | (() => void),
    /** How far the page is scrolled. */
    y: 0,
    /** Of every entry who puts the page back at its height: the browser (`auto`) or the page itself. */
    get restores() { return scrolled.map(({ by }) => by); },
    /** As an earlier load of the page left them. */
    leftTo(...by: ScrollRestoration[]): void { by.forEach((one, index) => { scrolled[index]!.by = one; }); },
    get at() { return at; },
    get state() { return entries[at] ?? null; },
    get listening() { return listeners.size; },
    /** Someone uses the back or the forward button. */
    press(delta: number): void { asked.push(delta); },
    /** A frame on the page went to another page: a step more, and the page itself hears nothing of it, there and back. */
    frameWent(): void {
      entries.splice(at + 1, entries.length, structuredClone(world.state));
      scrolled.splice(at + 1, scrolled.length, { ...scrolled[at]! });
      own.splice(at + 1, own.length, own[at]!);
      at += 1;
    },
    /** The browser does the first thing it was asked for; false when there was nothing to do. */
    land(): boolean {
      const delta = asked.shift();
      if (delta === undefined) return false;
      if (at + delta < 0) world.left = true;
      if (at + delta >= entries.length || at + delta < 0) return true;
      scrolled[at]!.y = world.y;
      const was = own[at];
      at += delta;
      if (own[at] === was) return true;
      for (const listener of [...listeners]) listener({ state: world.state } as PopStateEvent);
      // only now, so what a listener says about it still counts
      if (scrolled[at]!.by === 'auto') world.y = scrolled[at]!.y;
      return true;
    },
    landAll(): void { while (world.land()); },
    /** Someone goes back or forward, and the browser is ready with it at once. */
    pressed(delta: number): void { world.press(delta); world.landAll(); },
    /** The browser forgets what it was asked. */
    forget(): void { asked.length = 0; },
    window: {
      history: {
        get state() { return world.state; },
        pushState(state: unknown, ...rest: unknown[]) {
          if (world.push) return world.push();
          world.given.push(rest);
          scrolled[at]!.y = world.y;
          entries.splice(at + 1, entries.length, structuredClone(state));
          scrolled.splice(at + 1, scrolled.length, { ...scrolled[at]! });
          own.splice(at + 1, own.length, Math.max(...own) + 1);
          at += 1;
        },
        get scrollRestoration() { return scrolled[at]!.by; },
        set scrollRestoration(by: ScrollRestoration) { scrolled[at]!.by = by; },
        go(delta: number) { world.went.push(delta); asked.push(delta); },
      },
      addEventListener: (_type: 'popstate', listener: (event: PopStateEvent) => void) => { listeners.add(listener); },
      removeEventListener: (_type: 'popstate', listener: (event: PopStateEvent) => void) => { listeners.delete(listener); },
    } as HistoryWindow,
  };
  return world;
}
