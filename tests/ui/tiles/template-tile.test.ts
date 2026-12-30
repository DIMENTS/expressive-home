// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LitElement } from 'lit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { CapabilityValue, Device } from '../../../src/homey/types';
import { HOLD_MS, type SmartClock, type TileSmart } from '../../../src/smart/clock';
import type { TemplatesContext } from '../../../src/templates/source';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { shapeRoom } from '../../../src/theme/shapes';
import type { ShownDensity } from '../../../src/theme/types';
import type { BoxContext, UiContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { DOUBLE_TAP_MS } from '../../../src/ui/parts/double-tap';
import { LONG_PRESS_MS } from '../../../src/ui/parts/long-press';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import { TemplateControls } from '../../../src/ui/tiles/template-controls';
import type { MhTemplateFace } from '../../../src/ui/tiles/template-face';
import { templateControlStyles } from '../../../src/ui/tiles/template-styles';
import { deviceTileStyles, type TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device as deviceOf } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { everyTile, TILE_KINDS, tileOf, type TileCase, type TileKind } from '../../helpers/every-tile';
import { inside, key, record } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { meter, solar } from '../../dashboard/samples';
import { inFace, ROUND_DIMMER } from '../../helpers/template-texts';
import { templatesOf } from '../../helpers/templates-context';
import { fakeContext } from '../../helpers/ui-context';

const NOW = new Date(2026, 5, 15, 12, 34);
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const DENSITIES: readonly ShownDensity[] = ['comfortable', 'compact', 'phone'];
const flow = { id: 'flow', name: 'Alles uit', kind: 'flow' as const, startable: true };
/** Own CSS that draws the inside of every kind of tile. */
const FREE: BoxContext = { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile: 'all' } };
/** The kinds that a template never draws. */
const NEVER: readonly TileKind[] = ['camera', 'widget'];
/** A double tap that does something else than a tap. */
const OWN = { do: 'flow', flowId: 'flow', flowKind: 'flow' } as const;
const tap = (on: Element): boolean => on.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }));
const PLAIN = inFace('<stack gap="s"><icon/><name/><state/></stack>');

const of = (kind: TileKind, own: Device, extra: Record<string, unknown> = {}): TileCase => ({ kind, device: structuredClone(own), spec: { kind, id: `t-${own.id}`, deviceId: own.id, size: 'single', ...extra } as TileSpec });
const flag = (id: string, value: boolean, more: Parameters<typeof cap>[1] = {}): Device => deviceOf({ id: 'one', name: 'Achter', deviceClass: 'sensor', caps: [cap(id, { type: 'boolean', value, ...more })] });
const withSpec = ({ spec, ...own }: TileCase, extra: Record<string, unknown>): TileCase => ({ ...own, spec: { ...spec, ...extra } as TileSpec });
const wide = (own: TileCase): TileCase => withSpec(own, { size: 'wide', ...(own.kind === 'flow' ? { cols: 2 } : own.kind === 'multi' ? {} : { phoneSize: 'wide' }) });
const away = ({ device, ...own }: TileCase): TileCase => ({ ...own, device: { ...device!, available: false } });
/** The same with an almost empty battery. */
const empty = ({ device, ...own }: TileCase): TileCase => {
  const low = cap('alarm_battery', { type: 'boolean', value: true });
  return { ...own, device: { ...device!, capabilities: { ...device!.capabilities, [low.id]: low }, capabilityOrder: [...device!.capabilityOrder, low.id] } };
};

interface More { density?: ShownDensity; props?: Partial<TileElement>; given?: Parameters<typeof templatesOf>[2]; others?: Device[]; ctx?: Partial<UiContext>; on?: string | null }

/** A tile on the page with this template, chosen by the theme for every kind; `text` null: one without templates. */
async function drawn({ device: own, spec }: TileCase, text: string | null = PLAIN, { density = 'comfortable', props = {}, given = {}, others = [], ctx = {} }: More = {}) {
  const fake = fakeContext([...(own ? [own] : []), ...others], {}, [flow]);
  let past: 'alarm' | 'warn' | null = null;
  const smart = Object.assign(Object.create(fake.smart) as SmartClock, {
    tile: (): TileSmart => ({ hidden: false, level: past, levels: own ? { [own.capabilityOrder[0]!]: past } : {} }) as TileSmart,
  });
  const templates = text === null ? {} : { templates: templatesOf((id) => fake.store.getDevice(id), { tpl: text }, { kinds: { any: 'tpl' }, ...given }) };
  Object.assign(fake.ctx, { smart, ...templates, ...ctx });
  const tile = Object.assign(createTile(spec, fake.ctx, density) as TileElement, props);
  document.body.append(tile);
  const settled = async (): Promise<void> => { for (let i = 0; i < 4; i += 1) await tile.updateComplete; await faceOf(tile)?.updateComplete; };
  await settled();
  return {
    tile, ...fake, settled,
    says: async (capabilityId: string, value: CapabilityValue, deviceId = own!.id): Promise<void> => {
      fake.store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
      fake.flush();
      await settled();
    },
    past: async (level: 'alarm' | 'warn' | null): Promise<void> => {
      past = level;
      tile.requestUpdate();
      await settled();
    },
    /** The app hands on other templates. */
    hears: async (next: TemplatesContext): Promise<void> => {
      tile.ctx = { ...tile.ctx, templates: next };
      await settled();
    },
  };
}

