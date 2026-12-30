// @vitest-environment happy-dom
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device, Flow } from '../../../src/homey/types';
import { createTranslate, t } from '../../../src/i18n';
import { createTemplateEditor } from '../../../src/templates/edit';
import { createTemplateScope } from '../../../src/templates/scope';
import { STARTERS, starterText } from '../../../src/templates/starters';
import type { FaceSize } from '../../../src/templates/types';
import { RUSTIG_STYLE } from '../../../src/ui/apply-theme';
import { tileView } from '../../../src/ui/model/tile-view';
import '../../../src/ui/panels/template-preview';
import { exampleFor, examplesFor, fillSlots, TILE_EVENTS, type MhTemplatePreview, type TemplateExample } from '../../../src/ui/panels/template-preview';
import { HOLD_GO_MS } from '../../../src/ui/parts/hold-button';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device as deviceOf } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { tileOf, type TileKind } from '../../helpers/every-tile';
import { inside, key, mount, record } from '../../helpers/mount';
import '../../helpers/shadow-focus';
import { inFace, ROUND_DIMMER } from '../../helpers/template-texts';
import { fakeContext } from '../../helpers/ui-context';

// a thousand values are slow here; two of them say as much
vi.mock('../../../src/theme/engine', async (real) => {
  const engine = await real<typeof import('../../../src/theme/engine')>();
  const some = ['--c-surface', '--density-tile-height'];
  return { ...engine, applyTokens: (on: Parameters<typeof engine.applyTokens>[0], tokens: Record<string, string>) => engine.applyTokens(on, Object.fromEntries(some.map((name) => [name, tokens[name]!]))) };
});

type View = MhTemplatePreview & { updateComplete: Promise<unknown> };
type Tile = TileElement<Extract<TileSpec, { deviceId: string }>>;
type Shown = Awaited<ReturnType<typeof show>>;

