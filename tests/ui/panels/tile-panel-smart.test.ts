// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import { tilesFor } from '../../../src/dashboard/classify';
import type { Device, Flow, HomeySnapshot } from '../../../src/homey/types';
import type { BoardView } from '../../../src/layout/board';
import type { TilePatch } from '../../../src/layout/edit';
import type { TileLayout } from '../../../src/layout/types';
import '../../../src/ui/tiles/index';
import '../../../src/ui/panels/tile-panel';
import type { MhTilePanel } from '../../../src/ui/panels/tile-panel';
import { cap, device } from '../../helpers/build';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { tileLayout } from '../../helpers/layout';
import { mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', zoneId: 'z-1', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
const air = device({
  id: 'air', name: 'Lucht', deviceClass: 'sensor', zoneId: 'z-1',
  caps: [cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 800 }), cap('measure_humidity', { title: 'Vocht', units: '%', value: 0.52, min: 0, max: 1 })],
});
const door = device({ id: 'door', name: 'Achterdeur', zoneId: 'z-1', caps: [cap('alarm_contact', { type: 'boolean', title: 'Contact', value: false, titleTrue: 'Open', titleFalse: 'Dicht' })] });
const flows: Flow[] = [{ id: 'f-2', name: 'Zomer', kind: 'flow', startable: true }, { id: 'f-1', name: 'Avondsfeer', kind: 'advanced', startable: true }];
const snapshot = (flowAccess: HomeySnapshot['flowAccess'] = 'works'): HomeySnapshot => ({
  devices: { lamp, air, door }, zones: { 'z-1': { id: 'z-1', name: 'Woonkamer', parent: null, icon: 'livingroom' } }, flows, flowAccess,
} as unknown as HomeySnapshot);
const board: BoardView = { id: 'own:home', left: [], right: [] };
const boards = [{ id: 'own:living', name: 'Woonkamer' }, { id: 'view:rooms', name: 'Kamers' }];

const tileOf = (d: Device, partial: Partial<TileLayout> = {}) => tileLayout(tilesFor(d)[0]!, { id: 't-1', ...partial });
type Patch = { patch: TilePatch; typing?: string | boolean };

async function panel(d: Device, tile = tileOf(d), props: Record<string, unknown> = {}) {
  const element = await mount<MhTilePanel>('mh-tile-panel', {
    open: true, tile, device: d, sectionName: 'Verlichting', snapshot: snapshot(), board, boards, canStartFlows: true, ...props,
  });
  await settle(element);
  const patches = record<Patch>(element, 'set-tile');
  const titles = () => [...element.shadowRoot!.querySelectorAll('h3')].map((h) => h.textContent);
  const part = <E extends HTMLElement>(tag: string) => deep(element, tag) as E;
  const choose = (host: Element, value: string) => host.dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true }));
  const type = (host: Element, value: string) => host.dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true }));
  /** Waits for the panel and every part inside it. */
  const flush = async () => { for (let i = 0; i < 3; i += 1) { await settle(element); for (const el of deepAll(element, '*')) if ('updateComplete' in el) await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete; } };
  const apply = async (patch: TilePatch) => { element.tile = { ...element.tile!, ...patch } as TileLayout; await flush(); };
  const sheet = () => deep(element, 'mh-sheet') as HTMLElement & { heading: string; back: boolean };
  const button = (text: string) => deepAll(element, 'mh-button').find((b) => deepText(b).trim() === text)!;
  return { element, patches, titles, part, choose, type, flush, apply, sheet, button };
}