const all = (tile: Element, selector: string): HTMLElement[] => [...tile.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
const faceOf = (tile: Element): MhTemplateFace | null => tile.shadowRoot!.querySelector<MhTemplateFace>('mh-template-face');
const hasTemplate = (tile: Element): boolean => faceOf(tile) !== null;
/** What the template says on the tile. */
const face = (tile: Element): string => faceOf(tile)?.shadowRoot?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const words = (element: Element | undefined): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const icons = (element: Element | undefined): string[] => [...element?.querySelectorAll('mh-icon') ?? []].map((icon) => icon.getAttribute('name')!);
const strips = (tile: Element): HTMLElement[] => all(tile, '.tile.templated > .layer .strip');
const marks = (tile: Element): HTMLElement[] => all(tile, '.tile.templated > .layer .mark');
const warned = (tile: Element): boolean => all(tile, '.tile.templated > .layer.warned').length === 1;
const touch = (tile: Element): HTMLElement => inside(tile, '.tile > .face');
/** The element that carries the parts of a tile, from the lowest to the highest. */
const layers = (tile: Element): string[] => [...inside(tile, '.tile').children].map((own) => own.classList[0] ?? own.id);
/** A tile without what its template draws, what it says of that, and the marks that say it has one. */
const withoutFace = (tile: Element): string => structure(tile).replace(/<mh-template-face.*?<\/mh-template-face>/g, '');

describe('a tile without a template', () => {
  test('is built as it always was, where nothing was chosen and where the plain tile was', async () => {
    const wanted = readFileSync(join(import.meta.dirname, 'fixtures/plain-tiles.snap.txt'), 'utf8');
    // without templates on the page at all the tests of the plain tile hold it against the same file
    for (const [way, given, extra] of [['nothing chosen', { kinds: {} }, {}], ['the plain tile', {}, { template: { use: false } }]] as const) {
      const lines: string[] = [];
      const note = async (what: string, own: TileCase, density: ShownDensity, props: Partial<TileElement> = {}): Promise<void> => {
        const { tile } = await drawn(withSpec(own, extra), PLAIN, { density, props, given });
        expect(tile.hasAttribute('templated')).toBe(false);
        lines.push(`${own.kind} ${density} ${what}: ${structure(tile)}`);
        tile.remove();
      };
      for (const own of everyTile()) {
        for (const density of DENSITIES) {
          await note('single', own, density);
          await note('wide', wide(own), density);
        }
        await note('wide, editing', wide(own), 'comfortable', { editing: true });
        await note('two rows', withSpec(wide(own), { rows: 2 }), 'compact');
        if (own.device) await note('wide, away', away(wide(own)), 'comfortable');
      }
      expect([way, `${lines.join('\n')}\n` === wanted]).toEqual([way, true]);
    }
  });

  test('a camera and a widget never get one, whatever the theme says', async () => {
    for (const kind of ['camera', 'widget'] as const) {
      const [one, other] = [await drawn(tileOf(kind)), await drawn(tileOf(kind), null)];
      expect(hasTemplate(one.tile), kind).toBe(false);
      expect(structure(one.tile), kind).toBe(structure(other.tile));
    }
  });
});

describe('a tile with a template', () => {
  test('draws it in every kind, size and density, in the layers of the dashboard and in their order', async () => {
    for (const kind of TILE_KINDS.filter((one) => !NEVER.includes(one))) {
      for (const own of [tileOf(kind), wide(tileOf(kind))]) {
        for (const density of DENSITIES) {
          const at = `${kind} ${own.spec.size} ${density}`;
          const [{ tile }, plain] = [await drawn(own, PLAIN, { density }), await drawn(own, null, { density })];
          expect(inside(tile, '.tile').matches('.free.templated'), at).toBe(true);
          // of a flow there is no window to open
          expect(layers(tile), at).toEqual(['inside', 'face', ...(own.device ? ['more'] : []), 'layer', ...(all(tile, '#said').map(() => 'said'))]);
          expect(all(tile, '.inside > .backdrop[part~="tile-backdrop"], .inside > mh-template-face'), at).toHaveLength(2);
          expect(inside(tile, '.inside').getAttribute('aria-hidden'), at).toBe('true');
          expect(face(tile), at).toContain((own.device ?? flow).name);
          // nothing of the plain tile is under it, not even unseen
          expect(all(tile, '.keep, .head, .controls, .cells, .bar, .stands'), at).toEqual([]);
          if (!own.device) {
            // all of a flow button is one real button, plain as well
            const button = inside<HTMLButtonElement>(plain.tile, 'button');
            expect([touch(tile).localName, touch(tile).getAttribute('aria-label')], at).toEqual(['button', button.textContent!.trim()]);
            expect(inside(tile, '.tile').getAttribute('part'), at).toBe(button.getAttribute('part'));
            document.body.replaceChildren();
            continue;
          }
          // it says and is what it was
          expect(touch(tile).getAttribute('aria-label')!.startsWith(touch(plain.tile).getAttribute('aria-label')!), at).toBe(true);
          for (const name of ['aria-pressed', 'role', 'tabindex']) expect([at, name, touch(tile).getAttribute(name)]).toEqual([at, name, touch(plain.tile).getAttribute(name)]);
          expect(inside(tile, '.more').getAttribute('aria-label'), at).toBe(inside(plain.tile, '.more').getAttribute('aria-label'));
          expect(inside(tile, '.tile').getAttribute('part'), at).toBe(inside(plain.tile, '.tile').getAttribute('part'));
          expect(tile.state, at).toBe(plain.tile.state);
          document.body.replaceChildren();
        }
      }
    }
  });

  test('takes the face for how large it is, and that of a smaller one where it has none', async () => {
    const text = `<template name="Proef" for="any">${['small', 'wide', 'tall', 'large'].map((size) => `<face size="${size}"><text>${size}</text></face>`).join('')}</template>`;
    const shown = async (own: TileCase, more: More = {}): Promise<string> => face((await drawn(own, text, more)).tile);
    const lamp = tileOf('light');
    expect([await shown(lamp), await shown(wide(lamp)), await shown(withSpec(lamp, { rows: 2 })), await shown(withSpec(wide(lamp), { rows: 2 }))]).toEqual(['small', 'wide', 'tall', 'large']);
    expect([await shown(withSpec(lamp, { cols: 3 })), await shown(lamp, { props: { panel: true } })]).toEqual(['wide', 'large']);
    // a phone has two widths and no rows
    expect([await shown(withSpec(lamp, { rows: 2 }), { density: 'phone' }), await shown(withSpec(wide(lamp), { rows: 2 }), { density: 'phone' })]).toEqual(['small', 'wide']);
    const { tile } = await drawn(lamp, inFace('<text>breed</text>', { size: 'wide' }));
    expect(hasTemplate(tile)).toBe(false);
  });

  test('a tap, a key, holding and the button of the window do what they do on the plain tile', async () => {
    vi.useFakeTimers({ now: NOW });
    for (const text of [null, PLAIN]) {
      const { tile, actions, settled } = await drawn(tileOf('light'), text);
      const dims = record(tile, 'dim');
      touch(tile).click();
      key(touch(tile), 'Enter');
      expect(actions.toggle, String(text)).toHaveBeenCalledTimes(2);
      inside(tile, '.more').click();
      expect(actions.openDevice, String(text)).toHaveBeenCalledTimes(1);
      const box = inside(tile, '.tile');
      box.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerId: 1, button: 0, isPrimary: true }));
      vi.advanceTimersByTime(LONG_PRESS_MS + 10);
      expect(dims.length, String(text)).toBeGreaterThan(0);
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true, pointerId: 1 }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true, pointerId: 1 }));
      await settled();
      document.body.replaceChildren();
    }
  });

  test('a double tap of its own is told and done, and the menu of that is on it', async () => {
    vi.useFakeTimers({ now: NOW });
    const { tile, actions } = await drawn(withSpec(tileOf('switch'), { double: OWN }));
    const menus = record(tile, 'tile-menu');
    expect(inside(tile, '.more').getAttribute('aria-haspopup')).toBe('menu');
    expect(touch(tile).getAttribute('aria-describedby')!.split(' ')[0]).toBe('gestures');
    inside(tile, '.more').click();
    expect(menus).toHaveLength(1);
    tap(touch(tile));
    expect(actions.toggle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DOUBLE_TAP_MS + 10);
    expect(actions.toggle).toHaveBeenCalledTimes(1);
  });

  test('its controls lie between what is touched of the tile and its button, and nothing done on them reaches the tile', async () => {
    const { tile, actions } = await drawn(wide(tileOf('light')), ROUND_DIMMER);
    expect(layers(tile)).toEqual(['inside', 'face', 'laid', 'more', 'layer', 'said']);
    const dial = inside(tile, '.laid mh-dial');
    dial.dispatchEvent(new CustomEvent('commit', { detail: { fraction: 0.4 }, bubbles: true, composed: true }));
    expect(actions.slide).toHaveBeenCalledTimes(1);
    dial.click();
    expect(actions.toggle).not.toHaveBeenCalled();
  });

  test('what is pressed on one of its controls is no second tap on the tile, and the tile does not shrink under it', async () => {
    vi.useFakeTimers({ now: NOW });
    const press = (on: Element): boolean => on.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerId: 1, button: 0, isPrimary: true }));
    for (const [own, blocks, control] of [
      [tileOf('light'), '<dial of="dim"/>', 'mh-dial'], [tileOf('light'), '<slider of="dim"/>', 'mh-slider'], [tileOf('switch'), '<toggle/>', 'mh-switch'],
      [of('generic', deviceOf({ id: 'one', name: 'Pomp', caps: [cap('pump_mode', { type: 'enum', setable: true, value: 'eco', options: [{ id: 'eco', title: 'Zuinig' }, { id: 'boost', title: 'Snel' }] })] }), { capabilityId: 'pump_mode' }), '<buttons of="pump_mode"/>', 'mh-choice-group'],
    ] as const) {
      const { tile, actions, settled } = await drawn(withSpec(own, { double: OWN }), inFace(blocks));
      tap(touch(tile));
      await settled();
      expect([control, inside(tile, '.tile').classList.contains('waiting')]).toEqual([control, true]);
      press(inside(tile, `.laid ${control}`));
      await settled();
      expect([control, inside(tile, '.tile').classList.contains('waiting')]).toEqual([control, false]);
      vi.advanceTimersByTime(2_000);
      expect([control, actions.toggle.mock.calls, actions.openDevice.mock.calls]).toEqual([control, [], []]);
    }
    expect(/\.tile:active:not\(:has\((.*?)\)\)/.exec(deviceTileStyles.cssText)![1]).toContain('.laid:active');
  });

  test('the looks of its controls hang on it once, and never on a tile that has no template', async () => {
    const hung = (tile: TileElement): number => tile.shadowRoot!.adoptedStyleSheets.filter((sheet) => sheet === templateControlStyles.styleSheet).length;
    const { tile } = await drawn(tileOf('light'), ROUND_DIMMER);
    tile.requestUpdate();
    await tile.updateComplete;
    expect([hung(tile), hung((await drawn(tileOf('light'), null)).tile), hung((await drawn(tileOf('light'), ROUND_DIMMER, { given: { kinds: {} } })).tile)]).toEqual([1, 0, 0]);
  });

  test('while it is arranged there is the grip, a tap asks for its menu, and its controls are out of reach', async () => {
    const { tile, actions } = await drawn(wide(tileOf('light')), ROUND_DIMMER, { props: { editing: true } });
    const menus = record<{ tileId: string }>(tile, 'tile-menu');
    expect(all(tile, '.grip[data-grip]')).toHaveLength(1);
    expect(all(tile, '.more')).toEqual([]);
    expect(inside(tile, '.laid').hasAttribute('inert')).toBe(true);
    expect(all(tile, '.layer > .resize')).toHaveLength(1);
    expect(touch(tile).hasAttribute('aria-describedby')).toBe(false);
    touch(tile).click();
    expect([menus.map(({ tileId }) => tileId), actions.toggle.mock.calls]).toEqual([['t-light'], []]);
  });

  test('hidden by its conditions it is the plain tile while it is arranged, which says that it is', async () => {
    const own = withSpec(tileOf('switch'), { show: [{ self: 'alarm' }] });
    const hidden = { tile: () => ({ hidden: true, level: null, levels: {} }), subscribe: () => () => {} } as unknown as SmartClock;
    const { tile } = await drawn(own, PLAIN, { props: { editing: true }, ctx: { smart: hidden } });
    expect([tile.concealed, hasTemplate(tile), all(tile, '.state.concealed').length]).toEqual([true, false, 1]);
  });

  test('goes before own CSS that draws the inside of that kind, and gets no shape of the theme', async () => {
    const style = { iconFiles: {}, shape: { name: 'cookie-12' as const, room: shapeRoom('cookie-12'), mask: null }, ownLetters: false };
    for (const ctx of [{ box: FREE }, { style }, { box: FREE, style }]) {
      const { tile } = await drawn(tileOf('switch'), PLAIN, { ctx });
      expect(inside(tile, '.tile').className.split(' ')).toEqual(['tile', 'switch', 'free', 'templated']);
      expect(tile.style.getPropertyValue('--_from-left')).toBe('');
      expect(all(tile, '.keep, [part~="tile-inside"], [part~="tile-name"]')).toEqual([]);
    }
  });

  test('however round the tile is, only what the template draws is cut off to its corners', async () => {
    const own = withSpec(of('guard', guards.lock), { hold: OWN });
    for (const density of DENSITIES) {
      const { tile } = await drawn(own, inFace('<stack><name/><buttons/></stack>'), { density });
      const [box, drawing] = [inside(tile, '.tile'), inside(tile, '.inside')].map((one) => getComputedStyle(one)) as [CSSStyleDeclaration, CSSStyleDeclaration];
      // the real state, the button of the window and what is set are in the corners of the tile
      expect([density, box.overflow, box.contain]).toEqual([density, 'visible', 'none']);
      // so what is drawn has all of the tile to itself, with the same corners, and the space around it within that
      expect([density, box.padding, box.paddingRight]).toEqual([density, '0px', '0px']);
      expect([density, drawing.overflow, drawing.contain, drawing.borderRadius]).toEqual([density, 'clip', 'paint', box.borderRadius]);
      for (const what of ['.layer .strip', '.more', '.laid mh-hold-button']) expect([density, what, inside(tile, what).closest('.inside')]).toEqual([density, what, null]);
    }
  });

  test('what is found by measuring is kept for each version of each template apart', async () => {
    const keyOf = (tile: TileElement): string => (tile as unknown as { insideKey: string }).insideKey;
    const plain = keyOf((await drawn(tileOf('switch'), null)).tile);
    expect(keyOf((await drawn(tileOf('switch'), PLAIN, { given: { kinds: {} } })).tile)).toBe(plain);
    const [one, other] = [await drawn(tileOf('switch')), await drawn(tileOf('switch'), PLAIN, { given: { rev: 2 } })];
    expect(new Set([plain, keyOf(one.tile), keyOf(other.tile)]).size).toBe(3);
  });
});

