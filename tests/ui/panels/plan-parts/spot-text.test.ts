// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Device } from '../../../../src/homey/types';
import type { TileLayout } from '../../../../src/layout/types';
import type { PlanPoint, PlanSpot } from '../../../../src/plan/types';
import type { ChoiceBase } from '../../../../src/ui/parts/choice-group';
import { deepActiveElement } from '../../../../src/ui/parts/focus-trap';
import { cap, device, snapshot } from '../../../helpers/build';
import { renderedText } from '../../../helpers/deep';
import { flowTile, sensorTile, tileLayout } from '../../../helpers/layout';
import { aSpot } from '../../../helpers/plans';
import { DEVICES, lampTile, planEditor, type EditorWay } from '../../../helpers/plan-editor';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 10, 24, 19, 8) }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const AT: PlanPoint = [228, 60];
const yes = (id: string, value: boolean, setable = false) => cap(id, { type: 'boolean', value, setable });
const HOUSE: Device[] = [
  ...DEVICES,
  device({ id: 'yard', name: 'Buitensensor', caps: [cap('measure_temperature', { title: 'Temperatuur', value: 11.4, units: '°C' }), cap('measure_humidity', { title: 'Vochtigheid', value: 60, units: '%' })] }),
  device({ id: 'garage', name: 'Garagedeur', deviceClass: 'garagedoor', caps: [yes('garagedoor_closed', true, true)] }),
  device({ id: 'smoke', name: 'Rookmelder', deviceClass: 'sensor', caps: [yes('alarm_smoke', false)] }),
  device({ id: 'front', name: 'Contact voordeur', deviceClass: 'sensor', caps: [yes('alarm_contact', false)] }),
  device({ id: 'bell', name: 'Bel', deviceClass: 'button', caps: [yes('button', false, true)] }),
];
const on = (at: Partial<PlanSpot> = {}) => ({ at: [aSpot({ x: AT[0], y: AT[1], ...at })] });
const YARD = (at: Partial<PlanSpot> = {}): TileLayout => tileLayout({ kind: 'multi', id: 't-1', size: 'single', deviceId: 'yard', capabilityIds: ['measure_temperature', 'measure_humidity'] }, on(at));
const LAMP = (at: Partial<PlanSpot> = {}): TileLayout => lampTile('t-1', 'left', on({ look: 'dot', ...at }).at);