const words = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const LOOK = { style: RUSTIG_STYLE, seed: '#3f6837', mode: 'light' as const };
const FLOW: Flow = { id: 'flow', name: 'Welterusten', kind: 'flow', startable: true };
const GARDEN = deviceOf({ id: 'garden', name: 'Tuinhuis', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', value: 7.5, units: '°C' })] });

const draftOf = (text: string) => createTemplateEditor({ id: 'tpl-0123456789abcdef', text }).draft();

/** The preview on a tile of this kind; `extra` goes over the tile that was chosen. */
async function show(text: string, { kind = 'light', extra = {}, device: other, more = [GARDEN], translate = t, ...props }: {
  kind?: TileKind; extra?: Partial<TileSpec>; device?: Device; more?: Device[]; translate?: typeof t;
} & Partial<Pick<MhTemplatePreview, 'tiles' | 'list' | 'look' | 'house' | 'slots' | 'samples' | 'scope'>> = {}) {
  const { device: usual, spec: plain } = tileOf(kind, extra);
  const own = other ?? usual!;
  const spec = (other ? { ...plain, deviceId: other.id } : plain) as TileSpec;
  const made = fakeContext([own, ...more], {}, [FLOW]);
  const ctx = { ...made.ctx, t: translate };
  const example: TemplateExample = { spec, device: own, own: true };
  const draft = draftOf(text);
  const view = await mount<View>('mh-template-preview', { ctx, draft, example, look: LOOK, ...props });
  const shown = { ...made, ctx, view, example, device: own };
  await drawn(view);
  return shown;
}

/** The tiles are drawn, with what is in them. */
async function drawn(view: View): Promise<void> {
  await view.updateComplete;
  for (const tile of tiles(view)) {
    await tile.updateComplete;
    await (tile.shadowRoot!.querySelector('mh-template-face') as unknown as { updateComplete?: Promise<unknown> } | null)?.updateComplete;
  }
}
const tiles = (view: View): Tile[] => [...view.shadowRoot!.querySelectorAll<HTMLElement>('[data-size]')].map((place) => place.querySelector('.place')!.firstElementChild as Tile);
const tileIn = (view: View, size: FaceSize): Tile => view.shadowRoot!.querySelector(`[data-size="${size}"] .place`)!.firstElementChild as Tile;
const faceOf = (tile: Tile): string => words(tile.shadowRoot!.querySelector('mh-template-face')?.shadowRoot?.querySelector('.tpl'));
const captions = (view: View): string[] => [...view.shadowRoot!.querySelectorAll('figcaption')].map(words);
const group = (view: View, label: string): HTMLElement & { value: string } => {
  const found = [...view.shadowRoot!.querySelectorAll<HTMLElement & { label: string; value: string }>('mh-choice-group')].find((one) => one.label === label);
  if (!found) throw new Error(`no ${label}`);
  return found;
};
async function choose(view: View, label: string, value: string): Promise<void> {
  const choice = group(view, label);
  choice.value = value;
  choice.dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true }));
  await drawn(view);
}
const calls = ({ actions }: Pick<Shown, 'actions'>): string[] => Object.entries(actions).flatMap(([name, spy]) => spy.mock.calls.map(() => name));

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('the tiles', () => {
  test('are two real ones: a wide one, and a small one as on a phone', async () => {
    const { view } = await show(ROUND_DIMMER);
    const [wide, small] = tiles(view);
    expect(tiles(view).map(({ localName, density, wide: isWide }) => [localName, density, isWide])).toEqual([['mh-light-tile', 'comfortable', true], ['mh-light-tile', 'phone', false]]);
    expect([faceOf(wide!), faceOf(small!)]).toEqual(['60%LeeslampAan', '60%Leeslamp']);
    expect(captions(view)).toEqual(['Breed · laptop en tablet', 'Klein · telefoon']);
  });

  test('are also those of the other sizes that the template has a face of its own for', async () => {
    const text = '<template name="A" for="light"><face size="small"><name/></face><face size="tall large"><text>Twee rijen</text></face></template>';
    const { view } = await show(text);
    expect(captions(view)).toEqual(['Breed · laptop en tablet', 'Klein · telefoon', 'Hoog', 'Groot']);
    expect([tileIn(view, 'tall'), tileIn(view, 'large')].map((tile) => [tile.spec.rows, tile.wide, tile.density, faceOf(tile)])).toEqual([[2, false, 'comfortable', 'Twee rijen'], [2, true, 'comfortable', 'Twee rijen']]);
    expect([tileIn(view, 'wide'), tileIn(view, 'small')].map(({ dataset }) => dataset['rows'])).toEqual([undefined, undefined]);
  });

  test('stay the same ones when another text or another device is shown on them', async () => {
    const { view, ctx } = await show(ROUND_DIMMER);
    const before = tiles(view);
    view.draft = draftOf(ROUND_DIMMER.replace('was', 'laatst'));
    await drawn(view);
    expect(tiles(view)).toEqual(before);
    const spec: TileSpec = { kind: 'sensor', id: 's', size: 'single', deviceId: 'garden', capabilityId: 'measure_temperature', showCapabilityTitle: false };
    view.draft = draftOf(inFace('<value/>'));
    view.example = { spec, device: ctx.store.getDevice('garden')!, own: true };
    await drawn(view);
    expect(tiles(view).map((tile) => [tile.localName, faceOf(tile)])).toEqual([['mh-sensor-tile', '7,5 °C'], ['mh-sensor-tile', '7,5 °C']]);
  });

  test('read a text once, however often something else changes', async () => {
    const { view } = await show(ROUND_DIMMER);
    const read = (): unknown => { const { ctx, spec } = tiles(view)[0]!; return ctx.templates!.choose(spec, ctx.store.getDevice('lamp')).prepared; };
    const first = read();
    expect(first).not.toBeNull();
    await choose(view, 'Stand', 'off');
    await choose(view, 'Modus', 'dark');
    expect(read()).toBe(first);
    view.draft = draftOf(ROUND_DIMMER.replace('was', 'laatst'));
    await drawn(view);
    expect(read()).not.toBe(first);
  });

  test('are there for each of the six to begin with, in both sizes and every state', async () => {
    for (const { id, kinds } of STARTERS) {
      const text = starterText(id, t)!;
      const example = exampleFor(kinds, fakeContext([]).ctx);
      for (const mode of ['light', 'dark'] as const) {
        const view = await mount<View>('mh-template-preview', { ctx: fakeContext([]).ctx, draft: draftOf(text), example, look: { ...LOOK, mode } });
        for (const state of ['on', 'off', 'unavailable']) {
          await choose(view, 'Stand', state);
          expect([id, state, tiles(view).map((tile) => tile.shadowRoot!.querySelector('mh-template-face') !== null)]).toEqual([id, state, [true, true]]);
        }
        view.remove();
      }
    }
  });
});

