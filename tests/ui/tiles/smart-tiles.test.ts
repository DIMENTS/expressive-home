// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Section, ShowRule, TileSpec } from '../../../src/dashboard/types';
import { createSmartClock, HOLD_MS } from '../../../src/smart/clock';
import type { ScreenKind } from '../../../src/smart/screens';
import '../../../src/ui/tiles/index';
import '../../../src/ui/screens/section';
import type { MhSection } from '../../../src/ui/screens/section';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { inside, mount, settle } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });
const air = device({ id: 'air', name: 'Lucht', caps: [cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 1200 })] });
const lamp = (id: string, on: boolean) => device({ id, name: id, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: on })] });
const show: ShowRule[] = [{ value: ref('air', 'measure_co2'), above: 1000 }];
const sensor: TileSpec = { kind: 'sensor', id: 't-1', deviceId: 'air', size: 'single', capabilityId: 'measure_co2', showCapabilityTitle: false, show };
const flow: TileSpec = { kind: 'flow', id: 't-2', flowId: 'f', flowKind: 'flow', size: 'single', show };
const clock: TileSpec = { kind: 'widget', id: 't-3', size: 'single', widget: 'clock', settings: {}, show };
const lampTile = (id: string, extra: Partial<TileSpec> = {}): TileSpec => ({ kind: 'light', id: `t-${id}`, deviceId: id, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'onoff', ...extra } as TileSpec);

function setup(specs: TileSpec[], sectionShow?: ShowRule[]) {
  const fake = fakeContext([air, lamp('a', true), lamp('b', true)], {}, [{ id: 'f', name: 'Alles uit', kind: 'flow', startable: true }]);
  fake.smart.watch({ tiles: specs.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [{ id: 'own:a', tileIds: specs.map((spec) => spec.id), ...(sectionShow ? { show: sectionShow } : {}) }] });
  const lower = async (element: { updateComplete: Promise<unknown> }) => {
    fake.store.apply({ type: 'capability', deviceId: 'air', capabilityId: 'measure_co2', value: 900, at: null });
    fake.flush();
    vi.advanceTimersByTime(HOLD_MS);
    await settle(element);
  };
  return { ...fake, lower };
}

async function tile(spec: TileSpec, s: ReturnType<typeof setup>, editing = false) {
  const element = createTile(spec, s.ctx, 'comfortable') as TileElement;
  element.editing = editing;
  document.body.append(element);
  await element.updateComplete;
  return element;
}

test('a tile, a flow button and a widget go a minute after their condition stops holding', async () => {
  const s = setup([sensor, flow, clock]);
  const tiles = [await tile(sensor, s), await tile(flow, s), await tile(clock, s)];
  expect(tiles.map((t) => t.hidden)).toEqual([false, false, false]);
  await s.lower(tiles[0]!);
  await Promise.all(tiles.map(settle));
  expect(tiles.map((t) => t.hidden)).toEqual([true, true, true]);
});

test('while editing a hidden tile stays, faded, and says why', async () => {
  const s = setup([sensor, flow, clock]);
  const tiles = [await tile(sensor, s, true), await tile(flow, s, true), await tile(clock, s, true)];
  await s.lower(tiles[0]!);
  await Promise.all(tiles.map(settle));
  expect(tiles.map((t) => [t.hidden, t.hasAttribute('concealed')])).toEqual([[false, true], [false, true], [false, true]]);
  for (const t of tiles) {
    expect(t.shadowRoot!.textContent).toContain('Nu verborgen · alleen als Lucht · CO₂ boven 1.000 ppm'.replace('Lucht · ', t === tiles[0] ? '' : 'Lucht · '));
    expect(t.shadowRoot!.querySelector('mh-icon[name="visibility_off"]')).not.toBeNull();
  }
});

test('a tile with the focus waits until the focus goes', async () => {
  const s = setup([sensor]);
  const element = await tile(sensor, s);
  element.focus();
  await s.lower(element);
  expect(element.hidden).toBe(false);
  inside(element, '.face').blur();
  element.dispatchEvent(new FocusEvent('focusout'));
  await settle(element);
  expect(element.hidden).toBe(true);
});