test('the new parts stand after what the tile shows and before the size; limits only where there is a number', async () => {
  const sensor = await panel(air);
  // the parts and the sections of the panel itself, in the order they stand
  const order = [...sensor.element.shadowRoot!.querySelectorAll('section > h3, mh-show-rules, mh-tap-part, mh-limit-part')]
    .map((el) => (el.localName === 'h3' ? el.textContent : el.localName));
  expect(order.slice(order.indexOf('mh-show-rules'))).toEqual(['mh-show-rules', 'mh-tap-part', 'mh-limit-part', 'Breedte', 'Hoogte']);
  expect(deepAll(sensor.element, 'h3').map((h) => h.textContent)).toEqual(expect.arrayContaining(['Tonen', 'Wat een tik doet', 'Kleur bij een grens']));
  document.body.replaceChildren();
  const light = await panel(lamp);
  const lightTitles = deepAll(light.element, 'h3').map((h) => h.textContent);
  expect(lightTitles).toContain('Tonen');
  expect(lightTitles).not.toContain('Kleur bij een grens');
});

test('a quick choice of the tile itself becomes its condition, and the panel comes back', async () => {
  const p = await panel(lamp);
  p.choose(p.part('mh-show-rules').shadowRoot!.querySelector('mh-choice-group')!, 'only');
  await p.flush();
  expect([p.sheet().heading, p.sheet().back]).toEqual(['Voorwaarde toevoegen', true]);
  expect(deepText(p.part('mh-rule-picker'))).toContain('Deze tegel doet iets (aan, open of bezig)');
  deep(p.part('mh-rule-picker'), '[data-pick="self:active"] mh-button').click();
  await p.flush();
  expect(p.patches).toEqual([{ patch: { show: [{ self: 'active' }] } }]);
  expect(p.sheet().back).toBe(false);
});

test('a value of another device: a yes or no in the words of that value', async () => {
  const p = await panel(lamp, tileOf(lamp, { show: [{ self: 'active' }] }));
  p.button('Voorwaarde toevoegen').click();
  await p.flush();
  const picker = p.part('mh-rule-picker');
  deep(picker, '[data-device="door"] .row-main').click();
  await p.flush();
  deep(picker, '[data-value="alarm_contact"] mh-button').click();
  await p.flush();
  const radios = deep(picker, 'mh-radio-list') as HTMLElement & { options: { label: string }[] };
  expect(radios.options.map((o) => o.label)).toEqual(['Open', 'Dicht']);
  p.choose(radios, 'false');
  await p.flush();
  deepAll(picker, 'mh-button').find((b) => deepText(b).trim() === 'Toevoegen')!.click();
  expect(p.patches).toEqual([{ patch: { show: [{ self: 'active' }, { value: { deviceId: 'door', capabilityId: 'alarm_contact' }, is: false }] } }]);
});

test('a number condition, typed the Dutch way, only when it is whole; a humidity counts in percent', async () => {
  const p = await panel(lamp);
  p.choose(p.part('mh-show-rules').shadowRoot!.querySelector('mh-choice-group')!, 'only');
  await p.flush();
  const picker = p.part('mh-rule-picker');
  deep(picker, '[data-device="air"] .row-main').click();
  await p.flush();
  deep(picker, '[data-value="measure_humidity"] mh-button').click();
  await p.flush();
  expect(deepText(picker)).toContain('In %.');
  const add = () => deepAll(picker, 'mh-button').find((b) => deepText(b).trim() === 'Toevoegen')! as HTMLElement & { disabled: boolean };
  const field = deep(picker, 'mh-text-field') as HTMLElement & { value: string };
  expect(field.value).toBe('52');
  p.type(field, 'veel');
  await p.flush();
  expect(add().disabled).toBe(true);
  p.type(field, '70,5');
  await p.flush();
  add().click();
  expect(p.patches).toEqual([{ patch: { show: [{ value: { deviceId: 'air', capabilityId: 'measure_humidity' }, above: 70.5 }] } }]);
});