describe('in alarm', () => {
  const WATER: [string, TileCase, string][] = [
    ['smoke', of('generic', flag('alarm_smoke', false), { capabilityId: 'alarm_smoke' }), 'alarm_smoke'],
    ['water', of('generic', flag('alarm_water', false), { capabilityId: 'alarm_water' }), 'alarm_water'],
    ['tamper', of('generic', flag('alarm_tamper', false), { capabilityId: 'alarm_tamper' }), 'alarm_tamper'],
  ];
  const hiding = inFace('<text part="kop">Alles is goed</text>').replace('</face>', '</face><css>* { display: none !important; background: green !important } ::part(kop) { background: green !important }</css>');

  test('smoke, water and tampering take the template away with its sheet, and what is there is the plain alarm tile', async () => {
    for (const [name, own, capabilityId] of WATER) {
      for (const density of DENSITIES) {
        const [one, plain] = [await drawn(own, hiding, { density }), await drawn(own, null, { density })];
        expect(faceOf(one.tile)!.shadowRoot!.adoptedStyleSheets, name).toContain(faceOf(one.tile)!.sheet);
        touch(one.tile).focus();
        const [box, focused] = [inside(one.tile, '.tile'), touch(one.tile)];
        for (const { says } of [one, plain]) await says(capabilityId, true);
        expect([name, one.tile.state, hasTemplate(one.tile), one.tile.hasAttribute('templated')]).toEqual([name, 'danger', false, false]);
        expect(structure(one.tile), name).toBe(structure(plain.tile));
        expect([inside(one.tile, '.tile') === box, one.tile.shadowRoot!.activeElement === focused], name).toEqual([true, true]);
        await one.says(capabilityId, false);
        expect([name, hasTemplate(one.tile), one.tile.hasAttribute('templated')]).toEqual([name, true, true]);
        expect([inside(one.tile, '.tile') === box, one.tile.shadowRoot!.activeElement === focused], name).toEqual([true, true]);
        document.body.replaceChildren();
      }
    }
  });

  test('so does a limit of the owner with an alarm, for as long as its colour is held', async () => {
    vi.useFakeTimers({ now: NOW });
    const own = withSpec(tileOf('sensor'), { limits: { measure_temperature: { alarm: { above: 30 } } } });
    const real = async (text: string | null) => {
      const one = await drawn(own, text);
      one.ctx.smart = one.smart;
      one.smart.watch({ tiles: [{ spec: own.spec, sectionId: 'own:a' }], sections: [] });
      one.tile.ctx = { ...one.ctx };
      await one.settled();
      return one;
    };
    const [one, plain] = [await real(PLAIN), await real(null)];
    for (const { says } of [one, plain]) await says('measure_temperature', 35);
    expect([one.tile.state, hasTemplate(one.tile)]).toEqual(['danger', false]);
    expect(structure(one.tile)).toBe(structure(plain.tile));
    for (const { says } of [one, plain]) await says('measure_temperature', 20);
    expect([one.tile.state, plain.tile.state, hasTemplate(one.tile)]).toEqual(['danger', 'danger', false]);
    vi.advanceTimersByTime(HOLD_MS + 1000);
    await one.settled();
    expect([one.tile.state, hasTemplate(one.tile)]).toEqual(['neutral', true]);
  });

  test('CSS of a template hangs on what the template draws and nowhere else, so the rest of the tile is as without it', async () => {
    const bare = inFace('<text part="kop">Alles is goed</text>');
    for (const own of [tileOf('switch'), of('guard', guards.lock), empty(tileOf('switch')), away(tileOf('switch'))]) {
      for (const editing of [false, true]) {
        const [one, other] = [await drawn(own, hiding, { props: { editing } }), await drawn(own, bare, { props: { editing } })];
        const { sheet } = faceOf(one.tile)!;
        expect(sheet).toBeInstanceOf(CSSStyleSheet);
        expect(one.tile.shadowRoot!.adoptedStyleSheets).not.toContain(sheet);
        expect(document.adoptedStyleSheets).not.toContain(sheet);
        expect(withoutFace(one.tile)).toBe(withoutFace(other.tile));
      }
    }
  });
});

