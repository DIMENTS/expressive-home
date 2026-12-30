// @vitest-environment happy-dom
import { LitElement, html } from 'lit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DeviceTileSpec, TileSpec } from '../../../src/dashboard/types';
import { createTranslate } from '../../../src/i18n';
import type { UiContext } from '../../../src/ui/app/context';
import { tileView } from '../../../src/ui/model/tile-view';
import { FilledTexts, scopeFor, spotUse, type OwnFacts, type TextUse } from '../../../src/ui/parts/filled-text';
import { fillText } from '../../../src/value-text/evaluate';
import { parseValueText } from '../../../src/value-text/parse';
import type { SectionCounts } from '../../../src/value-text/scope';
import type { ValuePlace, ValueText } from '../../../src/value-text/types';
import { cap, device } from '../../helpers/build';
import { inside, mount, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

/** A part of the page with one text, that counts how often it draws. */
abstract class Sample extends LitElement {
  static override properties = { ctx: { attribute: false }, value: { attribute: false }, place: { attribute: false }, counts: { attribute: false }, own: { attribute: false } };
  declare ctx: UiContext;
  declare value: ValueText | undefined;
  declare place: ValuePlace;
  declare counts: SectionCounts | undefined;
  declare own: (() => OwnFacts) | undefined;
  drawn = 0;
  abstract readonly texts: FilledTexts;
  protected get use(): TextUse {
    const { counts, own } = this;
    return { value: this.value, place: this.place, ...(counts ? { facts: () => ({ counts }) } : {}), ...(own ? { own } : {}) };
  }
  override render() {
    this.drawn += 1;
    return html`<p>${this.texts.fill(this.use, 'Gewoon')}</p>`;
  }
}
customElements.define('test-filled-text', class extends Sample { readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => [this.use] }); });
customElements.define('test-filled-clocked', class extends Sample { readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => [this.use], clock: false }); });

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 24, 19, 8, 30)); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const house = () => [
  device({ id: 'yard', name: 'Buitensensor', caps: [cap('measure_temperature', { units: '°C', value: 11.43 }), cap('measure_humidity', { units: '%', value: 60 })] }),
  device({ id: 'room', name: 'Kamer', caps: [cap('measure_temperature', { units: '°C', value: 21 })] }),
  device({ id: 'sun', name: 'Zon', deviceClass: 'solarpanel', caps: [cap('measure_power', { units: 'W', value: 1840 })] }),
  device({ id: 'meter', name: 'Meter', energy: { cumulative: true, homeBattery: false }, caps: [cap('measure_power', { units: 'W', value: 640 })] }),
];
const OUT = { out: { deviceId: 'yard' } };

async function setup(value: ValueText | undefined, { tag = 'test-filled-text', ...props }: { tag?: string; place?: ValuePlace; counts?: SectionCounts; safe?: boolean } = {}) {
  const fake = fakeContext(house());
  /** What is listened to now. */
  const heard: string[] = [];
  const hear = (what: string, stop: () => void) => {
    heard.push(what);
    return () => { heard.splice(heard.indexOf(what), 1); stop(); };
  };
  const { store } = fake;
  const ctx: UiContext = {
    ...fake.ctx,
    store: {
      ...store,
      subscribeDevice: (id, listener) => hear(id, store.subscribeDevice(id, listener)),
      subscribeStructure: (listener) => hear('structure', store.subscribeStructure(listener)),
    },
    ...(props.safe ? { widgets: { boards: () => [], openBoard: () => undefined, safe: () => true } } : {}),
  };
  const element = await mount<Sample>(tag, { ctx, value, place: props.place ?? 'title', counts: props.counts });
  const text = () => inside(element, 'p').textContent;
  const report = (deviceId: string, capabilityId: string, now: number) => store.apply({ type: 'capability', deviceId, capabilityId, value: now, at: null });
  const drawn = async () => { fake.flush(); await settle(element); return element.drawn; };
  return { ...fake, ctx, element, heard, text, report, drawn };
}

