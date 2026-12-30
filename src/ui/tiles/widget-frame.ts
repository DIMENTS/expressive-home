import fontUrl from '@fontsource-variable/google-sans-flex/files/google-sans-flex-latin-opsz-normal.woff2?url';
import type { WidgetTileSpec } from '../../dashboard/types';
import { withoutOwnLetter } from '../../theme/letters';
import type { Mode } from '../../theme/types';
import { entryOf } from '../../theme/values/catalogue';
import { createWidgetHost, type HostDeps, type HostState, type WidgetHost, type WidgetPlace } from '../../widgets/host';
import type { WidgetFile } from '../../widgets/widget-file';
import type { UiContext } from '../app/context';
import { watchTheme } from './keep-theme';

// The frame of an own widget and the host that runs it, for a widget on a tile of its own and for one that draws another tile.

/** The page the frame loads, next to the dashboard. */
export const FRAME_PAGE = 'widget-frame.html';

let fontBytes: Promise<ArrayBuffer | null> | null = null;
/** The letter of the dashboard, read once, for every frame: a frame may fetch nothing itself. */
const font = (): Promise<ArrayBuffer | null> => (fontBytes ??= fetch(fontUrl).then((response) => (response.ok ? response.arrayBuffer() : null)).catch(() => null));

/** The values of the theme as they are on this tile, also those of a section with its own colour; which files of the house it shows is not for a widget. */
function themeOf(element: HTMLElement, mode?: Mode): { tokens: Record<string, string>; mode: 'light' | 'dark'; density: string } {
  const root = document.documentElement;
  const computed = getComputedStyle(element);
  const tokens: Record<string, string> = {};
  for (let i = 0; i < root.style.length; i += 1) {
    const name = root.style.item(i);
    if (!name.startsWith('--')) continue;
    const kind = entryOf(name.slice(2))?.kind.kind;
    if (kind === 'asset') continue;
    const value = computed.getPropertyValue(name).trim();
    tokens[name] = kind === 'letter' ? withoutOwnLetter(value) : value;
  }
  return { tokens, mode: mode ?? (root.dataset['mode'] === 'dark' ? 'dark' : 'light'), density: root.dataset['density'] ?? 'comfortable' };
}

/** So many times in a row it answers, five seconds apart, before it is sure that it does not hang the page as it starts. */
const LIVES = 3;

type Size = { width: number; height: number };
/** What a frame gets from whoever puts it on the page. */
export interface FrameOf {
  /** In which it stands: the values of the theme are as they are there. */
  element: HTMLElement;
  ctx: UiContext;
  widget: WidgetFile;
  spec: WidgetTileSpec;
  /** Marks that it starts, and takes that away once it ran for a while; so again when somebody sees it again. */
  mark: { set(): void; clear(): void };
  /** Light or dark of its own, instead of that of the dashboard. */
  mode?(): Mode | undefined;
  /** It is in the part of the page that can be seen. */
  seen(): boolean;
  /** The rest screen came or went; the widget heard it already. */
  onRest?(): void;
  /** `size`: the frame in pixels. Absent: the widget hears nothing of its place. */
  place?(size: Size): WidgetPlace;
  onState(state: HostState): void;
  /** What the widget may have and do: the host looks at all of it. */
  can: Omit<HostDeps, 'post' | 'widget' | 'spec' | 'language' | 'instance' | 'device' | 'theme' | 'font' | 'now' | 'setTimeout' | 'clearTimeout' | 'onState' | 'paused' | 'place' | 'visible' | 'framed'>;
}
export interface WidgetFrame {
  frame: HTMLIFrameElement;
  host: WidgetHost;
  /** The values of the theme may be others where it stands: it hears so when they are. */
  recolour(): void;
  stop(): void;
}

/** Hears whether an element is in the part of the page that can be seen, where a browser can tell; returns how to stop. */
export function watchSight(element: HTMLElement, told: (inSight: boolean) => void): () => void {
  if (typeof IntersectionObserver !== 'function') return () => {};
  const sight = new IntersectionObserver((entries) => told(entries.some((entry) => entry.isIntersecting)));
  sight.observe(element);
  return () => sight.disconnect();
}

/**
 * A new frame with a new host, not on the page yet. It takes its frame away itself when the widget stops for good, and the mark
 * that it is starting as soon as it is not.
 */