test('a section goes with its conditions; while editing it stays, its head faded and saying why', async () => {
  const s = setup([sensor], show);
  const section: Section = { id: 'own:a', kind: 'own', titleKey: 'section.own', tiles: [lampTile('a'), sensor], name: 'Woonkamer', show };
  const element = await mount<MhSection>('mh-section', { section, ctx: s.ctx, density: 'comfortable', note: '' });
  expect(element.hidden).toBe(false);
  await s.lower(element);
  expect(element.hidden).toBe(true);
  element.editing = true;
  await settle(element);
  expect(element.hidden).toBe(false);
  expect(inside(element, '.head').hasAttribute('data-concealed')).toBe(true);
  expect(inside(element, '.head').textContent).toContain('Nu verborgen');
});

test('the count in the head of a section counts what is shown', async () => {
  const s = setup([lampTile('a', { show })]);
  const section: Section = { id: 'own:a', kind: 'lights', titleKey: 'section.lights', tiles: [lampTile('a', { show }), lampTile('b')] };
  const element = await mount<MhSection>('mh-section', { section, ctx: s.ctx, density: 'comfortable', note: '' });
  expect(inside(element, '.count').textContent).toBe('2 aan');
  await s.lower(element);
  expect(inside(element, '.count').textContent).toBe('1 aan');
});

test('a section that waits for the focus in one of its tiles goes when the focus goes', async () => {
  const s = setup([sensor], show);
  const section: Section = { id: 'own:a', kind: 'own', titleKey: 'section.own', tiles: [sensor], name: 'Woonkamer', show };
  const element = await mount<MhSection>('mh-section', { section, ctx: s.ctx, density: 'comfortable', note: '' });
  const face = inside(element.shadowRoot!.querySelector('[data-tile-id="t-1"]')!, '.face');
  face.focus();
  await s.lower(element);
  expect(element.hidden).toBe(false);
  const elsewhere = document.createElement('button');
  document.body.append(elsewhere);
  elsewhere.focus();
  face.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
  await settle(element);
  expect(element.hidden).toBe(true);
});

test('while editing a screen reader hears that a tile is hidden now, and why', async () => {
  const s = setup([sensor, flow]);
  const tiles = [await tile(sensor, s, true), await tile(flow, s, true)];
  await s.lower(tiles[0]!);
  await Promise.all(tiles.map(settle));
  for (const element of tiles) expect(element.shadowRoot!.querySelector('[aria-label]')!.getAttribute('aria-label')).toContain('Nu verborgen · alleen als');
});

test('a condition on a device that is gone says the name that was kept', async () => {
  // what is gone counts as holding; the second condition hides the tile
  const spec: TileSpec = { ...sensor, show: [{ value: ref('raam-1', 'alarm_contact'), is: true }, ...show] };
  const s = setup([spec]);
  s.ctx.names = () => ({ 'raam-1': 'Raam', 'raam-1/alarm_contact': 'Contact' });
  const element = await tile(spec, s, true);
  await s.lower(element);
  expect(element.shadowRoot!.textContent).toContain('Raam (weg) · Contact');
});

test('a widget that reads from the hub stops reading while its rules hide it, and reads again once it is shown', async () => {
  const logic: TileSpec = { kind: 'widget', id: 't-4', size: 'single', widget: 'logic', settings: { variables: 'holiday' }, show };
  const s = setup([logic]);
  const stop = vi.fn();
  const listen = vi.fn(() => stop);
  s.ctx.widgets = { boards: () => [], openBoard: () => {}, variables: { get: () => ({ value: null, at: null, error: null }), refresh: () => {}, clear: () => {}, listen } as never };
  const element = await tile(logic, s);
  expect(listen).toHaveBeenCalledTimes(1);
  await s.lower(element);
  await settle(element);
  expect(element.hidden).toBe(true);
  expect(stop).toHaveBeenCalledTimes(1);
  s.store.apply({ type: 'capability', deviceId: 'air', capabilityId: 'measure_co2', value: 1200, at: null });
  s.flush();
  vi.advanceTimersByTime(HOLD_MS);
  await settle(element);
  expect(element.hidden).toBe(false);
  expect(listen).toHaveBeenCalledTimes(2);
});

// ----- only on some screens -----

const onlyPhone = <S extends TileSpec>({ show: _show, ...spec }: S, extra: Partial<TileSpec> = {}): TileSpec => ({ ...spec, ...extra, screens: ['phone'] }) as TileSpec;