test('without a text with values the usual one stands there, and nothing is listened to', async () => {
  const s = await setup(undefined);
  expect([s.text(), s.heard, vi.getTimerCount()]).toEqual(['Gewoon', [], 0]);
});

test('a text without a value in it listens to nothing either', async () => {
  const s = await setup({ text: 'Een {{accolade}}' });
  expect([s.text(), s.heard, vi.getTimerCount()]).toEqual(['Een {accolade}', [], 0]);
});

test('a text follows its devices and those only', async () => {
  const s = await setup({ text: 'Buiten {out:number}°', slots: { ...OUT, unused: { deviceId: 'room' } } });
  expect(s.text()).toBe('Buiten 11,4°');
  expect([...s.heard].sort()).toEqual(['structure', 'yard']);
  s.report('yard', 'measure_temperature', 12);
  await s.drawn();
  expect(s.text()).toBe('Buiten 12°');
});

test('what changes at once draws once', async () => {
  const s = await setup({ text: '{out}, {out.measure_humidity} en {in}', slots: { ...OUT, in: { deviceId: 'room' } } });
  const before = s.element.drawn;
  for (let n = 0; n < 5; n += 1) {
    s.report('yard', 'measure_temperature', n);
    s.report('yard', 'measure_humidity', 10 + n);
    s.report('room', 'measure_temperature', 20 + n);
  }
  expect(await s.drawn()).toBe(before + 1);
  expect(s.text()).toBe('4 °C, 14% en 24 °C');
});

test('the net power follows the panels and the meter of the house, also when those become others', async () => {
  const s = await setup({ text: 'Over: {net}' });
  expect(s.text()).toBe('Over: +1,2 kW');
  expect([...s.heard].sort()).toEqual(['meter', 'structure', 'sun']);
  s.report('meter', 'measure_power', 2140);
  await s.drawn();
  expect(s.text()).toBe('Over: −300 W');
  s.store.apply({ type: 'deviceRemoved', deviceId: 'sun' });
  await s.drawn();
  expect(s.text()).toBe('Over: –');
  s.store.apply({ type: 'device', device: device({ id: 'roof', name: 'Dak', deviceClass: 'solarpanel', caps: [cap('measure_power', { units: 'W', value: 2640 })] }) });
  await s.drawn();
  expect(s.text()).toBe('Over: +500 W');
  expect([...s.heard].sort()).toEqual(['meter', 'roof', 'structure']);
});

test('the clock ticks on the whole minute, and only for a text that tells the time', async () => {
  const still = await setup({ text: '{out}', slots: OUT });
  expect(vi.getTimerCount()).toBe(0);
  still.element.remove();

  const s = await setup({ text: 'Het is {time}' });
  expect([s.text(), s.heard, vi.getTimerCount()]).toEqual(['Het is 19:08', [], 1]);
  vi.advanceTimersByTime(29_999);
  await settle(s.element);
  expect(s.element.drawn).toBe(1);
  vi.advanceTimersByTime(1);
  await settle(s.element);
  expect([s.text(), s.element.drawn]).toEqual(['Het is 19:09', 2]);
  vi.advanceTimersByTime(60_000);
  await settle(s.element);
  expect([s.text(), s.element.drawn, vi.getTimerCount()]).toEqual(['Het is 19:10', 3, 1]);
});

test('how long ago something changed goes on with the minute', async () => {
  const s = await setup({ text: 'Veranderd: {out:age} geleden', slots: OUT });
  s.store.apply({ type: 'capability', deviceId: 'yard', capabilityId: 'measure_temperature', value: 9, at: new Date(2026, 10, 24, 18, 57).toISOString() });
  await s.drawn();
  expect(s.text()).toBe('Veranderd: 11 minuten geleden');
  vi.advanceTimersByTime(30_000);
  await settle(s.element);
  expect(s.text()).toBe('Veranderd: 12 minuten geleden');
});

