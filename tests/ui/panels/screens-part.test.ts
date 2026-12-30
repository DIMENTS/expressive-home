// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import type { DeviceTileSpec } from '../../../src/dashboard/types';
import type { HomeySnapshot } from '../../../src/homey/types';
import { createTranslate, t } from '../../../src/i18n';
import type { BoardView } from '../../../src/layout/board';
import type { TileLayout } from '../../../src/layout/types';
import type { ScreenKind } from '../../../src/smart/screens';
import '../../../src/ui/panels/hero-panel';
import '../../../src/ui/panels/show-panel';
import '../../../src/ui/panels/smart-parts';
import type { MhScreensPart } from '../../../src/ui/panels/smart-parts';
import '../../../src/ui/panels/tile-panel';
import '../../../src/ui/panels/widget-panel';
import '../../../src/ui/tiles/index';
import { builtInSettings } from '../../../src/widgets/settings';
import { cap, device } from '../../helpers/build';
import { camper } from '../../helpers/camper';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { key, mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const KINDS: readonly ScreenKind[] = ['phone', 'tablet', 'wall', 'laptop'];

/** The part by itself; what it reports is taken over, as a window does. */
async function part(screens?: ScreenKind[], props: Record<string, unknown> = {}) {
  const element = await mount<MhScreensPart>('mh-screens-part', { screens, now: 'laptop', ...props });
  const reported = record<{ screens: ScreenKind[] | null }>(element, 'set-screens');
  element.addEventListener('set-screens', (event) => { element.screens = (event as CustomEvent<{ screens: ScreenKind[] | null }>).detail.screens ?? undefined; });
  const buttons = () => [...element.shadowRoot!.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  const button = (kind: ScreenKind) => buttons()[KINDS.indexOf(kind)]!;
  const press = async (kind: ScreenKind) => { button(kind).click(); await settle(element); };
  const on = () => KINDS.filter((kind) => button(kind).getAttribute('aria-checked') === 'true');
  const icons = () => buttons().map((el) => el.querySelector('mh-icon')!.getAttribute('name'));
  const help = () => element.shadowRoot!.querySelector('.help')!.textContent!.replace(/\s+/g, ' ').trim();
  return { element, reported, buttons, button, press, on, icons, help };
}

test('four buttons, one for each kind of screen, all on where nothing was chosen', async () => {
  const p = await part();
  expect(deepText(p.element.shadowRoot!.querySelector('h3')!)).toBe('Tonen op');
  const group = p.element.shadowRoot!.querySelector('[role="group"]')!;
  expect(group.getAttribute('aria-label')).toBe('Tonen op');
  expect(p.buttons().map((el) => [el.localName, group.contains(el), el.textContent!.trim(), el.getAttribute('aria-checked')])).toEqual([
    ['button', true, 'Telefoon', 'true'], ['button', true, 'Tablet', 'true'], ['button', true, 'Wandtablet', 'true'], ['button', true, 'Laptop', 'true'],
  ]);
});

test('on shows a tick, off the drawing of that screen, so it does not hang on the colour alone', async () => {
  const p = await part();
  expect(p.icons()).toEqual(['check', 'check', 'check', 'check']);
  await p.press('laptop');
  expect(p.icons()).toEqual(['check', 'check', 'check', 'laptop_windows']);
  await p.press('laptop');
  for (const kind of ['phone', 'tablet', 'wall'] as const) await p.press(kind);
  expect(p.icons()).toEqual(['mobile', 'tablet', 'tablet', 'check']);
});

test('a button is as high as a finger needs, and shows where the keyboard is', () => {
  const styles = (customElements.get('mh-screens-part') as unknown as { styles: { cssText?: string }[] }).styles.map((sheet) => sheet.cssText ?? '').join('\n');
  const rule = /\.screen\s*\{([^}]*)\}/.exec(styles)?.[1] ?? '';
  expect(rule).toMatch(/min-height:\s*var\(--target-min\)/);
  expect(styles).toMatch(/\.screen:focus-visible\s*\{[^}]*outline:/);
});

test('a press reports the screens that are left, in one order, and nothing stored once all four are on again', async () => {
  const p = await part();
  await p.press('wall');
  await p.press('phone');
  await p.press('phone');
  await p.press('wall');
  expect(p.reported).toEqual([{ screens: ['phone', 'tablet', 'laptop'] }, { screens: ['tablet', 'laptop'] }, { screens: ['phone', 'tablet', 'laptop'] }, { screens: null }]);
  expect(p.on()).toEqual(KINDS);
});

test('the last one that is on stays on, and says so, also to a screen reader', async () => {
  const p = await part(['tablet', 'laptop']);
  const said = () => p.element.shadowRoot!.querySelector('[role="status"]')!;
  // the place it is said in is there before there is something to say, or nobody hears it
  expect([said().textContent, p.help().includes('Minstens')]).toEqual(['', false]);
  await p.press('tablet');
  expect([p.on(), said().textContent]).toEqual([['laptop'], 'Minstens één scherm blijft aan.']);
  const last = p.button('laptop');
  // it stays among the buttons, so somebody with a keyboard gets to the reason
  expect([last.getAttribute('aria-disabled'), last.hasAttribute('disabled'), last.getAttribute('aria-describedby')]).toEqual(['true', false, said().id]);
  expect(p.buttons().filter((el) => el.hasAttribute('aria-disabled'))).toEqual([last]);
  await p.press('laptop');
  expect([p.reported.length, p.on(), said().textContent]).toEqual([1, ['laptop'], 'Minstens één scherm blijft aan.']);
  await p.press('phone');
  expect([p.reported.at(-1), last.hasAttribute('aria-disabled'), said().textContent]).toEqual([{ screens: ['phone', 'laptop'] }, false, '']);
});

test('under it stands what this device is, and that an alarm is seen on every screen', async () => {
  const p = await part(['phone']);
  expect(p.help()).toContain('Dit apparaat is nu een laptop. Een tegel met een alarm is op elk scherm te zien.');
  for (const kind of KINDS) {
    p.element.now = kind;
    await settle(p.element);
    expect(p.help()).toContain(t(`screens.now.${kind}`));
  }
  const all = await part();
  expect(all.help()).toBe('Op elk scherm. Dit apparaat is nu een laptop.');
  const section = await part(['phone'], { section: true, now: 'wall' });
  expect(section.help()).toContain('Dit apparaat is nu een wandtablet. Geeft een tegel in deze sectie alarm, dan is die tegel op elk scherm te zien.');
  const english = await part(['phone'], { t: createTranslate('en') });
  expect([english.buttons().map((el) => el.textContent!.trim()), english.help().startsWith('This device is a laptop now.')]).toEqual([['Phone', 'Tablet', 'Wall tablet', 'Laptop'], true]);
});

test('each button has its own stop for Tab and keeps the focus when it is pressed', async () => {
  const p = await part();
  p.button('wall').focus();
  await p.press('wall');
  expect([(p.element.shadowRoot!.activeElement as HTMLElement).textContent!.trim(), p.buttons().map((el) => el.tabIndex)]).toEqual(['Wandtablet', [0, 0, 0, 0]]);
});

// ---- the windows ----

const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
const snapshot = { devices: { lamp }, zones: {}, flows: [], flowAccess: 'works' } as unknown as HomeySnapshot;
const board: BoardView = { id: 'own:home', left: [], right: [] };
const LAMP: DeviceTileSpec = { kind: 'switch', id: 't-1', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', detailCapabilityId: null };
const tile = (partial: Partial<TileLayout> = {}): TileLayout => ({ id: 't-1', spec: LAMP, size: 'single', label: null, icon: null, source: 'device', ...partial });
const CLOCK: Partial<TileLayout> = { spec: { kind: 'widget', id: 't-1', size: 'single', widget: 'clock', settings: {} } };

const WINDOWS: Record<string, (screens?: ScreenKind[]) => Promise<HTMLElement & { updateComplete: Promise<unknown>; now?: ScreenKind; screens?: ScreenKind[] }>> = {
  'a tile': (screens) => mount('mh-tile-panel', { open: true, t, tile: tile(screens ? { screens } : {}), device: lamp, sectionName: 'Woonkamer', snapshot, board, boards: [] }),
  'a widget': (screens) => mount('mh-widget-panel', {
    open: true, t, tile: tile({ ...CLOCK, ...(screens ? { screens } : {}) }), settings: builtInSettings('clock', t), sectionName: 'Woonkamer', snapshot, board,
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  }),
  'a section': (screens) => mount('mh-show-panel', { open: true, t, name: 'Buiten', section: true, rules: [], screens, snapshot, board }),
  'a button for a flow': (screens) => mount('mh-show-panel', { open: true, t, name: 'Avondsfeer', section: false, rules: [], screens, snapshot, board }),
};
/** Waits for a window and every part inside it. */
const flush = async (element: HTMLElement & { updateComplete: Promise<unknown> }) => {
  for (let i = 0; i < 3; i += 1) { await settle(element); for (const el of deepAll(element, '*')) if ('updateComplete' in el) await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete; }
};

test('no window has the part before the app says which screen this is, and then each of them has it under when it is shown', async () => {
  for (const [name, open] of Object.entries(WINDOWS)) {
    const element = await open(['phone']);
    await flush(element);
    expect([name, deepAll(element, 'mh-screens-part').length]).toEqual([name, 0]);
    element.now = 'tablet';
    await flush(element);
    const [screens] = deepAll(element, 'mh-screens-part');
    expect([name, screens?.previousElementSibling?.localName]).toEqual([name, 'mh-show-rules']);
    expect([name, deepText(screens!).includes('Dit apparaat is nu een tablet.')]).toEqual([name, true]);
    expect(deepAll(screens!, '[role="checkbox"]').map((el) => el.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false', 'false']);
    expect([name, deepText(screens!).includes('in deze sectie')]).toEqual([name, name === 'a section']);
    document.body.replaceChildren();
  }
});

test('the window of a tile and that of a widget report a choice as a change of the tile, the other as one of what it is for', async () => {
  const seen: unknown[] = [];
  for (const [name, open] of Object.entries(WINDOWS)) {
    const element = await open(['phone', 'laptop']);
    element.now = 'laptop';
    await flush(element);
    const [tiles, screens] = [record(element, 'set-tile'), record(element, 'set-screens')];
    const buttons = deepAll(deep(element, 'mh-screens-part'), '[role="checkbox"]');
    buttons[1]!.click();
    seen.push([name, tiles, screens]);
    document.body.replaceChildren();
  }
  const chosen = { screens: ['phone', 'tablet', 'laptop'] };
  expect(seen).toEqual([
    ['a tile', [{ patch: chosen }], []], ['a widget', [{ patch: chosen }], []], ['a section', [], [chosen]], ['a button for a flow', [], [chosen]],
  ]);
});

test('all four on again takes the choice away from the tile', async () => {
  const element = await WINDOWS['a tile']!(['phone', 'tablet', 'laptop']);
  element.now = 'laptop';
  await flush(element);
  const tiles = record(element, 'set-tile');
  deepAll(deep(element, 'mh-screens-part'), '[role="checkbox"]')[2]!.click();
  expect(tiles).toEqual([{ patch: { screens: null } }]);
});

test('the parts of the window of a tile stand in one order: when, where, what it does, its colour at a limit, its size', async () => {
  const air = device({ id: 'air', name: 'Lucht', deviceClass: 'sensor', caps: [cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 800 })] });
  const element = await mount('mh-tile-panel', {
    open: true, t, device: air, now: 'laptop', sectionName: 'Woonkamer', snapshot, board, boards: [],
    tile: tile({ spec: { kind: 'sensor', id: 't-1', deviceId: 'air', size: 'single', capabilityId: 'measure_co2', showCapabilityTitle: false } }),
  });
  await flush(element);
  const order = [...element.shadowRoot!.querySelectorAll('section > h3, mh-show-rules, mh-screens-part, mh-gesture-part, mh-limit-part')].map((el) => (el.localName === 'h3' ? el.textContent : el.localName));
  expect(order.slice(order.indexOf('mh-show-rules'))).toEqual(['mh-show-rules', 'mh-screens-part', 'mh-gesture-part', 'mh-limit-part', 'Breedte', 'Hoogte']);
});

test('the big one at the top is on every screen: its window has nothing about that', async () => {
  const fake = camper();
  const element = await mount('mh-hero-panel', { ctx: fake.ctx, choice: null, automatic: null, board, boardName: 'Overzicht', open: true, now: 'laptop' });
  await flush(element);
  expect(deepText(element)).toContain('Blikvanger instellen');
  expect(deepAll(element, 'mh-screens-part')).toEqual([]);
});

test('with only the keyboard the screens of a tile are chosen', async () => {
  const element = await WINDOWS['a tile']!();
  element.now = 'laptop';
  await flush(element);
  const [first] = deepAll(deep(element, 'mh-screens-part'), '[role="checkbox"]');
  first!.focus();
  // a real button: Enter and space press it by themselves, and nothing here takes them away
  expect([first!.localName, key(first!, 'Enter').defaultPrevented, key(first!, ' ').defaultPrevented]).toEqual(['button', false, false]);
});