/** With the point of a tile chosen. */
async function chosen(tile = YARD(), way: EditorWay = {}) {
  const s = await planEditor({ tiles: [tile], devices: HOUSE, ...way });
  await s.tap(AT);
  const group = () => s.all('mh-choice-group').find((one) => (one as ChoiceBase).label === 'Tekst eronder') as ChoiceBase;
  const field = () => s.all('mh-value-text-field')[0];
  const inside = (selector: string) => [...field()!.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
  const area = () => inside('textarea')[0] as HTMLTextAreaElement;
  return {
    ...s, group, field, inside, area,
    picked: () => group().options.find(({ id }) => id === group().value)?.label,
    pick: (name: string) => s.click([...group().shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')].find((one) => renderedText(one).trim() === name)),
    type: async (...texts: string[]) => {
      area().focus();
      for (const text of texts) { area().value = text; area().setSelectionRange(text.length, text.length); area().dispatchEvent(new Event('input', { bubbles: true, composed: true })); await s.settled(); }
    },
    /** What is wrong with it, once it was left alone for a while. */
    wrong: async () => { await vi.advanceTimersByTimeAsync(1500); await s.settled(); return inside('#problem')[0]!.textContent!.trim(); },
    /** What there is to fill in from. */
    offered: () => inside('[role="option"]').map((row) => renderedText(row).replace(/\s+/g, ' ').trim()),
    spot: () => s.stored().tiles[0]!.at![0]!,
    reads: () => renderedText(s.one('mh-plan-props')).replace(/\s+/g, ' ').trim(),
  };
}
const REAL = 'De echte stand blijft er altijd bij staan.';

describe('a text of ones own under a point', () => {
  test('is a field with values and without devices to choose, and nothing changes until something is typed', async () => {
    const s = await chosen(YARD({ text: 'both' }));
    expect(s.field()).toBeUndefined();
    await s.pick('Eigen tekst');
    expect([s.edits, s.picked(), s.area().value, s.inside('label')[0]!.textContent, s.inside('#help')[0]!.textContent]).toEqual([[], 'Eigen tekst', '', 'Tekst bij dit punt', 'Zet een waarde tussen accolades, bijvoorbeeld {value}.']);
    expect([s.all('mh-value-slots'), s.all('mh-slot-picker')]).toEqual([[], []]);
    await s.type('{value}, vocht {measure_humidity}');
    // what was chosen from the list is what there is to fall back on
    expect(s.spot()).toEqual({ floor: 'f-in', x: 228, y: 60, look: 'icon', text: 'both', label: { text: '{value}, vocht {measure_humidity}' } });
    expect([s.picked(), await s.wrong()]).toEqual(['Eigen tekst', '']);
  });

  test('is filled in from the values of its own device and the time, as they are now', async () => {
    const s = await chosen();
    await s.pick('Eigen tekst');
    await s.type('{');
    const offered = s.offered();
    expect(offered).toEqual(expect.arrayContaining([expect.stringMatching(/^value\} .*11,4 °C$/), expect.stringMatching(/^measure_humidity\} Vochtigheid 60%$/), expect.stringMatching(/^name\} .*Buitensensor$/), expect.stringMatching(/^time\} .*19:08$/)]));
    expect(offered.filter((row) => /^(net|greeting|onoff|dim|lamp|locked)\b|apparaat kiezen/i.test(row))).toEqual([]);
    // while the list is open its values go on changing
    s.store.apply({ type: 'capability', deviceId: 'yard', capabilityId: 'measure_humidity', value: 71, at: '2026-11-24T18:08:00.000Z' } as never);
    s.flush();
    await s.settled();
    expect(s.offered()).toEqual(expect.arrayContaining([expect.stringMatching(/^measure_humidity\} Vochtigheid 71%$/)]));
  });

  test('with a mistake in it says so under it and how it may be meant, and is not stored', async () => {
    const s = await chosen(YARD({ label: { text: 'Buiten {value}' } }));
    expect([s.picked(), s.area().value]).toEqual(['Eigen tekst', 'Buiten {value}']);
    await s.type('Buiten {value:numbr}');
    expect(await s.wrong()).toMatch(/:number.*De tekst wordt bewaard zodra hij klopt\.$/);
    await s.type(`Buiten ${'x'.repeat(120)}`);
    expect(await s.wrong()).toMatch(/120.*De tekst wordt bewaard zodra hij klopt\.$/);
    expect([s.edits, s.spot().label, s.area().value.length]).toEqual([[], { text: 'Buiten {value}' }, 127]);
    // a value that is not there now can come back
    await s.type('Buiten {measure_temprature}');
    expect(await s.wrong()).toContain('measure_temperature');
  });

  test('is one step back for all that is typed, and shows what that step makes of it', async () => {
    const s = await chosen(YARD({ label: { text: 'Buiten' } }));
    await s.type('Buiten {', 'Buiten {value}', 'Buiten {value} nu');
    expect([s.edits.length, new Set(s.edits.map(({ group }) => group)).size, s.edits[0]!.group]).toEqual([2, 1, 'plan:label:t-1@0']);
    await s.elsewhere({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', at: { 't-1': [{ ...s.spot(), label: { text: 'Buiten' } }] } });
    expect([s.area().value, s.picked()]).toEqual(['Buiten', 'Eigen tekst']);
    await s.elsewhere({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', at: { 't-1': [aSpot({ x: AT[0], y: AT[1] })] } });
    expect([s.field(), s.picked()]).toEqual([undefined, 'Naam']);
  });

  test('that is made empty is gone, and its field is still there to go on in', async () => {
    const s = await chosen(YARD({ label: { text: 'Buiten' } }));
    const area = s.area();
    await s.type('');
    expect([s.spot().label, s.picked(), s.area() === area, deepActiveElement() === area]).toEqual([undefined, 'Eigen tekst', true, true]);
    await s.type('T', 'Tu', 'Tuin');
    expect([s.spot().label, s.area() === area, s.area().value]).toEqual([{ text: 'Tuin' }, true, 'Tuin']);
    await s.type(' ');
    await s.pick('Waarde');
    expect([s.spot(), s.field()]).toEqual([{ floor: 'f-in', x: 228, y: 60, look: 'icon', text: 'value' }, undefined]);
  });

  test('is taken away by another choice', async () => {
    const s = await chosen(YARD({ text: 'both', label: { text: 'Buiten' } }));
    await s.pick('Naam');
    expect([s.spot(), s.field(), s.picked(), s.edits.length]).toEqual([{ floor: 'f-in', x: 228, y: 60, look: 'icon' }, undefined, 'Naam', 1]);
    await s.pick('Eigen tekst');
    expect([s.area().value, s.edits.length]).toEqual(['', 1]);
  });

  test('is still there when it is chosen how the point looks, whether it could be stored or not', async () => {
    const look = (s: Awaited<ReturnType<typeof chosen>>) => s.all('mh-choice-group').find((one) => (one as ChoiceBase).label === 'Toon als') as ChoiceBase;
    const s = await chosen(LAMP());
    const pick = (name: string) => s.click([...look(s).shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')].find((one) => renderedText(one).trim() === name));
    await s.pick('Eigen tekst');
    // nothing is typed yet
    await pick('Vlak');
    expect([look(s).value, s.picked(), s.area().value, s.spot().look]).toEqual(['area', 'Eigen tekst', '', 'area']);
    await s.type('Buiten {measure_temp');
    for (const [name, id] of [['Icoon', 'icon'], ['Vlak', 'area'], ['Waarde', 'value']] as const) {
      await pick(name);
      expect([look(s).value, s.picked(), s.area().value, s.spot().look, s.spot().label]).toEqual([id, 'Eigen tekst', 'Buiten {measure_temp', id, undefined]);
    }
  });

  test('begins anew with another point, also when what was typed could not be stored', async () => {
    const other = lampTile('t-2', 'right', [aSpot({ x: 600, y: 200, label: { text: 'Hallamp' } })]);
    const s = await chosen(undefined, { tiles: [YARD({ label: { text: 'Buiten' } }), other] });
    await s.type('Buiten {');
    await s.tap([600, 200]);
    expect([s.chosen(), s.area().value]).toEqual([['t-2@0'], 'Hallamp']);
    await s.tap(AT);
    expect([s.area().value, s.edits]).toEqual(['Buiten', []]);
  });

  test('says that the real state stays there, for all that has one and for nothing else', async () => {
    const real: [string, TileLayout, boolean][] = [
      ['a lock', tileLayout({ kind: 'guard', id: 't-1', deviceId: 'lock', size: 'single' }, on()), true],
      ['a garage door', tileLayout({ kind: 'guard', id: 't-1', deviceId: 'garage', size: 'single' }, on()), true],
      ['a contact', sensorTile('t-1', 'front', 'alarm_contact', on()), true],
      ['a smoke alarm', sensorTile('t-1', 'smoke', 'alarm_smoke', on()), true],
      ['a lamp', LAMP(), false], ['a thermometer', YARD(), false],
    ];
    for (const [what, tile, there] of real) {
      for (const available of [true, false]) {
        const s = await chosen(tile, { devices: HOUSE.map((one) => ({ ...one, available })) });
        expect([what, s.reads().includes(REAL)]).toEqual([what, false]);
        await s.pick('Eigen tekst');
        expect([what, available, s.reads().includes(REAL)]).toEqual([what, available, there]);
        document.body.replaceChildren();
      }
    }
  });

  test('gives an example that is there: a button says what it does, and a flow only knows the time', async () => {
    const example = (s: Awaited<ReturnType<typeof chosen>>) => s.inside('#help')[0]!.textContent;
    const bell = await chosen(tileLayout({ kind: 'button', id: 't-1', deviceId: 'bell', size: 'single', capabilityId: 'button' }, on()));
    await bell.pick('Eigen tekst');
    expect(example(bell)).toBe('Zet een waarde tussen accolades, bijvoorbeeld {state}.');
    document.body.replaceChildren();
    const s = await chosen({ ...flowTile('t-1', 'f1'), ...on() }, {
      context: (ctx) => { ctx.store.load(snapshot(HOUSE, { flows: [{ id: 'f1', name: 'Goedenacht', kind: 'flow', startable: true }] })); return ctx; },
    });
    await s.pick('Eigen tekst');
    expect(example(s)).toBe('Zet een waarde tussen accolades, bijvoorbeeld {time}.');
    await s.type('Nu {time}');
    expect([s.spot().label, await s.wrong()]).toEqual([{ text: 'Nu {time}' }, '']);
  });
});

test('a text of ones own is written with only the keyboard', async () => {
  const s = await chosen();
  s.group().focus();
  for (let i = 0; i < 4; i += 1) await s.press('ArrowRight');
  expect([s.picked(), s.focused()]).toEqual(['Eigen tekst', 'own']);
  await s.type('Buiten {hum');
  await s.type('Buiten {measure_h');
  await s.press('Enter');
  expect([s.area().value, s.spot().label]).toEqual(['Buiten {measure_humidity}', { text: 'Buiten {measure_humidity}' }]);
  // Escape is about the list first, and Enter does nothing by itself
  await s.press('Enter');
  expect([s.chosen(), s.spot().label]).toEqual([['t-1@0'], { text: 'Buiten {measure_humidity}' }]);
});