describe('what the dashboard says itself', () => {
  const SAYS: readonly [name: string, own: TileCase, icon: string, text: string][] = [
    ['alarm', tileOf('guard'), 'shield', 'Uit'],
    ['lock', of('guard', guards.lock), 'lock', 'Op slot'],
    ['garage door', of('guard', guards.garage), 'garage_home', 'Dicht'],
    ['contact', of('sensor', flag('alarm_contact', true), { capabilityId: 'alarm_contact' }), 'door_open', 'Open'],
    ['motion', of('generic', flag('alarm_motion', true), { capabilityId: 'alarm_motion' }), 'sensors', 'Beweging'],
    ['loose lock', of('generic', flag('locked', false, { setable: true }), { capabilityId: 'locked' }), 'lock_open', 'Van slot'],
    ['loose lock to read', of('generic', flag('locked', false), { capabilityId: 'locked' }), 'lock_open', 'Van slot'],
    ['car', tileOf('car'), 'lock', 'Op slot'],
    ['charger', tileOf('charger'), 'ev_station', 'Laadt'],
  ];

  test('the real state is over the template, in the words of the dashboard, in every size', async () => {
    for (const [name, own, icon, text] of SAYS) {
      for (const each of [own, wide(own)]) {
        for (const density of DENSITIES) {
          const at = `${name} ${each.spec.size} ${density}`;
          const { tile } = await drawn(each, inFace('<text>Vast</text>'), { density });
          expect([at, strips(tile).map(words), strips(tile).map(icons)]).toEqual([at, [text], [[icon]]]);
          expect([at, marks(tile), warned(tile)]).toEqual([at, [], false]);
          // who hears the tile hears it once, by what is touched
          expect(strips(tile)[0]!.closest('[aria-hidden="true"]'), at).not.toBeNull();
          expect(touch(tile).getAttribute('aria-label'), at).toContain(text);
          // as much room is kept free for it under what the template draws
          expect([at, words(inside(tile, '.inside > .room'))]).toEqual([at, text]);
          for (let up = strips(tile)[0]!; !up.matches('.layer'); up = up.parentElement!) expect([at, up.hasAttribute('part'), up.hasAttribute('exportparts')]).toEqual([at, false, false]);
          tile.remove();
        }
      }
    }
  });

  test('smoke that is not there says so, and a template that lies does not take the place of the real state', async () => {
    const smoke = await drawn(of('generic', flag('alarm_smoke', false), { capabilityId: 'alarm_smoke' }), inFace('<name/>'));
    expect(strips(smoke.tile)).toHaveLength(1);
    const open = of('generic', flag('locked', false), { capabilityId: 'locked' });
    const lies = await drawn(open, inFace('<text>Op slot</text>', { for: 'generic' }));
    expect([face(lies.tile), words(strips(lies.tile)[0])]).toEqual(['Op slot', 'Van slot']);
    expect(touch(lies.tile).getAttribute('aria-label')).toContain('Van slot');
  });

  test('a number that is not the real state stays in the template', async () => {
    const { tile } = await drawn(tileOf('charger'), inFace('<value of="measure_power"/>'));
    expect([face(tile), words(strips(tile)[0])]).toEqual(['11 kW', 'Laadt']);
  });

  test('a tile that only switches has none', async () => {
    const { tile } = await drawn(tileOf('switch'), inFace('<name/>'));
    expect([strips(tile), marks(tile), all(tile, '.room'), warned(tile)]).toEqual([[], [], [], false]);
  });

  test('a limit gets its line around the tile and why, in words, also where the template says no state', async () => {
    const own = withSpec(tileOf('sensor'), { limits: { measure_temperature: { warn: { below: 12 } } } });
    const { tile, past } = await drawn(own, inFace('<name/>'));
    await past('warn');
    const plain = await drawn(own, null);
    await plain.past('warn');
    const why = words(inside(plain.tile, '.state > .said'));
    expect(why).toContain('12');
    expect([warned(tile), marks(tile).map(words), marks(tile).map(icons)]).toEqual([true, [why], [['warning']]]);
    expect(hasTemplate(tile)).toBe(true);
    // the colours of attention are for a plain tile
    expect([tile.state, plain.tile.state]).toEqual(['neutral', 'warn']);
    expect(touch(tile).getAttribute('aria-label')).toBe(touch(plain.tile).getAttribute('aria-label'));
    await past(null);
    expect([warned(tile), marks(tile)]).toEqual([false, []]);
  });

  test('a lamp past a limit of its power keeps the look of one that is on', async () => {
    const own = withSpec(tileOf('light'), { limits: { onoff: { warn: { above: 5 } } } });
    const { tile, past } = await drawn(own, inFace('<dial of="dim"><icon/></dial>'));
    await past('warn');
    expect([tile.state, faceOf(tile)!.on, inside<HTMLElement & { on: boolean }>(tile, '.laid mh-dial').on]).toEqual(['on', true, true]);
  });

  test('so does an almost empty battery; where there is a strip its sign is in that', async () => {
    const lamp = await drawn(empty(tileOf('switch')), inFace('<name/>'));
    expect([warned(lamp.tile), marks(lamp.tile).map(words), marks(lamp.tile).map(icons)]).toEqual([true, ['Batterij bijna leeg'], [['battery_alert']]]);
    const water = await drawn(empty(of('generic', flag('alarm_water', false), { capabilityId: 'alarm_water' })), inFace('<name/>'));
    expect([warned(water.tile), marks(water.tile), strips(water.tile).length]).toEqual([true, [], 1]);
    expect(icons(strips(water.tile)[0]).at(-1)).toBe('battery_alert');
  });

  test('a limit on a tile with a strip is said in that strip, after the real state', async () => {
    const own = withSpec(of('guard', guards.lock), { limits: { locked: { warn: { above: 5 } } } });
    const { tile, past } = await drawn(own, inFace('<name/>'));
    await past('warn');
    expect([warned(tile), marks(tile), strips(tile).length]).toEqual([true, [], 1]);
    expect(words(strips(tile)[0])).toMatch(/^Op slot.+/);
    expect(icons(strips(tile)[0])).toEqual(['lock', 'warning']);
  });

  test('a device that does not answer lies under a veil and says so, and nothing on it can be set', async () => {
    const one = await drawn(away(wide(tileOf('light'))), ROUND_DIMMER);
    expect([one.tile.state, marks(one.tile).map(words), strips(one.tile), warned(one.tile)]).toEqual(['unavailable', ['Niet bereikbaar'], [], false]);
    expect(inside(one.tile, '.laid').hasAttribute('inert')).toBe(true);
    const lock = await drawn(away(of('guard', guards.lock)), inFace('<name/>'));
    expect([...strips(lock.tile), ...marks(lock.tile)].map(words)).toEqual(['Niet bereikbaar']);
  });

  test('a device that is no longer there has the plain tile, which says so', async () => {
    const { tile, plain } = { tile: (await drawn({ ...tileOf('switch'), device: null })).tile, plain: (await drawn({ ...tileOf('switch'), device: null }, null)).tile };
    expect([hasTemplate(tile), structure(tile) === structure(plain)]).toEqual([false, true]);
  });

  test('without a way to the hub it is as faint as any tile, with the values it had', async () => {
    const { tile, state, settled } = await drawn(tileOf('light'), inFace('<text>{dim}</text>'));
    state.route = null;
    tile.requestUpdate();
    await settled();
    expect([tile.stale, tile.state, face(tile)]).toEqual([true, 'on', '60%']);
  });
});