export function startWidgetFrame({ element, ctx, widget, spec, mark, mode, seen: inSight, onRest, place, onState, can }: FrameOf): WidgetFrame {
  const stops: (() => void)[] = [];
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.src = new URL(FRAME_PAGE, document.baseURI).href;
  const seen = (): boolean => !document.hidden && inSight() && ctx.widgets?.resting?.() !== true;
  /** The frame in pixels, as the browser told last. */
  let size: Size | null = null;
  /** The theme as the widget has it now. */
  let told = '';
  let hasPage = false;
  let marked = false;
  /** How often it still has to answer, and the question that waits for that. */
  let lives = LIVES;
  let asked: unknown = null;
  const remark = (): void => {
    lives = LIVES;
    if (!marked) mark.set();
    marked = true;
  };
  const unmark = (): void => {
    if (marked) mark.clear();
    marked = false;
  };
  // one that is ready can still hang the page a moment later, and so can one that goes on after nobody saw it
  const follow = (message: Record<string, unknown>): void => {
    if (message['type'] === 'ping') asked = message['n'];
    if (message['visible'] === false) unmark();
    else if (message['visible'] === true) remark();
  };
  const answered = (data: unknown): void => {
    const { eh, type, n } = (data ?? {}) as Record<string, unknown>;
    if (eh !== 'widget' || type !== 'pong' || asked === null || n !== asked) return;
    asked = null;
    lives -= 1;
    if (lives <= 0) unmark();
  };
  let arrived = (): void => {};
  const framed = new Promise<void>((done) => { arrived = done; });
  const host = createWidgetHost({
    ...can,
    post: (message, transfer) => {
      follow(message);
      frame.contentWindow?.postMessage({ eh: 'widget', ...message }, '*', transfer ?? []);
    },
    widget, spec, language: ctx.t.language, instance: spec.id,
    device: (id) => ctx.store.getDevice(id),
    theme: () => {
      const theme = themeOf(element, mode?.());
      told = JSON.stringify(theme);
      return theme;
    },
    font,
    now: () => Date.now(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number),
    onState: (state) => {
      if (state !== 'loading' && state !== 'ready') unmark();
      if (state === 'stuck' || state === 'left') frame.remove();
      onState(state);
    },
    paused: () => !seen(),
    ...(place ? { place: () => place(size ??= { width: frame.clientWidth, height: frame.clientHeight }) } : {}),
    visible: seen,
    framed: () => framed,
  });
  // a frame gets one page of the dashboard, and the code of the widget only after that: any other page is one the widget went to
  const onLoad = (): void => { if (hasPage) host.left(); else { hasPage = true; arrived(); } };
  frame.addEventListener('load', onLoad);
  stops.push(() => frame.removeEventListener('load', onLoad));
  const onMessage = (event: MessageEvent): void => {
    if (event.source !== frame.contentWindow || event.source === null) return;
    answered(event.data);
    host.receive(event.data);
  };
  window.addEventListener('message', onMessage);
  stops.push(() => window.removeEventListener('message', onMessage));
  // only what is another one than it had is news: an element around it has more on it than the theme
  const recolour = (): void => { if (JSON.stringify(themeOf(element, mode?.())) !== told) host.theme(); };
  stops.push(watchTheme(element, recolour));
  const onVisible = (): void => host.visible();
  document.addEventListener('visibilitychange', onVisible);
  stops.push(() => document.removeEventListener('visibilitychange', onVisible));
  const stopResting = ctx.widgets?.onResting?.(() => { onVisible(); onRest?.(); });
  if (stopResting) stops.push(stopResting);
  if (place && typeof ResizeObserver === 'function') {
    const sized = new ResizeObserver((entries) => {
      const { width, height } = entries.at(-1)!.contentRect;
      // a tile that is not drawn for a while has no size: the widget keeps the one it had
      if (width === 0 && height === 0) return;
      // only whole pixels: half of one is no news
      size = { width: Math.round(width), height: Math.round(height) };
      host.place();
    });
    sized.observe(frame);
    stops.push(() => sized.disconnect());
  }
  remark();
  return {
    frame, host, recolour,
    stop() {
      // taken away on purpose: it did not hang the page
      unmark();
      for (const stop of stops.splice(0)) stop();
      host.stop();
      frame.remove();
    },
  };
}