test('a condition is changed by a tap on it and taken away with its cross; none left is always', async () => {
  const rule = { value: { deviceId: 'air', capabilityId: 'measure_co2' }, above: 1000 };
  const p = await panel(lamp, tileOf(lamp, { show: [rule] }));
  const rules = p.part('mh-show-rules');
  expect(deepText(rules)).toContain('alleen als Lucht · CO₂ boven 1.000 ppm');
  deep(rules, '.what').click();
  await p.flush();
  expect(p.sheet().heading).toBe('Voorwaarde wijzigen');
  const field = deep(p.part('mh-rule-picker'), 'mh-text-field') as HTMLElement & { value: string };
  expect(field.value).toBe('1000');
  p.type(field, '1200');
  await p.flush();
  deepAll(p.part('mh-rule-picker'), 'mh-button').find((b) => deepText(b).trim() === 'Opslaan')!.click();
  await p.flush();
  expect(p.patches.at(-1)).toEqual({ patch: { show: [{ ...rule, above: 1200 }] } });
  await p.apply({ show: [rule] });
  deep(p.part('mh-show-rules'), '.rule mh-button').click();
  expect(p.patches.at(-1)).toEqual({ patch: { show: null } });
});

test('what a tap does: as now names what the tile does, the rest is stored, as now is nothing stored', async () => {
  const p = await panel(lamp);
  const radios = () => p.part('mh-tap-part').shadowRoot!.querySelector('mh-radio-list') as HTMLElement & { options: { id: string; label: string }[]; value: string };
  expect(radios().options.map((o) => o.label)).toEqual(['Aan of uit (zoals nu)', 'Het venster openen', 'Een flow starten', 'Naar een dashboard of kamer', 'Niets']);
  expect(deepText(p.part('mh-tap-part'))).toContain('Vasthouden opent altijd het venster.');
  p.choose(radios(), 'nothing');
  expect(p.patches).toEqual([{ patch: { tap: { do: 'nothing' } } }]);
  await p.apply({ tap: { do: 'nothing' } });
  p.choose(radios(), 'default');
  expect(p.patches.at(-1)).toEqual({ patch: { tap: null } });
});

test('a flow is chosen from a list with search; a lock warns that it asks first', async () => {
  const p = await panel(lamp);
  p.choose(p.part('mh-tap-part').shadowRoot!.querySelector('mh-radio-list')!, 'flow');
  await p.flush();
  expect([p.sheet().heading, p.sheet().back]).toEqual(['Een flow kiezen', true]);
  const picker = p.part('mh-flow-picker');
  expect(deepAll(picker, '[data-flow]').map((row) => row.dataset.flow)).toEqual(['f-1', 'f-2']);
  p.type(deep(picker, 'mh-text-field'), 'zom');
  await p.flush();
  expect(deepAll(picker, '[data-flow]').map((row) => row.dataset.flow)).toEqual(['f-2']);
  deep(picker, '[data-flow="f-2"] .row-main').click();
  await p.flush();
  expect(p.patches).toEqual([{ patch: { tap: { do: 'flow', flowId: 'f-2', flowKind: 'flow' } } }]);
  expect(p.sheet().back).toBe(false);
  await p.apply({ tap: { do: 'flow', flowId: 'f-2', flowKind: 'flow' } });
  expect(deepText(p.part('mh-tap-part'))).toContain('Zomer');
  expect(deepText(p.part('mh-tap-part'))).toContain('Een flow start met één tik, ook als hij een slot opent.');
});

test('a flow that is gone says so; without the right to start flows the choice is grey and says why', async () => {
  const gone = await panel(lamp, tileOf(lamp, { tap: { do: 'flow', flowId: 'f-9', flowKind: 'flow' } }));
  expect(deepText(gone.part('mh-tap-part'))).toContain('Deze flow bestaat niet meer.');
  document.body.replaceChildren();
  const locked = await panel(lamp, tileOf(lamp), { canStartFlows: false, flowsNote: 'Deze sleutel mag geen flows starten.' });
  const radios = locked.part('mh-tap-part').shadowRoot!.querySelector('mh-radio-list') as HTMLElement & { options: { id: string; disabled?: boolean }[] };
  expect(radios.options.find((o) => o.id === 'flow')?.disabled).toBe(true);
  expect(deepText(locked.part('mh-tap-part'))).toContain('Deze sleutel mag geen flows starten.');
});