test('a part with a clock of its own keeps no other, and says which moment it is', async () => {
  const s = await setup({ text: '{time}' }, { tag: 'test-filled-clocked' });
  expect(vi.getTimerCount()).toBe(0);
  s.element.texts.now = new Date(2026, 10, 24, 7, 5);
  s.element.requestUpdate();
  await settle(s.element);
  expect(s.text()).toBe('07:05');
});

test('another text lets go of what the one before listened to', async () => {
  const s = await setup({ text: '{out} om {time}', slots: OUT });
  expect([[...s.heard].sort(), vi.getTimerCount()]).toEqual([['structure', 'yard'], 1]);
  s.element.value = { text: '{in}', slots: { in: { deviceId: 'room' } } };
  await settle(s.element);
  expect([s.text(), [...s.heard].sort(), vi.getTimerCount()]).toEqual(['21 °C', ['room', 'structure'], 0]);
  s.element.value = undefined;
  await settle(s.element);
  expect([s.text(), s.heard]).toEqual(['Gewoon', []]);
});

test('drawing again for another reason keeps what it listens to', async () => {
  const s = await setup({ text: '{out}', slots: OUT });
  const listen = vi.spyOn(s.ctx.store, 'subscribeDevice');
  s.element.requestUpdate();
  await settle(s.element);
  expect(listen).not.toHaveBeenCalled();
});

test('off the page nothing runs on, and back on it the text is right again', async () => {
  const s = await setup({ text: '{out} om {time}', slots: OUT });
  s.element.remove();
  expect([s.heard, vi.getTimerCount()]).toEqual([[], 0]);
  // drawn once more while it is off the page
  s.element.requestUpdate();
  await settle(s.element);
  expect([s.heard, vi.getTimerCount()]).toEqual([[], 0]);
  s.report('yard', 'measure_temperature', 3);
  s.flush();
  vi.setSystemTime(new Date(2026, 10, 24, 20, 0));
  document.body.append(s.element);
  await settle(s.element);
  expect([s.text(), [...s.heard].sort(), vi.getTimerCount()]).toEqual(['3 °C om 20:00', ['structure', 'yard'], 1]);
});

test('on a page that was opened safely the usual text stands there', async () => {
  const s = await setup({ text: '{out} om {time}', slots: OUT }, { safe: true });
  expect([s.text(), s.heard, vi.getTimerCount()]).toEqual(['Gewoon', [], 0]);
});

test('a text that cannot be read gives the usual one', async () => {
  const s = await setup({ text: 'Buiten {out', slots: OUT });
  expect([s.text(), s.heard]).toEqual(['Gewoon', []]);
});

test('with nothing left to show the usual text stands there; only a line and a note can be empty', async () => {
  const text = '{if net < 0}Tekort{end} ';
  for (const place of ['greeting', 'title', 'heroName'] as const) expect([place, (await setup({ text }, { place })).text()]).toEqual([place, 'Gewoon']);
  for (const place of ['heroLine', 'note'] as const) expect([place, (await setup({ text }, { place })).text()]).toEqual([place, '']);
});

test('a place adds what only it knows', async () => {
  const s = await setup({ text: '{on} van {count}' }, { counts: { on: 4, count: 10, alarm: 0 } });
  expect(s.text()).toBe('4 van 10');
});

test('a scope for an example shows a device as if it cannot be reached', () => {
  const { ctx } = fakeContext(house());
  const parsed = parseValueText('{out} en {in}');
  if (!parsed.ok) throw new Error('it can be read');
  const use: TextUse = { value: { text: '{out} en {in}', slots: { ...OUT, in: { deviceId: 'room' } } }, place: 'greeting' };
  const now = new Date();
  expect(fillText(parsed, scopeFor(ctx, use, now))).toBe('11,4 °C en 21 °C');
  expect(fillText(parsed, scopeFor(ctx, use, now, 'out'))).toBe('– en 21 °C');
});

