import type { HomeyClient } from '../../homey/client';
import { createServedClient } from '../../served/client';
import { createHomeFiles } from '../../served/home-files';
import { createLink } from '../../served/link';
import { kindOf, takeScanned } from '../../served/pair-link';
import { createServedStore } from '../../served/store';
import { STORAGE_KEY } from '../../storage/local-store';
import { FOLLOW_KEY, createFollowStore } from '../../storage/follow-store';
import { LIVE_LOOKS_KEY, LOOKS_KEY, createLooksStore } from '../../storage/looks-store';
import { createLooksSync } from '../../served/looks-sync';
import { createServedTemplates } from '../../templates/library-source';
import { createServedWidgets } from '../../widgets/library-source';
import { createAppLive } from '../../widgets/app-live';
import { createHomeStores } from '../../widgets/store-hub';
import { createWallChannel } from '../../served/wall-channel';
import type { LooksDoc } from '../../theme/looks-doc';
import { screenTouch } from '../screen-facts';
import type { AppEnvironment } from './app';
import { browserShelf } from './page-stores';
import { safeStorage } from './safe-storage';

/** A tab that is out of sight for this long gives its live stream back: a browser keeps only six connections with one address. */
export const HIDDEN_MS = 60_000;

/** The environment of a page that the app on the hub served: everything goes through that app. */
export function servedEnvironment(createDemoClient: AppEnvironment['createDemoClient']): AppEnvironment {
  const link = createLink({
    fetch: (path, init) => window.fetch(path, init),
    openStream: (path) => new EventSource(path),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number),
    now: () => Date.now(),
  });
  const served = createServedStore(safeStorage(() => window.localStorage), link);
  const files = createHomeFiles(link, { fetch: (path, init) => window.fetch(path, init), mayChange: () => served.mayArrange() });
  const templates = createServedTemplates(link, safeStorage(() => window.localStorage));
  let onUnpaired: () => void = () => {};
  // a page that unpairs itself, or is refused, lets go of its stream, so the hub cannot say so there
  served.onUnpaired(() => {
    files.forget();
    templates.forget();
    onUnpaired();
  });
  link.on('unpaired', () => onUnpaired());
  /** The version of the dashboard that this page is. */
  let build: string | null = null;
  let newBuild: () => void = () => {};
  link.on('build', (next) => {
    const other = build !== null && next !== build;
    build = next;
    if (other) newBuild();
  });
  const scanned = takeScanned(window.location, window.history);
  // what this page is for the flows of the hub: a wall tablet is one with a rest screen, in sight; with the screen off by
  // the dashboard itself it listens on, out of sight or not, so that an alarm comes through and a flow can wake it
  let page = { rest: false, fully: false, dark: false };
  const wall = createWallChannel({ link, page: () => ({ rest: page.rest, fully: page.fully, visible: document.visibilityState === 'visible' || page.dark }) });
  // what this device is called in the flow cards: said in the greeting of the stream, and when the owner renames it
  let tabletName: string | null = null;
  let onName: (name: string) => void = () => {};
  const named = (name: string): void => {
    if (name === tabletName) return;
    tabletName = name;
    onName(name);
  };
  link.on('open', (opened) => { if (opened.name !== undefined) named(opened.name); });
  link.on('name', named);
  let hidden: number | null = null;
  const restLink = (): void => {
    if (hidden !== null) window.clearTimeout(hidden);
    hidden = null;
    if (document.visibilityState === 'hidden' && !page.dark) hidden = window.setTimeout(() => link.sleep(), HIDDEN_MS);
  };
  document.addEventListener('visibilitychange', () => {
    wall.changed();
    restLink();
    if (document.visibilityState === 'hidden') served.flush();
    else link.wake();
  });

  // what was heard waits for the next drawing; with the screen off nothing is drawn, so it is done at once
  let waiting: (() => void)[] = [];
  const runWaiting = (): void => {
    const now = waiting;
    waiting = [];
    for (const flush of now) flush();
  };
  const schedule = (flush: () => void): void => {
    if (page.dark) {
      window.setTimeout(flush, 0);
      return;
    }
    waiting.push(flush);
    if (waiting.length === 1) requestAnimationFrame(runWaiting);
  };
  window.addEventListener('pagehide', () => served.flush(true));
  for (const back of ['pageshow', 'online']) window.addEventListener(back, () => link.wake());

  // the looks of the house: what was heard before the app listened is given to it when it does
  let lastLooks: LooksDoc | null = null;
  let onLooks: (doc: LooksDoc) => void = () => {};
  let onRefused: () => void = () => {};
  let onTooBig: () => void = () => {};
  const looks = createLooksSync({
    link,
    adopt: (doc) => { lastLooks = doc; onLooks(doc); },
    refused: () => onRefused(),
    tooBig: () => onTooBig(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number),
  });

  // the live news of apps for their widgets on this page
  const appLive = createAppLive({
    link, random: () => Math.random(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number),
  });

  return {
    configStore: served.store,
    files,
    templates,
    looksStore: createLooksStore(safeStorage(() => window.localStorage)),
    followStore: createFollowStore(safeStorage(() => window.localStorage)),
    stores: browserShelf(safeStorage(() => window.localStorage)),
    createRealClient: () => createServedClient(link),
    createDemoClient,
    schedule,
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number),
    browserLanguages: navigator.languages?.length ? [...navigator.languages] : [navigator.language],
    watchStored: (changed) => {
      const stop = served.onChanged(changed);
      // the theme and the language of this device, chosen in another tab
      const onStorage = (event: StorageEvent): void => { if ([STORAGE_KEY, LOOKS_KEY, LIVE_LOOKS_KEY, FOLLOW_KEY].includes(event.key ?? '')) changed(); };
      window.addEventListener('storage', onStorage);
      return () => {
        stop();
        window.removeEventListener('storage', onStorage);
      };
    },
    served: {
      pair: (code, name) => served.pair(code, name),
      mayArrange: () => served.mayArrange(),
      knownRole: () => served.knownRole(),
      can: () => served.can(),
      canViewCameras: () => served.canViewCameras(),
      onCameras: (listener) => served.onCameras(listener),
      widgets: createServedWidgets(link),
      stores: createHomeStores(link, () => served.can()?.includes('stores') ?? null, (listener) => served.onCan(listener)),
      pairedWith: () => served.pairedWith(),
      givenByHub: () => served.givenByHub(),
      onUnpaired: (listener) => { onUnpaired = listener; },
      appWidgets: () => link.request('GET', 'api/app-widgets'),
      appWidgetApi: (ref, method, route, body) => link.request('POST', 'api/app-widget-api', { ref, method, route, body }),
      appLive: (ref, listener) => appLive.listen(ref, listener),
      appWidgetSearch: (ref, setting, query) => link.request('GET', `api/app-widget-autocomplete?${new URLSearchParams({ ref, setting, query }).toString()}`),
      sendLooks: (ops) => looks.send(ops),
      onLooks: (listener) => { onLooks = listener; if (lastLooks) listener(lastLooks); },
      onLooksRefused: (listener) => { onRefused = listener; },
      onLooksTooBig: (listener) => { onTooBig = listener; },
      onConflict: (listener) => served.onConflict(listener),
      onUnsaved: (listener) => served.onUnsaved(listener),
      onNight: (listener) => { link.on('night', (word) => listener(word ? { night: word.night, at: Date.now() - word.age } : null)); },
      onNewBuild: (listener) => { newBuild = listener; },
      settled: () => served.settled(),
      fresh: () => served.fresh(),
      reload: () => window.location.reload(),
      scanned: () => scanned,
      onScanned: (listener) => {
        // scanned again in the tab where the page is open
        window.addEventListener('hashchange', () => {
          const code = takeScanned(window.location, window.history);
          if (code !== null) listener(code);
        });
      },
      wall: {
        set: (next) => {
          if (next.rest === page.rest && next.fully === page.fully && next.dark === page.dark) return;
          const darker = next.dark && !page.dark;
          page = { rest: next.rest, fully: next.fully, dark: next.dark };
          wall.changed();
          restLink();
          // out of sight it may have let go of its stream: with the screen off it listens again
          if (darker && document.visibilityState === 'hidden') link.wake();
          if (darker && waiting.length > 0) window.setTimeout(runWaiting, 0);
        },
        onAction: (listener) => wall.onAction(listener),
        tryOff: (seconds) => wall.tryOff(seconds),
        onName: (listener) => { onName = listener; if (tabletName !== null) listener(tabletName); },
      },
      kind: () => {
        const { touched, side } = screenTouch();
        return kindOf(touched, side);
      },
    },
  };
}
