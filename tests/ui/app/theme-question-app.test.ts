// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { ThemeFile } from '../../../src/theme/look';
import { emptyLooksDoc } from '../../../src/theme/looks-doc';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { MhThemePanel } from '../../../src/ui/panels/theme-panel';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhDialog } from '../../../src/ui/parts/dialog';
import type { MhSheet } from '../../../src/ui/parts/sheet';
import { loadApp } from '../../helpers/app';
import { deepAll } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { inside } from '../../helpers/mount';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// What the app asks about a theme that was just made, over the window it was made in.

beforeAll(loadApp, 60_000);
beforeEach(() => { vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })); window.localStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 5; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const grey: ThemeFile = { format: 1, id: 't-gggggggggggggggg', name: 'Grijs', maker: '', base: 'uitbundig', seed: null, userSeed: true, knobs: { strength: 'grey', surfaces: 'solid', background: 'plain', contrast: 'high' }, app: '' };

/** The theme panel of a device that chooses for the whole house, which has a theme that is hard to read in some places. */
async function openThemes() {
  const hub = fakeHub();
  const quiet = (): void => {};
  const served = {
    pair: async () => 'ok', mayArrange: () => true, knownRole: () => 'edit', settled: () => true, reload: quiet, scanned: () => null, onScanned: quiet, onConflict: quiet, onUnsaved: quiet, onNight: quiet, onNewBuild: quiet,
    onLooks: (listener) => { listener({ ...emptyLooksDoc(), revision: 1, house: { theme: grey.id, seed: null, mode: 'light' }, themes: [grey] }); }, sendLooks: quiet, onLooksRefused: quiet, onLooksTooBig: quiet,
  } as Partial<NonNullable<AppEnvironment['served']>> as NonNullable<AppEnvironment['served']>;
  const app = document.createElement('mh-app') as MhApp;
  app.environment = {
    configStore: memoryConfig({ homeyId: HOMEY_ID, apiKey: 'paired' }), createRealClient: () => hub, createDemoClient: () => hub, served,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), browserLanguages: ['nl-NL'],
  };
  document.body.append(app);
  await settle(app);
  inside(app, 'mh-dashboard').dispatchEvent(new CustomEvent('navigate', { detail: { to: 'theme' } }));
  await settle(app);
  const panel = inside<MhThemePanel>(app, 'mh-theme-panel');
  panel.picks = {};
  await settle(app);
  const press = async (root: Element, text: string): Promise<void> => {
    const button = deepAll(root, 'mh-button').find((one) => one.textContent!.trim() === text)!;
    button.focus();
    button.click();
    await settle(app);
  };
  return { app, panel, press, question: inside<MhDialog>(app, 'mh-dialog.confirm') };
}

test.each(['Bijstellen', 'Alle waarden', 'Letters, iconen en vormen'])('the question whether the whole house gets what "%s" made has the focus, and gives it to the window under it', async (page) => {
  const { panel, press, question } = await openThemes();
  await press(panel, page);
  await press(panel, 'Bewaren als mijn thema');
  expect([question.open, question.textContent]).toEqual([true, expect.stringContaining('slecht te lezen')]);
  expect(question.contains(document.activeElement!.shadowRoot!.activeElement)).toBe(true);
  await press(question, 'Annuleren');
  expect([question.open, panel.open]).toEqual([false, true]);
  expect(deepActiveElement()).toBe(inside<MhSheet>(panel, 'mh-sheet').panel);
});