describe('a text that stands with a device on a floor plan', () => {
  const TILES = {
    yard: { kind: 'multi', id: 't', size: 'single', deviceId: 'yard', capabilityIds: ['measure_temperature', 'measure_humidity'] },
    damp: { kind: 'sensor', id: 'h', size: 'single', deviceId: 'yard', capabilityId: 'measure_humidity', showCapabilityTitle: false },
    lamp: { kind: 'light', id: 'l', size: 'single', deviceId: 'lamp', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' },
    phases: { kind: 'sensor', id: 'p', size: 'single', deviceId: 'phases', capabilityId: 'measure_power', showCapabilityTitle: false },
  } as const satisfies Record<string, DeviceTileSpec>;
  const more = () => [
    device({ id: 'lamp', name: 'Eettafel', deviceClass: 'light', zoneId: 'living', caps: [cap('onoff', { type: 'boolean', setable: true, value: false }), cap('dim', { setable: true, min: 0, max: 1, value: 0.6 })] }),
    device({ id: 'phases', name: 'Meterkast', caps: [cap('measure_power', { units: 'W', value: 640 }), cap('measure_power.l1', { units: 'W', value: 210 })] }),
  ];

  /** The text under a tile, as that tile is now. */
  async function under(tile: DeviceTileSpec, text: string) {
    const s = await setup(undefined, { place: 'plan' });
    s.store.apply({ type: 'structure', zones: { living: { id: 'living', name: 'Woonkamer', parentId: null } }, flows: [] });
    for (const one of more()) s.store.apply({ type: 'device', device: one });
    s.flush();
    const own = (): OwnFacts => { const now = s.store.getDevice(tile.deviceId); return { spec: tile, device: now, view: tileView(tile, now, s.ctx.t) }; };
    Object.assign(s.element, { own, value: { text } });
    await settle(s.element);
    return s;
  }
  const said = async (tile: DeviceTileSpec, text: string) => (await under(tile, text)).text();

  test('says what its tile says, and every value of its device by its own name', async () => {
    expect(await said(TILES.yard, '{value}, vocht {measure_humidity}')).toBe('11,4 °C, vocht 60%');
    // a tile of one value is about that one, and not about the first of its device
    expect(await said(TILES.damp, '{value}')).toBe('60%');
    expect(await said({ ...TILES.lamp, label: 'Boven de tafel' }, '{name} in {room}: {state}')).toBe('Boven de tafel in Woonkamer: Uit');
    expect(await said(TILES.phases, 'Fase 1: {measure_power.l1}')).toBe('Fase 1: 210 W');
    expect(await said(TILES.lamp, '{if active}aan{else}uit{end} om {time}')).toBe('uit om 19:08');
  });

  test('knows nothing of the rest of the house', async () => {
    expect(await said(TILES.yard, '{net}|{greeting}|{on}|{count}|{line}|{lamp}|{lamp.dim}|{constructor}')).toBe('–|–|–|–|–|–|–|–');
    // not even when the text comes with a device
    const { ctx } = fakeContext(house());
    const text = '{out}';
    const parsed = parseValueText(text);
    if (!parsed.ok) throw new Error('it can be read');
    const yard = ctx.store.getDevice('yard');
    expect(fillText(parsed, scopeFor(ctx, { value: { text, slots: OUT }, place: 'plan', own: () => ({ spec: TILES.yard, device: yard, view: tileView(TILES.yard, yard, ctx.t) }) }, new Date()))).toBe('–');
  });

  test('keeps the name and the room of a device that cannot be reached, and says that it cannot', async () => {
    const text = '{name}|{room}|{value}|{state}|{dim}|{if unavailable}weg{else}er{end}|{if active}aan{end}';
    const s = await under(TILES.lamp, text);
    expect(s.text()).toBe('Eettafel|Woonkamer|Uit|Uit|60%|er|');
    s.store.apply({ type: 'device', device: { ...s.store.getDevice('lamp')!, available: false } });
    await s.drawn();
    expect(s.text()).toBe('Eettafel|Woonkamer|–|–|–|weg|');
    // of one that is gone the hub does not say any more where it was
    s.store.apply({ type: 'deviceRemoved', deviceId: 'lamp' });
    await s.drawn();
    expect(s.text()).toBe(`${s.ctx.t('tile.gone')}||–|–|–|weg|`);
  });

  test('changes with its device and with the minute, and hears of no other device', async () => {
    const s = await under(TILES.yard, '{measure_temperature} om {time}, {net}{lamp}');
    expect([[...s.heard].sort(), vi.getTimerCount()]).toEqual([['structure', 'yard'], 1]);
    s.report('yard', 'measure_temperature', 12);
    await s.drawn();
    expect(s.text()).toBe('12 °C om 19:08, ––');
    vi.advanceTimersByTime(30_000);
    await settle(s.element);
    expect(s.text()).toBe('12 °C om 19:09, ––');
    s.element.value = { text: 'Om {time}' };
    await settle(s.element);
    expect(s.heard).toEqual([]);
  });

  test('with nothing to show, or when it cannot be read, the usual text stands there', async () => {
    for (const text of ['{value', '{if unavailable}weg{end}']) expect([text, await said(TILES.yard, text)]).toEqual([text, 'Gewoon']);
  });

  describe('at a point of a floor plan', () => {
    const flow: TileSpec = { kind: 'flow', id: 'f', flowId: 'f1', flowKind: 'flow', size: 'single', label: 'Welterusten' };
    const NOW = new Date(2026, 10, 24, 19, 8, 30);
    const saidAt = (spec: TileSpec, text: string, ctx: UiContext): string => {
      const parsed = parseValueText(text);
      if (!parsed.ok) throw new Error('it can be read');
      return fillText(parsed, scopeFor(ctx, spotUse({ label: { text } }, spec)!, NOW));
    };

    test('is that of its place, and none where nobody wrote one', () => {
      expect(spotUse({ label: { text: 'Buiten {value}' } }, TILES.yard)).toMatchObject({ value: { text: 'Buiten {value}' }, place: 'plan' });
      expect([spotUse({}, TILES.yard), spotUse({}, flow)]).toEqual([null, null]);
    });

    test('says what the tile shows when it is asked: its name on the dashboard, its limits, what it was told', () => {
      const fake = fakeContext([...house(), ...more()]);
      const damp: DeviceTileSpec = { ...TILES.damp, label: 'Vocht', limits: { measure_humidity: { warn: { above: 70 } } } };
      const text = '{name}: {value}{if warn}, hoog{end}';
      expect(saidAt(damp, text, fake.ctx)).toBe('Vocht: 60%');
      const wet = { ...fake.ctx, smart: { ...fake.smart, tile: () => ({ hidden: false, level: 'warn', levels: { measure_humidity: 'warn' } }) } } as unknown as UiContext;
      expect(saidAt(damp, text, wet)).toBe('Vocht: 60%, hoog');
      // the same text in the page as it is now
      fake.store.apply({ type: 'capability', deviceId: 'yard', capabilityId: 'measure_humidity', value: 48, at: null });
      expect(saidAt(damp, text, fake.ctx)).toBe('Vocht: 48%');
      expect(saidAt(TILES.lamp, '{state}', { ...fake.ctx, t: createTranslate('en') })).toBe('Off');
    });

    test('of a device that is gone has no room, and a dash for every value', () => {
      const { ctx } = fakeContext([]);
      expect(saidAt(TILES.yard, '{name}|{room}|{value}|{measure_humidity}', ctx)).toBe(`${ctx.t('tile.gone')}||–|–`);
    });

    test('of a flow knows the time and nothing else: there are no values in it', () => {
      const { ctx } = fakeContext(house());
      expect(spotUse({ label: { text: '{time}' } }, flow)!.own).toBeUndefined();
      expect(saidAt(flow, '{time}|{name}|{state}|{value}|{measure_temperature}|{net}', ctx)).toBe('19:08|–|–|–|–|–');
    });
  });
});