describe('nothing leaves it', () => {
  /** Every name of an event that whatever a tile is made of sends, read from the code itself. */
  function sentByTiles(): string[] {
    const files = new Map<string, string>();
    const visit = (file: string): void => {
      if (files.has(file) || !existsSync(file)) return;
      const text = readFileSync(file, 'utf8');
      files.set(file, text);
      const imports = [...text.matchAll(/^(?:import|export)(?! type)[^;]*?'(\.[^']+)';/gm), ...text.matchAll(/import\('(\.[^']+)'\)/g)];
      for (const [, path] of imports) visit(`${join(dirname(file), path!)}.ts`);
    };
    visit(join(__dirname, '../../../src/ui/tiles/index.ts'));
    const names = new Set<string>();
    for (const [file, text] of files) {
      if (!file.includes('/src/ui/')) continue;
      for (const [, name] of text.matchAll(/new CustomEvent(?:<[^(]*>)?\('([a-z-]+)'/g)) names.add(name!);
      for (const [, one, other] of text.matchAll(/new CustomEvent\(\w+ \? '([a-z-]+)' : '([a-z-]+)'/g)) { names.add(one!); names.add(other!); }
      // a function that is told which one
      const told = [...text.matchAll(/new CustomEvent(?:<[^(]*>)?\((\w+)[,)]/g)].map(([, name]) => name!);
      for (const name of new Set(told)) {
        const kinds = [...text.matchAll(new RegExp(`\\(${name}: ((?:'[a-z-]+'(?: \\| )?)+)`, 'g'))];
        expect([file, name, kinds.length > 0]).toEqual([file, name, true]);
        for (const [, all] of kinds) for (const [, one] of all!.matchAll(/'([a-z-]+)'/g)) names.add(one!);
      }
    }
    return [...names].sort();
  }

  test('of all that a tile or anything in it can tell', async () => {
    const sent = sentByTiles();
    expect(sent.length).toBeGreaterThan(15);
    expect(sent).toEqual(expect.arrayContaining(['tile-flow', 'tile-menu', 'dim', 'confirm-danger', 'hold-hint', 'tile-resize', 'tile-size', 'widget-height', 'widget-leave', 'step']));
    expect(sent.filter((name) => !TILE_EVENTS.includes(name))).toEqual([]);

    const { view } = await show(ROUND_DIMMER);
    const heard: string[] = [];
    for (const name of [...TILE_EVENTS, 'select']) document.addEventListener(name, () => heard.push(name));
    for (const tile of tiles(view)) {
      for (const from of [tile, tile.shadowRoot!.querySelector('.tile')!]) for (const name of [...TILE_EVENTS, 'select']) from.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail: {} }));
    }
    expect(heard).toEqual([]);
  });

  /** Everything a finger, a mouse and a keyboard can do with a tile. */
  async function tryAll(view: View): Promise<void> {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
    for (const tile of tiles(view)) {
      const root = tile.shadowRoot!;
      const press = (on: Element, type: string, init: PointerEventInit = {}): void => { on.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, button: 0, pointerId: 1, isPrimary: true, clientX: 40, clientY: 40, ...init })); };
      const boxes = [...root.querySelectorAll<HTMLElement>('.face, .hit, .more, button, .tile')];
      expect(boxes.length).toBeGreaterThan(1);
      for (const box of boxes) {
        for (const pointerType of ['touch', 'mouse']) {
          press(box, 'pointerdown', { pointerType });
          press(box, 'pointerup', { pointerType });
          box.click();
          box.click();
          vi.advanceTimersByTime(1000);
          press(box, 'pointerdown', { pointerType });
          vi.advanceTimersByTime(3000);
          press(box, 'pointerup', { pointerType });
        }
        box.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, button: 2 }));
        for (const [name, init] of [['Enter', {}], [' ', {}], ['F10', { shiftKey: true }], ['ContextMenu', {}]] as const) key(box, name, init);
        vi.advanceTimersByTime(1000);
      }
      for (const part of root.querySelectorAll('mh-dial, mh-slider, mh-switch, mh-choice-group, mh-hold-button')) {
        for (const type of ['slide', 'commit']) part.dispatchEvent(new CustomEvent(type, { detail: { fraction: 0.2 }, bubbles: true, composed: true }));
        part.dispatchEvent(new CustomEvent('change', { detail: { checked: false, value: 'x' }, bubbles: true, composed: true }));
        for (const type of ['go', 'ask']) part.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));
        const inner = part.shadowRoot?.querySelector<HTMLElement>('button, [tabindex]');
        if (inner) {
          for (const name of ['ArrowUp', 'ArrowRight', 'Enter', ' ']) key(inner, name);
          press(inner, 'pointerdown', { pointerType: 'touch' });
          vi.advanceTimersByTime(HOLD_GO_MS + 2000);
          press(inner, 'pointerup', { pointerType: 'touch' });
        }
      }
    }
    vi.advanceTimersByTime(5000);
    vi.useRealTimers();
    await drawn(view);
  }

  const FLOWS = { do: 'flow', flowId: 'flow', flowKind: 'flow' } as const;
  const LOCK = '<template name="Slot" for="guard"><face size="small"><name/><buttons/></face></template>';

  test.each([
    ['a lamp with a dial', ROUND_DIMMER, 'light', undefined],
    ['a lamp with a slider, a switch and buttons', inFace('<slider/><toggle/>'), 'light', undefined],
    ['a lock', LOCK, 'guard', guards.lock],
    ['a thermostat', inFace('<dial/><buttons of="thermostat_mode"/>'), 'climate', undefined],
    ['a device with a button', inFace('<name/>'), 'button', undefined],
    ['a text with a mistake', inFace('<nmae/>'), 'light', undefined],
  ] as const)('of %s that has flows of its own, whatever is done with it', async (_name, text, kind, device) => {
    const shown = await show(text, { kind, extra: { tap: FLOWS, hold: FLOWS, double: FLOWS, show: [], screens: ['wall'] }, ...(device ? { device: structuredClone(device) } : {}) });
    const { view, store } = shown;
    const heard: string[] = [];
    for (const name of [...TILE_EVENTS, 'select', 'close', 'example', 'slots']) document.addEventListener(name, () => heard.push(name));
    const control = vi.spyOn(store, 'control');
    for (const tile of tiles(view)) expect([tile.spec.tap, tile.spec.hold, tile.spec.double, tile.spec.show, tile.spec.screens, tile.hasAttribute('gestures')]).toEqual([undefined, undefined, undefined, undefined, undefined, false]);
    await tryAll(view);
    expect([calls(shown), control.mock.calls, heard]).toEqual([[], [], []]);
  });

  test('of a tile of which the device cannot be reached, and on a page without a connection either', async () => {
    const shown = await show(ROUND_DIMMER);
    await choose(shown.view, 'Stand', 'unavailable');
    await tryAll(shown.view);
    shown.state.route = null;
    shown.view.ctx = { ...shown.ctx };
    await drawn(shown.view);
    expect(tiles(shown.view).map((tile) => tile.ctx.status().route)).toEqual(['local', 'local']);
    await tryAll(shown.view);
    expect(calls(shown)).toEqual([]);
  });

  test('of a choice that is made in it', async () => {
    const { view } = await show(ROUND_DIMMER);
    const heard = record(document, 'change');
    await choose(view, 'Stand', 'off');
    await choose(view, 'Modus', 'dark');
    expect(heard).toEqual([]);
  });

  test('of what a tile would tell of itself to the whole dashboard', async () => {
    const { ctx, view } = await show(ROUND_DIMMER);
    const report = vi.fn();
    view.ctx = { ...ctx, box: { report, version: 2, fell: new Set() } as never, widgets: {} as never, popups: {} as never };
    await drawn(view);
    for (const tile of tiles(view)) expect([tile.ctx.box, tile.ctx.widgets, tile.ctx.popups, tile.ctx.smart]).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('the house', () => {
  test('is followed, also after the preview was off the page', async () => {
    const { view, store, flush, device } = await show(ROUND_DIMMER, { more: [] });
    const after = async (value: number, name: string): Promise<string[]> => {
      store.apply({ type: 'capability', deviceId: 'lamp', capabilityId: 'dim', value, at: null });
      store.apply({ type: 'device', device: { ...structuredClone(device), id: name, name } });
      flush();
      await drawn(view);
      return [faceOf(tileIn(view, 'small')), ...[...inside<HTMLSelectElement>(view, 'select').options].map(words)];
    };
    expect(await after(0.3, 'Bureaulamp')).toEqual(['30%Leeslamp', 'Bureaulamp', 'Leeslamp', 'Voorbeeldapparaat']);
    view.remove();
    document.body.append(view);
    expect(await after(0.8, 'Zolder')).toEqual(['80%Leeslamp', 'Bureaulamp', 'Leeslamp', 'Zolder', 'Voorbeeldapparaat']);
  });
});

describe('the state', () => {
  test('is on, off or not reachable, whatever the device does now', async () => {
    const { view, store, flush } = await show(ROUND_DIMMER);
    expect([group(view, 'Stand').value, faceOf(tileIn(view, 'wide'))]).toEqual(['on', '60%LeeslampAan']);
    await choose(view, 'Stand', 'off');
    expect(faceOf(tileIn(view, 'wide'))).toBe('UitLeeslampwas 60%');
    expect(tiles(view).map((tile) => tile.getAttribute('state'))).toEqual(['off', 'off']);
    await choose(view, 'Stand', 'unavailable');
    expect(tiles(view).map((tile) => tile.getAttribute('state'))).toEqual(['unavailable', 'unavailable']);
    expect(store.getDevice('lamp')!.available).toBe(true);
    await choose(view, 'Stand', 'on');
    store.apply({ type: 'capability', deviceId: 'lamp', capabilityId: 'dim', value: 0.25, at: '2026-06-01T12:00:00Z' } as never);
    flush();
    await drawn(view);
    expect(faceOf(tileIn(view, 'wide'))).toBe('25%LeeslampAan');
  });
});

describe('light and dark', () => {
  const ground = (view: View): CSSStyleDeclaration => inside(view, '.ground').style;
  test('are chosen apart from the dashboard', async () => {
    const { view } = await show(ROUND_DIMMER);
    expect(group(view, 'Modus').value).toBe('light');
    const light = ground(view).getPropertyValue('--c-surface');
    await choose(view, 'Modus', 'dark');
    const dark = ground(view).getPropertyValue('--c-surface');
    expect([light, dark].every((colour) => /^#[0-9a-f]{6}$/.test(colour)) && light !== dark).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--c-surface')).toBe('');
    // the small one has the sizes of a phone besides
    const small = inside(view, '[data-size="small"] .place').style;
    expect(small.getPropertyValue('--c-surface')).toBe(dark);
    expect(small.getPropertyValue('--density-tile-height')).not.toBe(ground(view).getPropertyValue('--density-tile-height'));
  });

  test('begin with what the dashboard shows', async () => {
    const { view } = await show(ROUND_DIMMER, { look: { ...LOOK, mode: 'dark' } });
    expect(group(view, 'Modus').value).toBe('dark');
  });
});

describe('the corner of the button of the tile', () => {
  test('has a line around it that nobody reads out, and a sentence under it', async () => {
    const { view } = await show(ROUND_DIMMER);
    const corners = [...view.shadowRoot!.querySelectorAll('.place > .corner')];
    expect(corners.map((one) => one.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
    const about = inside(view, '.about');
    expect([words(about), about.querySelector('.mark')!.getAttribute('aria-hidden')]).toEqual([t('template.corner'), 'true']);
  });
});

describe('the example', () => {
  const select = (view: View): HTMLSelectElement => inside<HTMLSelectElement>(view, 'select');
  const chosen = (view: View): string => select(view).options[select(view).selectedIndex]!.textContent!;
  const LAMP = (id: string, name: string): Device => ({ ...structuredClone(tileOf('light').device!), id, name });

  test('is a device of the house that the template is for, or one that is made up', async () => {
    const { view, ctx } = await show(ROUND_DIMMER, { more: [GARDEN, LAMP('b', 'Bureaulamp')] });
    expect(words(view.shadowRoot!.querySelector('label[for="with"]'))).toBe('Voorbeeld met');
    expect([...select(view).options].map(words)).toEqual(['Bureaulamp', 'Leeslamp', 'Voorbeeldapparaat']);
    expect(chosen(view)).toBe('Leeslamp');
    const told = record<{ example: TemplateExample }>(view, 'example');
    select(view).selectedIndex = 0;
    select(view).dispatchEvent(new Event('change', { bubbles: true }));
    select(view).selectedIndex = 2;
    select(view).dispatchEvent(new Event('change', { bubbles: true }));
    expect(told.map(({ example }) => [example.device!.id, example.own])).toEqual([['b', true], [exampleFor(['light'], fakeContext([]).ctx).device!.id, false]]);
    expect(ctx.store.getDevice('b')).toBeDefined();
    view.example = told[1]!.example;
    await drawn(view);
    expect(chosen(view)).toBe('Voorbeeldapparaat');
    expect(faceOf(tileIn(view, 'small'))).toContain(told[1]!.example.device!.name);
  });

  test('says which value it is where a device has more than one, and is any device for a template that is for all', async () => {
    const both = deviceOf({ id: 'both', name: 'Kelder', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', value: 12 }), cap('measure_humidity', { title: 'Vocht', value: 70 })] });
    const { view } = await show(inFace('<value/>'), { more: [both, GARDEN] });
    expect([...select(view).options].map(words).slice(0, 2)).toEqual(['Kelder · Temperatuur', 'Kelder · Vocht']);
  });

  test('begins with a device of the house, and one that was asked for goes first', () => {
    const { ctx } = fakeContext([GARDEN, LAMP('z', 'Zolder'), LAMP('b', 'Bureaulamp')]);
    expect(exampleFor(['light'], ctx)).toMatchObject({ own: true, device: { id: 'b' }, spec: { kind: 'light' } });
    expect(exampleFor(['light'], ctx, 'z')).toMatchObject({ own: true, device: { id: 'z' } });
    expect(exampleFor(['light'], ctx, 'garden')).toMatchObject({ own: true, device: { id: 'b' } });
    expect(exampleFor(['any'], ctx, 'garden')).toMatchObject({ own: true, device: { id: 'garden' } });
    expect(exampleFor(['climate'], ctx)).toMatchObject({ own: false, spec: { kind: 'climate' } });
    expect(exampleFor(['flow'], ctx)).toMatchObject({ own: false, spec: { kind: 'flow' } });
    expect(examplesFor(['light', 'sensor'], ctx).map(({ device }) => device!.name)).toEqual(['Bureaulamp', 'Tuinhuis', 'Zolder']);
  });

  test('of a flow has its name, although nobody here has that flow, and one tile of it is wide', async () => {
    const { view, ctx } = await show(ROUND_DIMMER);
    view.draft = draftOf('<template name="A" for="flow"><face size="small"><text>KLEIN</text></face><face size="wide"><text>BREED</text></face></template>');
    view.example = exampleFor(['flow'], ctx);
    await drawn(view);
    const { name } = view.example.flow!;
    expect(name).not.toBe('');
    // the template draws it, and the button over that has the name of the flow
    const button = (tile: Tile): HTMLButtonElement => tile.shadowRoot!.querySelector('button')!;
    expect(tiles(view).map((tile) => [tile.localName, button(tile).getAttribute('aria-label'), faceOf(tile), tile.wide, button(tile).disabled])).toEqual([
      ['mh-flow-tile', name, 'BREED', true, false], ['mh-flow-tile', name, 'KLEIN', false, false],
    ]);
    // those of the house are there too, and the house knows nothing of this one
    expect(tiles(view)[0]!.ctx.store.getSnapshot()!.flows.map((flow) => flow.name)).toEqual([FLOW.name, name]);
    expect(ctx.store.getSnapshot()!.flows).toEqual([FLOW]);
  });

  test('of a flow is never higher than one row, for its button is not', async () => {
    const { view, ctx } = await show(ROUND_DIMMER);
    view.draft = draftOf('<template name="A" for="any"><face size="small"><name/></face><face size="tall large"><icon/></face></template>');
    await drawn(view);
    expect(tiles(view)).toHaveLength(4);
    view.example = exampleFor(['flow'], ctx);
    await drawn(view);
    expect(captions(view)).toEqual(['Breed · laptop en tablet', 'Klein · telefoon']);
  });

  test('is not one that a template cannot be on', () => {
    const odd = { ...structuredClone(guards.lock), id: 'odd' };
    const { ctx } = fakeContext([odd]);
    expect(examplesFor(['guard'], ctx).map(({ device }) => device!.id)).toEqual(['odd']);
    expect(examplesFor(['light'], ctx)).toEqual([]);
  });

  test('is told in the language of the page', async () => {
    const { view } = await show(ROUND_DIMMER, { translate: createTranslate('en') });
    expect(select(view).options[1]!.textContent).toBe('Example device');
  });
});

describe('the devices that a template asks for', () => {
  const ASKS = '<template name="A" for="light"><slot name="buiten" label="Buiten" for="sensor"/><face size="small"><text>{buiten} en {name}</text></face></template>';

  test('are found in the house, or made up, and can be another one', async () => {
    const { ctx, view, device } = await show(ASKS);
    const { slots, samples } = fillSlots(draftOf(ASKS).read.template!.slots, null, ctx, device.id);
    expect([slots, samples]).toEqual([{ buiten: { deviceId: 'garden', capabilityId: 'measure_temperature' } }, []]);
    // without them it is the plain tile
    expect(tileIn(view, 'small').shadowRoot!.querySelector('mh-template-face')).toBeNull();
    Object.assign(view, { slots, samples });
    await drawn(view);
    expect(faceOf(tileIn(view, 'small'))).toBe('7,5 °C en Leeslamp');
    const list = inside<HTMLElement & { asked: { label: string }[] }>(view, 'mh-slot-list');
    expect(list.asked.map(({ label }) => label)).toEqual(['Buiten']);
    const told = record<{ slots: unknown }>(view, 'slots');
    list.dispatchEvent(new CustomEvent('slots', { detail: { slots: {} }, bubbles: true, composed: true }));
    expect(told).toEqual([{ slots: {} }]);
  });

  test('are of the example house where nobody has one', async () => {
    const { ctx, view, device } = await show(ASKS, { more: [] });
    const filled = fillSlots(draftOf(ASKS).read.template!.slots, null, ctx, device.id);
    expect(filled.samples).toHaveLength(1);
    expect(filled.slots['buiten']).toMatchObject({ deviceId: filled.samples[0]!.id });
    Object.assign(view, filled);
    await drawn(view);
    expect(faceOf(tileIn(view, 'small'))).toMatch(/\d.* en Leeslamp/);
  });

  test('are as somebody chose them, but for one that it cannot do without', () => {
    const { ctx } = fakeContext([GARDEN]);
    const asked = draftOf(ASKS.replace('<face', '<slot name="extra" label="Extra" for="sensor" optional/><face')).read.template!.slots;
    expect(Object.keys(fillSlots(asked, null, ctx, 'lamp').slots)).toEqual(['buiten', 'extra']);
    expect(fillSlots(asked, { buiten: { deviceId: 'x' } }, ctx, 'lamp').slots).toEqual({ buiten: { deviceId: 'x' } });
    expect(Object.keys(fillSlots(asked, {}, ctx, 'lamp').slots)).toEqual(['buiten']);
  });

  test('have no place where none is asked for', async () => {
    const { view } = await show(ROUND_DIMMER);
    expect(view.shadowRoot!.querySelector('mh-slot-list')).toBeNull();
  });
});

describe('a mistake in it', () => {
  const plain = (view: View): string => words(view.shadowRoot!.querySelector('.plain'));
  test('gives the plain tile, here and on the dashboard, and says so', async () => {
    const wrong = inFace('<nmae/><value size="xxl"/>', { for: 'light' });
    const { view } = await show(wrong, { tiles: 9 });
    expect(tiles(view).map((tile) => tile.shadowRoot!.querySelector('mh-template-face'))).toEqual([null, null]);
    expect(plain(view)).toBe(`${t('template.plain.many', { count: 2 })} ${t('template.plainTiles.many', { count: 9 })}`);
    // the text reads it out already
    expect(view.shadowRoot!.querySelector('.plain [role], .plain[role], .plain [aria-live]')).toBeNull();
    view.tiles = 1;
    view.draft = draftOf(inFace('<nmae/>', { for: 'light' }));
    await drawn(view);
    expect(plain(view)).toBe(`${t('template.plain.one')} ${t('template.plainTiles.one')}`);
    view.tiles = 0;
    await drawn(view);
    expect(plain(view)).toBe(t('template.plain.one'));
    view.draft = draftOf(ROUND_DIMMER);
    await drawn(view);
    expect([plain(view), faceOf(tileIn(view, 'small'))]).toEqual(['', '60%Leeslamp']);
  });
});

describe('what cannot be drawn there', () => {
  const said = (view: View): string[] => [...view.shadowRoot!.querySelectorAll('.warnings li')].map(words);
  const fell = async (view: View, size: FaceSize, list: { key: string; why: string }[]): Promise<void> => {
    tileIn(view, size).dispatchEvent(new CustomEvent('template-fell', { detail: { fell: list } }));
    await drawn(view);
  };

  test.each([
    ['corner', 'In Klein ligt Draaiknop onder ⋮. Het valt daar weg.'],
    ['small', 'In Klein is Draaiknop kleiner dan een vinger. Het valt daar weg.'],
    ['outside', 'In Klein past Draaiknop niet op de tegel.'],
    ['over-control', 'In Klein ligt Draaiknop over andere bediening. Het valt daar weg.'],
    ['over-state', 'In Klein ligt Draaiknop over de strook met de echte stand. Het valt daar weg.'],
  ])('is said, with its line: %s', async (why, sentence) => {
    const { view } = await show(ROUND_DIMMER);
    expect(said(view)).toEqual([]);
    await fell(view, 'small', [{ key: '1.0.0.0', why }]);
    expect(said(view)).toEqual([`Regel 14: ${sentence}`]);
    await fell(view, 'small', []);
    expect(said(view)).toEqual([]);
  });

  test('is said for each size, and no more once that block is gone or the tile is the plain one', async () => {
    const { view } = await show(ROUND_DIMMER);
    await fell(view, 'small', [{ key: '1.0.0.0', why: 'small' }]);
    await fell(view, 'wide', [{ key: '0.0.0', why: 'corner' }]);
    expect(said(view)).toEqual(['Regel 4: In Breed ligt Draaiknop onder ⋮. Het valt daar weg.', 'Regel 14: In Klein is Draaiknop kleiner dan een vinger. Het valt daar weg.']);
    view.draft = draftOf(ROUND_DIMMER.replace('<dial of="dim" size="s">', '<dila of="dim" size="s">'));
    await drawn(view);
    expect(said(view)).toEqual([]);
  });

  test('is also a name in a choice that means nothing', async () => {
    const text = inFace('\n<text>{if actve}Warm{else}Koud{end}</text>\n<text>{dmi}</text>', { for: 'light' });
    const { device, spec } = tileOf('light');
    const scope = createTemplateScope({
      spec, device: device!, view: tileView(spec as never, device!, t), slots: {}, now: new Date(), t, snapshot: null, net: null, getDevice: () => undefined,
    });
    const { view } = await show(text, { scope });
    // a value that is not there is told with the text itself
    expect(said(view)).toHaveLength(1);
    expect(said(view)[0]).toMatch(/^Regel 2: .*actve/);
  });
});

describe('its own CSS', () => {
  const STYLED = '<template name="A" for="light"><face size="small"><name/></face><css>::part(block-name) { color: blue; animation: spin 2s infinite } @keyframes spin { to { rotate: 1turn } }</css></template>';
  const sheet = (view: View): CSSStyleSheet | null => { const { ctx, spec } = tiles(view)[0]!; const { prepared } = ctx.templates!.choose(spec, ctx.store.getDevice('lamp')); return ctx.templates!.sheet(prepared!); };
  const written = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
  beforeEach(() => { written.mockClear(); });

  test('is used as far as it may, and written once', async () => {
    const { view } = await show(STYLED, { list: 'wide' });
    expect(sheet(view)).not.toBeNull();
    expect(sheet(view)).toBe(sheet(view));
    const first = sheet(view);
    await choose(view, 'Stand', 'off');
    expect(sheet(view)).toBe(first);
    view.list = 'narrow';
    await drawn(view);
    expect(sheet(view)).not.toBe(first);
  });

  test('is not there without any', async () => {
    const { view } = await show(ROUND_DIMMER);
    expect(sheet(view)).toBeNull();
  });
});