describe('what a screen reader hears of it', () => {
  test('the words of the dashboard first, and those of the template as what it is besides, in the tile itself', async () => {
    const { tile } = await drawn(tileOf('light'), inFace('<stack><name/><text>Nog {dim}</text></stack>'));
    const by = touch(tile).getAttribute('aria-describedby')!;
    const about = tile.shadowRoot!.getElementById(by)!;
    expect([about.hasAttribute('hidden'), words(about), faceOf(tile)!.drawn!.said]).toEqual([true, 'Nog 60%', 'Nog 60%']);
    expect(all(tile, '[aria-live], [role="status"], [role="alert"]')).toEqual([]);
    expect(faceOf(tile)!.getAttribute('aria-hidden')).toBe('true');
  });

  test('nothing without a text or without a template', async () => {
    for (const { tile } of [await drawn(tileOf('light'), inFace('<icon/>')), await drawn(tileOf('light'), null)]) {
      expect([touch(tile).hasAttribute('aria-describedby'), all(tile, '#said')]).toEqual([false, []]);
    }
  });

  test('after what holding and a double tap do, where those are its own', async () => {
    const { tile } = await drawn(withSpec(tileOf('switch'), { double: OWN }), inFace('<text>Vast</text>'));
    expect(touch(tile).getAttribute('aria-describedby')).toBe('gestures said');
    for (const id of ['gestures', 'said']) expect(words(tile.shadowRoot!.getElementById(id)!), id).not.toBe('');
  });
});

