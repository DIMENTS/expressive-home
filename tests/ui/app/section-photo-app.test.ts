// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Backdrop } from '../../../src/layout/types';
import { createLooksStore } from '../../../src/storage/looks-store';
import type { ThemeFile } from '../../../src/theme/look';
import { lightMapOf, lightText } from '../../../src/theme/photo-light';
import type { MhApp } from '../../../src/ui/app/app';
import { photoGround } from '../../../src/ui/model/photo-ground';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { deepAll } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { fakeFiles } from '../../helpers/files';
import { board, hubLayout, overview, ownSection } from '../../helpers/layout';
import { drawn, eveningLake } from '../../helpers/light-photos';
import { backdrop } from '../../helpers/photos';
import '../../helpers/quick-style';

// A photo behind a section in the whole app: what is measured of the tiles on it holds for the dashboard it is on, for as long as it is there.

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-theme-panel'];
beforeAll(loadApp, 60_000);
/** Every section stands so wide. */
const WIDE = 700;
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly tell: ResizeObserverCallback) {}
    observe(target: Element) { if (target.localName === 'mh-section') queueMicrotask(() => this.tell([{ target, borderBoxSize: [{ inlineSize: WIDE, blockSize: 300 }] } as unknown as ResizeObserverEntry], {} as ResizeObserver)); }
    unobserve() {}
    disconnect() {}
  });
  vi.spyOn(HTMLImageElement.prototype, 'decode').mockReturnValue(new Promise(() => {}));
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; window.location.hash = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 6; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const { pixels, width, height } = drawn(eveningLake);
const LIGHT = { avondmeer: lightText(lightMapOf(pixels, width, height)) };
const CLEAR: ThemeFile = {
  format: 2, id: 't-00000000000000d4', name: 'Doorzichtig', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0',
  css: { version: 2, text: '::part(tile-backdrop kind-light) { background: #11223344 }' },
};

async function launch(photo: Backdrop) {
  const hub = fakeHub();
  const configStore = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  configStore.stored().layouts = { [HOMEY_ID]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [], { backdrop: photo })]), board('d-2', [ownSection('own:b')])]) };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  const files = fakeFiles([{ name: 'avondmeer' }], {}, LIGHT);
  app.environment = {
    configStore, createRealClient: () => hub, createDemoClient: () => hub, looksStore: createLooksStore(window.localStorage),
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], files,
  };
  document.body.append(app);
  await settle(app);
  const send = async (selector: string, type: string, detail: unknown = null): Promise<void> => {
    app.shadowRoot!.querySelector(selector)!.dispatchEvent(new CustomEvent(type, { detail }));
    await settle(app);
  };
  await send('mh-theme-panel', 'look-save', { file: CLEAR, poor: 0, cssFrom: 'house' });
  const dashboard = () => app.shadowRoot!.querySelector<MhDashboard>('mh-dashboard')!;
  const box = () => dashboard().ctx.box!;
  return {
    app, files, dashboard, box,
    open: (to: string) => send('mh-dashboard', 'navigate', { to: `board:${to}` }),
    /** The kinds of tiles that are drawn the plain way, on the dashboard that is open. */
    plainKinds: (): number => box().fell.size,
    change: async (next: Backdrop | null): Promise<void> => {
      (app as unknown as { controller: { edit(edit: object): void } }).controller.edit({ type: 'set-section-backdrop', dashboardId: 'd-1', sectionId: 'own:a', backdrop: next });
      await settle(app);
    },
    /** A light on this dashboard says that nobody can read it; the app hears that in the next picture. */
    cannotRead: async (): Promise<void> => {
      box().report(`${box().cssKey} comfortable light 2x1`, 'light', 'unreadable');
      await new Promise((next) => requestAnimationFrame(next));
      await settle(app);
    },
  };
}

test('a kind of tile that cannot be read on a photo behind a section is plain on that dashboard alone, and free again once the veil is measured or the photo is gone', async () => {
  const weak = backdrop('avondmeer', { veil: 5 });
  const s = await launch(weak);
  await s.open('d-1');
  expect([deepAll(s.app, 'mh-backdrop').length, photoGround() === '', s.box().free.tile, s.plainKinds()]).toEqual([1, false, ['light'], 0]);
  await s.cannotRead();
  expect(s.plainKinds()).toBe(1);
  // another dashboard keeps its own tiles of that kind, all that time
  await s.open('d-2');
  expect([deepAll(s.app, 'mh-backdrop').length, photoGround(), s.plainKinds()]).toEqual([0, '', 0]);
  await s.open('d-1');
  expect(s.plainKinds()).toBe(1);
  // the number goes, so the veil is measured: another ground
  await s.change(backdrop('avondmeer'));
  expect([deepAll(s.app, 'mh-backdrop').length, s.plainKinds()]).toEqual([1, 0]);
  await s.change(weak);
  expect(s.plainKinds()).toBe(1);
  await s.change(null);
  expect([deepAll(s.app, 'mh-backdrop').length, s.plainKinds()]).toEqual([0, 0]);
});