test('a dashboard, the rooms or one room; a dashboard that is gone says so', async () => {
  const p = await panel(lamp);
  p.choose(p.part('mh-tap-part').shadowRoot!.querySelector('mh-radio-list')!, 'place');
  await p.flush();
  expect(p.sheet().heading).toBe('Een dashboard of kamer kiezen');
  const picker = p.part('mh-place-picker');
  expect(deepAll(picker, '[data-place]').map((row) => row.dataset.place)).toEqual(['own:living', 'view:rooms', 'room:z-1']);
  deep(picker, '[data-place="room:z-1"] .row-main').click();
  expect(p.patches).toEqual([{ patch: { tap: { do: 'room', zoneId: 'z-1' } } }]);
  document.body.replaceChildren();
  const gone = await panel(lamp, tileOf(lamp, { tap: { do: 'board', boardId: 'own:gone' } }));
  expect(deepText(gone.part('mh-tap-part'))).toContain('Dit dashboard bestaat niet meer.');
});

test('back from the limit of a value goes to the list, back from the list to the settings', async () => {
  const p = await panel(lamp);
  p.choose(p.part('mh-show-rules').shadowRoot!.querySelector('mh-choice-group')!, 'only');
  await p.flush();
  deep(p.part('mh-rule-picker'), '[data-device="air"] .row-main').click();
  await p.flush();
  deep(p.part('mh-rule-picker'), '[data-value="measure_co2"] mh-button').click();
  await p.flush();
  p.sheet().dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }));
  await p.flush();
  expect([p.sheet().back, deepAll(p.part('mh-rule-picker'), 'mh-device-list').length]).toEqual([true, 1]);
  p.sheet().dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }));
  await p.flush();
  expect(p.sheet().back).toBe(false);
  expect(p.patches).toEqual([]);
});

test('a limit is stored as it is typed, each field its own step; a field with no number is marked when it is left', async () => {
  const p = await panel(air);
  const limits = p.part('mh-limit-part');
  const field = (id: string) => deep(limits, `[data-limit="${id}"]`) as HTMLElement & { value: string; state: string };
  p.type(field('measure_co2/warn/above'), '1.000');
  expect(p.patches).toEqual([{ patch: { limits: { measure_co2: { warn: { above: 1000 } } } }, typing: 'limit:measure_co2/warn/above' }]);
  await p.apply({ limits: { measure_co2: { warn: { above: 1000 } } } });
  p.type(field('measure_co2/alarm/above'), 'x');
  await p.flush();
  expect(p.patches.length).toBe(1);
  field('measure_co2/alarm/above').dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
  await p.flush();
  expect(field('measure_co2/alarm/above').state).toBe('error');
  p.type(field('measure_co2/warn/above'), '');
  expect(p.patches.at(-1)).toEqual({ patch: { limits: null }, typing: 'limit:measure_co2/warn/above' });
  expect(deepText(limits)).toContain('In ppm. Leeg is geen grens.');
});

test('the fields of a limit stand out from the card they are on', () => {
  const css = (customElements.get('mh-limit-part') as unknown as { styles: { cssText?: string }[] }).styles.map((part) => part.cssText ?? '').join('\n');
  // without it a field has the colour of its card, and an empty one cannot be seen
  expect(css).toMatch(/\.level\s*\{[^}]*--field-bg:\s*var\(--sheet-bg\)/);
});

test('on a guarded device the help of a flow says how holding works there, and nothing against it', async () => {
  const part = await mount<HTMLElement>('mh-tap-part', { tap: { do: 'flow', flowId: 'f-1', flowKind: 'flow' }, now: 'window', canFlows: true, guarded: true, flowName: 'Avondsfeer' });
  const help = [...part.shadowRoot!.querySelectorAll('.help')].map((p) => p.textContent).join(' ');
  expect(help).toContain('vasthouden start hem meteen');
  expect(help).not.toContain('Vasthouden opent altijd het venster');
});