/** A house looked at on a kind of screen, that can become another one. */
function on(kind: ScreenKind, specs: TileSpec[]) {
  const fake = fakeContext([air, lamp('a', true)], {}, [{ id: 'f', name: 'Alles uit', kind: 'flow', startable: true }]);
  let screen = kind;
  const smart = createSmartClock({ store: fake.store, t: () => fake.ctx.t, screen: () => screen });
  smart.watch({ tiles: specs.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [] });
  fake.ctx.smart = smart;
  return { ...fake, smart, lower: async () => { /* not used here */ }, become: (next: ScreenKind) => { screen = next; smart.refresh(); } };
}

test('a tile that does not belong on this screen leaves no gap, however close everything stands, and also alone on its dashboard', async () => {
  const specs = [onlyPhone(sensor), onlyPhone(flow), onlyPhone(clock)];
  for (const [kind, away] of [['laptop', true], ['phone', false]] as const) {
    const s = on(kind, specs);
    for (const spec of specs) {
      for (const density of ['comfortable', 'compact', 'phone', 'panel'] as const) {
        const element = createTile(spec, s.ctx, density === 'panel' ? 'comfortable' : density) as TileElement;
        element.panel = density === 'panel';
        document.body.append(element);
        await element.updateComplete;
        expect(element.hidden, `${spec.kind} ${density} on a ${kind}`).toBe(away);
        element.remove();
      }
    }
  }
});

test('a tile that only has screens goes and comes back when this becomes another kind of screen', async () => {
  const specs = [onlyPhone(sensor), onlyPhone(flow), onlyPhone(clock)];
  const s = on('phone', specs);
  const tiles = await Promise.all(specs.map((spec) => tile(spec, s)));
  const hidden = async () => { await Promise.all(tiles.map(settle)); vi.advanceTimersByTime(HOLD_MS); await Promise.all(tiles.map(settle)); return tiles.map((t) => t.hidden); };
  expect(await hidden()).toEqual([false, false, false]);
  s.become('laptop');
  expect(await hidden()).toEqual([true, true, true]);
  s.become('phone');
  expect(await hidden()).toEqual([false, false, false]);
});

test('while arranging, and while making tiles wider, a tile that does not belong here is there, faded, and says so', async () => {
  // the second is hidden by its condition too: the screen is what it says
  const specs = [onlyPhone(sensor), { ...onlyPhone(flow), show: [{ value: ref('air', 'measure_co2'), above: 5000 }] } as TileSpec, onlyPhone(clock)];
  const s = on('laptop', specs);
  for (const sizing of [false, true]) {
    for (const spec of specs) {
      const element = createTile(spec, s.ctx, 'phone') as TileElement;
      Object.assign(element, { editing: true, sizing });
      document.body.append(element);
      await element.updateComplete;
      expect([element.hidden, element.hasAttribute('concealed')], spec.kind).toEqual([false, true]);
      expect(element.shadowRoot!.textContent, spec.kind).toContain('Niet op dit apparaat');
      expect(element.shadowRoot!.textContent, spec.kind).not.toContain('Nu verborgen');
      expect(inside(element, '[aria-label*="Niet op dit apparaat"]'), spec.kind).not.toBeNull();
      element.remove();
    }
  }
  // one that is hidden only by its condition still says that
  const own = on('phone', specs);
  expect((await tile(specs[1]!, own, true)).shadowRoot!.textContent).toContain('Nu verborgen');
});

test('a tile in alarm is there on every screen, whatever was chosen for it', async () => {
  const loud = onlyPhone(sensor, { limits: { measure_co2: { alarm: { above: 1000 } } } } as Partial<TileSpec>);
  const s = on('laptop', [loud]);
  const element = await tile(loud, s);
  expect([element.hidden, element.state]).toEqual([false, 'danger']);
});

test('without a choice of screens a tile is built as it always was, whatever screen this is', async () => {
  const { show: _show, ...plain } = sensor;
  const built = async (s: ReturnType<typeof on>, editing: boolean) => { const element = await tile(plain as TileSpec, s, editing); return `${element.hidden} ${element.getAttributeNames().sort().join(' ')} ${structure(element)}`; };
  for (const editing of [false, true]) {
    const { smart: _smart, ...rest } = on('laptop', [plain as TileSpec]);
    const before = { ...rest, ctx: { ...rest.ctx, smart: undefined } } as unknown as ReturnType<typeof on>;
    expect(await built(on('laptop', [plain as TileSpec]), editing)).toBe(await built(before, editing));
  }
});