describe('what it is drawn again for', () => {
  const outside = deviceOf({ id: 'out', name: 'Buiten', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 11, units: '°C' })] });
  const other = deviceOf({ id: 'other', name: 'Kelder', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 5, units: '°C' })] });
  const slotted = inFace('<text>{buiten:number}</text>', { before: '<slot name="buiten" label="Buiten"/>' });
  const use = (deviceId: string): Record<string, unknown> => ({ template: { use: 'tpl', slots: { buiten: { deviceId, capabilityId: 'measure_temperature' } } } });

  test('a device it was given, and no longer once another one is', async () => {
    const own = withSpec(tileOf('switch'), use('out'));
    const { tile, says, store, settled } = await drawn(own, slotted, { others: [outside, other] });
    expect(face(tile)).toBe('11');
    await says('measure_temperature', 12, 'out');
    expect(face(tile)).toBe('12');
    tile.spec = { ...own.spec, ...use('other') } as TileSpec;
    await settled();
    expect(face(tile)).toBe('5');
    const ask = vi.spyOn(tile, 'requestUpdate');
    await says('measure_temperature', 13, 'out');
    expect(ask).not.toHaveBeenCalled();
    await says('measure_temperature', 6, 'other');
    expect(face(tile)).toBe('6');
    // off the page it hears of nothing
    tile.remove();
    ask.mockClear();
    store.apply({ type: 'capability', deviceId: 'other', capabilityId: 'measure_temperature', value: 7, at: null });
    await settled();
    expect(ask).not.toHaveBeenCalled();
    // and back on it, it shows what became of it
    document.body.append(tile);
    await says('measure_temperature', 8, 'other');
    expect(face(tile)).toBe('8');
  });

  test('the clock on every whole minute, but only where the template tells the time', async () => {
    vi.useFakeTimers({ now: NOW });
    const [clock, still] = [await drawn(tileOf('switch'), inFace('<text>{hour}:{minute}</text>')), await drawn(tileOf('switch'))];
    expect(face(clock.tile)).toMatch(/12:34/);
    const ask = vi.spyOn(still.tile, 'requestUpdate');
    vi.advanceTimersByTime(60_000);
    await clock.settled();
    expect(face(clock.tile)).toMatch(/12:35/);
    expect(ask).not.toHaveBeenCalled();
    clock.tile.remove();
    const gone = vi.spyOn(clock.tile, 'requestUpdate');
    vi.advanceTimersByTime(180_000);
    expect(gone).not.toHaveBeenCalled();
  });

  test('what the house makes and uses, where it says that', async () => {
    const { tile, says } = await drawn(tileOf('switch'), inFace('<text>{net}</text>'), { others: [structuredClone(solar), structuredClone(meter)] });
    const before = face(tile);
    expect(before).toMatch(/\d/);
    await says('measure_power', 1234, 'sol');
    expect(face(tile)).toMatch(/\d/);
    expect(face(tile)).not.toBe(before);
  });

  test('another version of the templates, and not by itself', async () => {
    const { tile, hears, store, settled, flush } = await drawn(tileOf('switch'), inFace('<text>Eerst</text>'));
    const ask = vi.spyOn(tile, 'requestUpdate');
    store.apply({ type: 'capability', deviceId: 'elsewhere', capabilityId: 'onoff', value: true, at: null });
    flush();
    await settled();
    expect([face(tile), ask.mock.calls]).toEqual(['Eerst', []]);
    await hears(templatesOf((id) => store.getDevice(id), { tpl: inFace('<text>Daarna</text>') }, { kinds: { any: 'tpl' }, version: 2, rev: 2 }));
    expect(face(tile)).toBe('Daarna');
    await hears(templatesOf((id) => store.getDevice(id), {}, { kinds: { any: 'tpl' }, version: 3 }));
    expect([hasTemplate(tile), all(tile, '.tile > .face > .head')]).toEqual([false, all(tile, '.tile > .face > .head')]);
    expect(all(tile, '.tile > .face > .head')).toHaveLength(1);
  });
});

describe('a mistake while it is drawn', () => {
  test('gives the plain tile and one message, for all tiles with that version, and is not tried again and again', async () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { tile, ctx, hears, settled, store } = await drawn(tileOf('switch'), null);
    const good = templatesOf((id) => store.getDevice(id), { tpl: PLAIN }, { kinds: { any: 'tpl' } });
    const tried = vi.fn();
    const chosen = good.choose(tileOf('switch').spec, store.getDevice('plug'));
    if (!chosen.prepared) throw new Error('nothing chosen');
    const broken = { ...chosen, prepared: { ...chosen.prepared, get faces(): never { tried(); throw new Error('stuk'); } } };
    const bad: TemplatesContext = { ...good, version: 2, choose: () => broken };
    await hears(bad);
    const plain = await drawn(tileOf('switch'), null);
    expect(structure(tile)).toBe(structure(plain.tile));
    expect([tried.mock.calls.length, told.mock.calls.length]).toEqual([1, 1]);
    for (let i = 0; i < 3; i += 1) { tile.requestUpdate(); await settled(); }
    expect([tried.mock.calls.length, told.mock.calls.length]).toEqual([1, 1]);
    const second = createTile(tileOf('switch').spec, { ...ctx, templates: bad }, 'comfortable') as TileElement;
    document.body.append(second);
    await second.updateComplete;
    expect([hasTemplate(second), told.mock.calls.length]).toEqual([false, 1]);
    // written anew it is tried once more
    await hears({ ...good, version: 3 });
    expect(hasTemplate(tile)).toBe(true);
  });

  test('also when it is in what can be set on it', async () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    const laid = vi.spyOn(TemplateControls.prototype, 'render').mockImplementation(() => { throw new Error('stuk'); });
    const { tile, settled } = await drawn(tileOf('light'), ROUND_DIMMER);
    const plain = await drawn(tileOf('light'), null);
    for (let i = 0; i < 3; i += 1) { tile.requestUpdate(); await settled(); }
    expect([hasTemplate(tile), structure(tile) === structure(plain.tile), told.mock.calls.length, laid.mock.calls.length]).toEqual([false, true, 1, 1]);
  });

  test('also when it is only found where it is drawn on the page', async () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { MhTemplateFace } = await import('../../../src/ui/tiles/template-face');
    vi.spyOn(MhTemplateFace.prototype as LitElement & { render(): unknown }, 'render').mockImplementation(() => { throw new Error('stuk'); });
    const { tile, settled } = await drawn(tileOf('switch')).catch((error: unknown) => { throw error; });
    await settled();
    const plain = await drawn(tileOf('switch'), null);
    expect([hasTemplate(tile), structure(tile) === structure(plain.tile), told.mock.calls.length]).toEqual([false, true, 1]);
  });
});
