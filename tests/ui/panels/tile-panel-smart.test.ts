// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { tilesFor } from '../../../src/dashboard/classify';
import type { Device, Flow, HomeySnapshot } from '../../../src/homey/types';
import type { BoardView } from '../../../src/layout/board';
import type { TilePatch } from '../../../src/layout/edit';
import type { TileLayout } from '../../../src/layout/types';
import type { PopupGroup } from '../../../src/ui/model/popup-view';
import '../../../src/ui/tiles/index';
import '../../../src/ui/panels/tile-panel';
import type { GestureFacts, MhTilePanel } from '../../../src/ui/panels/tile-panel';
import { cap, device } from '../../helpers/build';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { tileLayout } from '../../helpers/layout';
import { key, mount, record, settle } from '../../helpers/mount';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', zoneId: 'z-1', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
const air = device({
  id: 'air', name: 'Lucht', deviceClass: 'sensor', zoneId: 'z-1',
  caps: [cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 800 }), cap('measure_humidity', { title: 'Vocht', units: '%', value: 0.52, min: 0, max: 1 })],
});
const door = device({ id: 'door', name: 'Achterdeur', zoneId: 'z-1', caps: [cap('alarm_contact', { type: 'boolean', title: 'Contact', value: false, titleTrue: 'Open', titleFalse: 'Dicht' })] });
const dimmer = device({ id: 'dimmer', name: 'Eettafel', deviceClass: 'light', zoneId: 'z-1', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { setable: true, min: 0, max: 1, value: 0.4 })] });
const lock = device({ id: 'lock', name: 'Voordeur', deviceClass: 'lock', zoneId: 'z-1', caps: [cap('locked', { type: 'boolean', setable: true, value: true })] });
const flows: Flow[] = [{ id: 'f-2', name: 'Zomer', kind: 'flow', startable: true }, { id: 'f-1', name: 'Avondsfeer', kind: 'advanced', startable: true }];
const snapshot = (flowAccess: HomeySnapshot['flowAccess'] = 'works'): HomeySnapshot => ({
  devices: { lamp, air, door, dimmer, lock }, zones: { 'z-1': { id: 'z-1', name: 'Woonkamer', parent: null, icon: 'livingroom' } }, flows, flowAccess,
} as unknown as HomeySnapshot);
const board: BoardView = { id: 'own:home', left: [], right: [] };
const boards = [{ id: 'own:living', name: 'Woonkamer' }, { id: 'view:rooms', name: 'Kamers' }];

const popupGroups: PopupGroup[] = [
  { id: 'view:overview', name: 'Overzicht', choices: [
    { target: { boardId: 'view:overview' }, name: 'Het hele dashboard', icon: 'dashboard', tooDeep: true },
    { target: { boardId: 'view:overview', sectionId: 'lights' }, name: 'Verlichting', icon: 'lightbulb', tooDeep: false },
  ] },
  { id: 'own:extra', name: 'Extra', choices: [{ target: { boardId: 'own:extra' }, name: 'Het hele dashboard', icon: 'yard', tooDeep: false }] },
  { id: 'view:rooms', name: 'Kamers', choices: [{ target: { zoneId: 'z-1' }, name: 'Woonkamer', icon: 'chair', tooDeep: false }] },
];

const tileOf = (d: Device, partial: Partial<TileLayout> = {}) => tileLayout(tilesFor(d)[0]!, { id: 't-1', ...partial });
type Patch = { patch: TilePatch; typing?: string | boolean };

async function panel(d: Device, tile = tileOf(d), props: Record<string, unknown> = {}) {
  const element = await mount<MhTilePanel>('mh-tile-panel', {
    open: true, tile, device: d, sectionName: 'Verlichting', snapshot: snapshot(), board, boards, canStartFlows: true, popupGroups, ...props,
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
  const order = [...sensor.element.shadowRoot!.querySelectorAll('section > h3, mh-show-rules, mh-gesture-part, mh-limit-part')]
    .map((el) => (el.localName === 'h3' ? el.textContent : el.localName));
  expect(order.slice(order.indexOf('mh-show-rules'))).toEqual(['mh-show-rules', 'mh-gesture-part', 'mh-limit-part', 'Breedte', 'Hoogte']);
  expect(deepAll(sensor.element, 'h3').map((h) => h.textContent)).toEqual(expect.arrayContaining(['Tonen', 'Wat de tegel doet', 'Kleur bij een grens']));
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
  const radios = () => p.part('mh-gesture-part').shadowRoot!.querySelector('mh-radio-list') as HTMLElement & { options: { id: string; label: string }[]; value: string };
  expect(radios().options.map((o) => o.label)).toEqual(['Aan of uit (zoals nu)', 'Het venster openen', 'Een flow starten', 'Naar een dashboard of kamer', 'Een pop-up openen', 'Niets']);
  expect(deepText(p.part('mh-gesture-part'))).toContain('Vasthouden: het venster openen.');
  p.choose(radios(), 'nothing');
  expect(p.patches).toEqual([{ patch: { tap: { do: 'nothing' } } }]);
  await p.apply({ tap: { do: 'nothing' } });
  p.choose(radios(), 'default');
  expect(p.patches.at(-1)).toEqual({ patch: { tap: null } });
});

test('a flow is chosen from a list with search; a lock warns that it asks first', async () => {
  const p = await panel(lamp);
  p.choose(p.part('mh-gesture-part').shadowRoot!.querySelector('mh-radio-list')!, 'flow');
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
  expect(deepText(p.part('mh-gesture-part'))).toContain('Zomer');
  expect(deepText(p.part('mh-gesture-part'))).toContain('Een flow start met één tik, ook als hij een slot opent.');
});

test('a flow that is gone says so; without the right to start flows the choice is grey and says why', async () => {
  const gone = await panel(lamp, tileOf(lamp, { tap: { do: 'flow', flowId: 'f-9', flowKind: 'flow' } }));
  expect(deepText(gone.part('mh-gesture-part'))).toContain('Deze flow bestaat niet meer.');
  document.body.replaceChildren();
  const locked = await panel(lamp, tileOf(lamp), { canStartFlows: false, flowsNote: 'Deze sleutel mag geen flows starten.' });
  const radios = locked.part('mh-gesture-part').shadowRoot!.querySelector('mh-radio-list') as HTMLElement & { options: { id: string; disabled?: boolean }[] };
  expect(radios.options.find((o) => o.id === 'flow')?.disabled).toBe(true);
  expect(deepText(locked.part('mh-gesture-part'))).toContain('Deze sleutel mag geen flows starten.');
});

test('a dashboard, the rooms or one room; a dashboard that is gone says so', async () => {
  const p = await panel(lamp);
  p.choose(p.part('mh-gesture-part').shadowRoot!.querySelector('mh-radio-list')!, 'place');
  await p.flush();
  expect(p.sheet().heading).toBe('Een dashboard of kamer kiezen');
  const picker = p.part('mh-place-picker');
  expect(deepAll(picker, '[data-place]').map((row) => row.dataset.place)).toEqual(['own:living', 'view:rooms', 'room:z-1']);
  deep(picker, '[data-place="room:z-1"] .row-main').click();
  expect(p.patches).toEqual([{ patch: { tap: { do: 'room', zoneId: 'z-1' } } }]);
  document.body.replaceChildren();
  const gone = await panel(lamp, tileOf(lamp, { tap: { do: 'board', boardId: 'own:gone' } }));
  expect(deepText(gone.part('mh-gesture-part'))).toContain('Dit dashboard bestaat niet meer.');
});

/** What has the focus, also inside a part of a part. */
const focused = (): Element | null => { let active = document.activeElement; while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement; return active; };
const openList = async (p: Awaited<ReturnType<typeof panel>>, what: 'flow' | 'place' | 'popup') => { p.choose(deep(p.part('mh-gesture-part'), 'mh-radio-list'), what); await p.flush(); };
const popupRow = (p: Awaited<ReturnType<typeof panel>>, group: string, name: string) =>
  deepAll(p.part('mh-popup-picker'), `[role="group"][aria-label="${group}"] button`).find((row) => deepText(row).includes(name))!;

test('a pop-up is chosen from the dashboards with their sections and the rooms; nothing is stored before', async () => {
  const p = await panel(lamp);
  await openList(p, 'popup');
  expect([p.sheet().heading, p.sheet().back]).toEqual(['Kies een pop-up', true]);
  const picker = p.part('mh-popup-picker');
  expect(deepAll(picker, 'h3').map((h) => h.textContent)).toEqual(['Overzicht', 'Extra', 'Kamers']);
  expect(deepAll(picker, '[role="group"]').map((group) => [group.getAttribute('aria-label'), deepAll(group, 'button mh-icon').map((icon) => icon.getAttribute('name'))]))
    .toEqual([['Overzicht', ['dashboard', 'lightbulb']], ['Extra', ['yard']], ['Kamers', ['chair']]]);
  expect(p.patches).toEqual([]);
  popupRow(p, 'Overzicht', 'Verlichting').click();
  await p.flush();
  expect(p.patches).toEqual([{ patch: { tap: { do: 'popup', boardId: 'view:overview', sectionId: 'lights' } } }]);
  expect(p.sheet().back).toBe(false);
});

test('a whole dashboard and a room can be a pop-up too', async () => {
  const p = await panel(lamp);
  await openList(p, 'popup');
  popupRow(p, 'Extra', 'Het hele dashboard').click();
  await p.flush();
  await openList(p, 'popup');
  popupRow(p, 'Kamers', 'Woonkamer').click();
  expect(p.patches).toEqual([{ patch: { tap: { do: 'popup', boardId: 'own:extra' } } }, { patch: { tap: { do: 'popup', zoneId: 'z-1' } } }]);
});

test('the pop-up that is chosen stands under the choices and can be changed; one that is gone says so', async () => {
  const p = await panel(lamp, tileOf(lamp, { tap: { do: 'popup', boardId: 'view:overview', sectionId: 'lights' } }));
  const chosen = () => deep(p.part('mh-gesture-part'), '.chosen');
  expect((deep(p.part('mh-gesture-part'), 'mh-radio-list') as HTMLElement & { value: string }).value).toBe('popup');
  expect(deepText(deep(chosen(), '.grow'))).toBe('Overzicht · Verlichting');
  expect(deep(chosen(), 'mh-icon').getAttribute('name')).toBe('bottom_sheets');
  deep(chosen(), 'mh-button').click();
  await p.flush();
  expect(deepAll(p.element, 'mh-popup-picker').length).toBe(1);
  expect(p.patches).toEqual([]);
  document.body.replaceChildren();
  const gone = await panel(lamp, tileOf(lamp, { tap: { do: 'popup', boardId: 'view:overview', sectionId: 'own:gone' } }));
  expect(deepText(deep(gone.part('mh-gesture-part'), '.chosen .grow'))).toBe('Deze pop-up bestaat niet meer.');
});

test('a pop-up that would be one too many cannot be chosen, and says why to everyone', async () => {
  const p = await panel(lamp);
  await openList(p, 'popup');
  const row = popupRow(p, 'Overzicht', 'Het hele dashboard');
  // it stays among the buttons, so somebody with a keyboard gets to the reason
  expect([row.getAttribute('aria-disabled'), row.hasAttribute('disabled'), row.getAttribute('aria-label')]).toEqual(['true', false, 'Het hele dashboard']);
  const reason = (row.getRootNode() as ShadowRoot).getElementById(row.getAttribute('aria-describedby')!)!;
  expect([reason.textContent, row.contains(reason)]).toEqual(['Dan komen er meer dan drie pop-ups boven elkaar.', true]);
  row.click();
  await p.flush();
  expect([p.patches, p.sheet().back]).toEqual([[], true]);
  const free = popupRow(p, 'Overzicht', 'Verlichting');
  expect(['aria-disabled', 'aria-describedby', 'aria-label'].map((name) => free.hasAttribute(name))).toEqual([false, false, false]);
});

test('Tab goes past a pop-up that cannot be chosen, to every one after it and back', async () => {
  const deepEnd = { target: { boardId: 'own:deep' }, name: 'Kelder', icon: 'stairs', tooDeep: true } as const;
  const p = await panel(lamp, tileOf(lamp), { popupGroups: [...popupGroups, { id: 'own:deep', name: 'Kelder', choices: [deepEnd] }] });
  await openList(p, 'popup');
  const back = deep(deep(p.sheet(), 'mh-button[label="Terug"]'), 'button');
  const rows = deepAll(p.part('mh-popup-picker'), '.row-main');
  const off = rows.map((row) => row.getAttribute('aria-disabled') === 'true');
  expect(off).toEqual([true, false, false, false, true]);
  /** Null when the browser takes its own next step. */
  const tab = (from: HTMLElement, shiftKey = false) => { from.focus(); return key(from, 'Tab', { shiftKey }).defaultPrevented ? focused() : null; };
  expect(rows.map((row) => tab(row))).toEqual([null, null, null, null, back]);
  expect(rows.map((row) => tab(row, true))).toEqual([null, null, null, null, null]);
  expect(tab(back, true)).toBe(rows.at(-1));
});

test('back from a list, and after a choice in it, the focus is on what opened it', async () => {
  const choice = () => (focused()?.getAttribute('role') === 'radio' ? (focused() as HTMLElement).dataset.id : focused()?.className);
  const p = await panel(lamp);
  for (const what of ['popup', 'flow', 'place'] as const) {
    await openList(p, what);
    deep(p.sheet(), 'mh-button[label="Terug"]').click();
    await p.flush();
    expect([what, choice()]).toEqual([what, what]);
  }
  expect(p.patches).toEqual([]);
  await openList(p, 'popup');
  popupRow(p, 'Kamers', 'Woonkamer').click();
  await p.flush();
  expect(choice()).toBe('popup');
});

/** The settings scrolled down, and what is brought into sight from then on, with how. */
const scrolledTo = (p: Awaited<ReturnType<typeof panel>>, top: number) => {
  const body = deep(p.sheet(), '.body');
  body.scrollTop = top;
  const shown: [string, unknown][] = [];
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement, how) { shown.push([this.dataset.id ?? this.className, how]); });
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  return { body, shown, focus };
};
const frame = () => new Promise((done) => { requestAnimationFrame(done); });

test('after a choice in a list the settings are where they were, with what was chosen in sight, and the focus moves nothing', async () => {
  const p = await panel(lamp);
  const { body, shown, focus } = scrolledTo(p, 380);
  await openList(p, 'popup');
  // a list begins at its start
  expect([p.sheet().back, body.scrollTop]).toEqual([true, 0]);
  body.scrollTop = 45;
  p.element.addEventListener('set-tile', (event) => { p.element.tile = { ...p.element.tile!, ...(event as CustomEvent<Patch>).detail.patch } as TileLayout; });
  popupRow(p, 'Kamers', 'Woonkamer').click();
  await p.flush();
  await frame();
  expect([body.scrollTop, (focused() as HTMLElement).dataset.id]).toEqual([380, 'popup']);
  // no further than needed, and at once: nothing here moves by itself
  expect(shown).toEqual([['popup', { block: 'nearest' }], ['chosen', { block: 'nearest' }]]);
  expect(focus.mock.lastCall).toEqual([{ preventScroll: true }]);
});

test('back without a choice, and from a condition, the settings are where they were too; another tile begins at the top', async () => {
  const p = await panel(lamp);
  const { body, shown } = scrolledTo(p, 240);
  await openList(p, 'place');
  deep(p.sheet(), 'mh-button[label="Terug"]').click();
  await p.flush();
  await frame();
  expect([body.scrollTop, shown]).toEqual([240, [['place', { block: 'nearest' }]]]);
  p.choose(p.part('mh-show-rules').shadowRoot!.querySelector('mh-choice-group')!, 'only');
  await p.flush();
  expect([p.sheet().back, body.scrollTop]).toEqual([true, 0]);
  deep(p.part('mh-rule-picker'), '[data-pick="self:active"] mh-button').click();
  await p.flush();
  await frame();
  expect([p.sheet().back, body.scrollTop]).toEqual([false, 240]);
  await openList(p, 'popup');
  p.element.tile = tileOf(lamp, { id: 't-2' });
  await p.flush();
  await frame();
  expect([p.sheet().back, body.scrollTop]).toEqual([false, 0]);
});

test('with only the arrow keys every choice of the list is reached, past the ones that open a list of their own', async () => {
  const p = await panel(lamp);
  const list = () => deep(p.part('mh-gesture-part'), 'mh-radio-list');
  deep(list(), '[data-id="default"]').focus();
  const seen: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    key(focused()!, 'ArrowDown');
    await p.flush();
    const { tap } = p.patches.at(-1)?.patch ?? {};
    if (!p.sheet().back) await p.apply({ tap });
    seen.push(p.sheet().back ? p.sheet().heading : deepText(focused()!).trim());
    if (p.sheet().back) { deep(p.sheet(), 'mh-button[label="Terug"]').click(); await p.flush(); }
  }
  expect(seen).toEqual(['Het venster openen', 'Een flow kiezen', 'Een dashboard of kamer kiezen', 'Kies een pop-up', 'Niets', 'Aan of uit (zoals nu)']);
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
  const p = await panel(lock, tileOf(lock, { tap: { do: 'flow', flowId: 'f-1', flowKind: 'advanced' } }));
  const help = [...p.part('mh-gesture-part').shadowRoot!.querySelectorAll('.help')].map((line) => line.textContent).join(' ');
  expect(help).toContain('vasthouden start hem meteen');
  expect(help).not.toContain('het venster openen');
});

/** What the app knows of the gestures on this tile: per gesture its own pop-ups, one of which is one too many for a double tap only. */
const gestures: GestureFacts = {
  popups: (gesture) => popupGroups.map((group) => ({ ...group, choices: group.choices.map((choice) => ({ ...choice, tooDeep: gesture === 'double' && choice.name === 'Verlichting' })) })),
  popupName: (target) => ('sectionId' in target && target.sectionId === 'lights' ? 'Verlichting' : null),
};
const POPUP = { do: 'popup', boardId: 'view:overview', sectionId: 'lights' } as const;
type Radios = HTMLElement & { value: string; options: { id: string; label: string }[] };
const radiosOf = (p: Awaited<ReturnType<typeof panel>>) => deep(p.part('mh-gesture-part'), 'mh-radio-list') as Radios;
const gesturesOf = (p: Awaited<ReturnType<typeof panel>>) => deepAll(p.part('mh-gesture-part'), 'mh-choice-group')[0] as Radios | undefined;
const helpOf = (p: Awaited<ReturnType<typeof panel>>) => [...p.part('mh-gesture-part').shadowRoot!.querySelectorAll('.help')].map((line) => line.textContent).join(' ');

test('holding and a double tap can be chosen only once the app knows of them; until then there is the tap, as there was', async () => {
  const without = await panel(lamp, tileOf(lamp, { hold: { do: 'nothing' } }));
  expect(gesturesOf(without)).toBeUndefined();
  expect(deepText(without.part('mh-gesture-part'))).not.toMatch(/dubbeltik/i);
  expect(radiosOf(without).value).toBe('default');
  document.body.replaceChildren();
  const p = await panel(lamp, tileOf(lamp), { gestures });
  expect([gesturesOf(p)!.value, gesturesOf(p)!.options.map(({ label }) => label)]).toEqual(['tap', ['Tik', 'Vasthouden', 'Dubbeltik']]);
});

test('a choice for holding or a double tap is one change of the tile, and as now takes it away', async () => {
  const p = await panel(lamp, tileOf(lamp), { gestures });
  p.choose(gesturesOf(p)!, 'hold');
  await p.flush();
  p.choose(radiosOf(p), 'self');
  expect(p.patches).toEqual([{ patch: { hold: { do: 'self' } } }]);
  await p.apply({ hold: { do: 'self' } });
  expect([gesturesOf(p)!.value, radiosOf(p).value]).toEqual(['hold', 'self']);
  p.choose(radiosOf(p), 'default');
  expect(p.patches.at(-1)).toEqual({ patch: { hold: null } });
  p.choose(gesturesOf(p)!, 'double');
  await p.flush();
  p.choose(radiosOf(p), 'open');
  expect(p.patches.at(-1)).toEqual({ patch: { double: { do: 'open' } } });
  expect(p.patches).toHaveLength(3);
});

test('a flow, a place and a pop-up for holding come from the same lists, and back is the same gesture with the focus on the same choice', async () => {
  const p = await panel(lamp, tileOf(lamp), { gestures });
  p.choose(gesturesOf(p)!, 'hold');
  await p.flush();
  for (const what of ['popup', 'flow', 'place'] as const) {
    await openList(p, what);
    expect(p.sheet().back).toBe(true);
    deep(p.sheet(), 'mh-button[label="Terug"]').click();
    await p.flush();
    expect([what, gesturesOf(p)!.value, (focused() as HTMLElement).dataset.id]).toEqual([what, 'hold', what]);
  }
  expect(p.patches).toEqual([]);
  await openList(p, 'flow');
  deep(p.part('mh-flow-picker'), '[data-flow="f-2"] .row-main').click();
  await p.flush();
  await openList(p, 'place');
  deep(p.part('mh-place-picker'), '[data-place="view:rooms"] .row-main').click();
  await p.flush();
  await openList(p, 'popup');
  popupRow(p, 'Overzicht', 'Verlichting').click();
  await p.flush();
  expect(p.patches).toEqual([{ patch: { hold: { do: 'flow', flowId: 'f-2', flowKind: 'flow' } } }, { patch: { hold: { do: 'rooms' } } }, { patch: { hold: POPUP } }]);
  expect([gesturesOf(p)!.value, (focused() as HTMLElement).dataset.id]).toEqual(['hold', 'popup']);
});

test('what is chosen for the gesture that is shown stands under it by name, and the sentence says what the others open', async () => {
  const p = await panel(lamp, tileOf(lamp, { tap: { do: 'room', zoneId: 'z-1' }, hold: POPUP, double: { do: 'flow', flowId: 'f-1', flowKind: 'advanced' } }), { gestures });
  const chosen = () => deepText(deep(p.part('mh-gesture-part'), '.chosen .grow'));
  expect([chosen(), helpOf(p)]).toEqual(['Woonkamer', 'Vasthouden: Verlichting openen. Dubbeltik: Avondsfeer starten.']);
  p.choose(gesturesOf(p)!, 'hold');
  await p.flush();
  expect([chosen(), helpOf(p)]).toEqual(['Overzicht · Verlichting', 'Tik: Woonkamer openen. Dubbeltik: Avondsfeer starten.']);
  p.choose(gesturesOf(p)!, 'double');
  await p.flush();
  expect(chosen()).toBe('Avondsfeer');
});

test('a pop-up that would be one too many is off for the gesture it is one too many for', async () => {
  const p = await panel(lamp, tileOf(lamp), { gestures });
  const off = async (gesture: string) => {
    p.choose(gesturesOf(p)!, gesture);
    await p.flush();
    await openList(p, 'popup');
    const row = popupRow(p, 'Overzicht', 'Verlichting');
    const found = [row.getAttribute('aria-disabled'), deepText(row).includes('Dan komen er meer dan drie pop-ups boven elkaar.')];
    deep(p.sheet(), 'mh-button[label="Terug"]').click();
    await p.flush();
    return found;
  };
  expect(await off('hold')).toEqual([null, false]);
  expect(await off('double')).toEqual(['true', true]);
  expect(await off('tap')).toEqual([null, false]);
});

test('a lamp that dims says so, and a red tile says what its gestures do when it is not red', async () => {
  const p = await panel(dimmer, tileOf(dimmer), { gestures });
  p.choose(gesturesOf(p)!, 'hold');
  await p.flush();
  expect(radiosOf(p).options[0]!.label).toBe('Zoals nu: het venster; op de telefoon dimt hij');
  await p.apply({ hold: { do: 'open' } });
  expect([radiosOf(p).value, helpOf(p)]).toEqual(['open', 'Tik: aan of uit. Dubbeltik: niets. Op de telefoon dimt vasthouden deze lamp nu niet meer; dimmen kan nog met de schuif en in het venster.']);
  document.body.replaceChildren();
  const smoke = device({ id: 'smoke', name: 'Rook', zoneId: 'z-1', caps: [cap('alarm_smoke', { type: 'boolean', title: 'Rook', value: true })] });
  const red = await panel(smoke, tileOf(smoke, { hold: POPUP }), { gestures });
  expect(helpOf(red)).toBe('Vasthouden: Verlichting openen. Dubbeltik: niets.');
});

test('a lamp and a plug that cannot be reached for a moment show what was chosen, and the window can be chosen instead', async () => {
  for (const of of [dimmer, lamp]) for (const gesture of ['hold', 'double'] as const) {
    const p = await panel({ ...of, available: false }, tileOf(of, { [gesture]: { do: 'self' } }), { gestures });
    expect([of.id, radiosOf(p).options[0]!.label]).toEqual([of.id, 'Aan of uit (zoals nu)']);
    p.choose(gesturesOf(p)!, gesture);
    await p.flush();
    expect([of.id, gesture, radiosOf(p).value, radiosOf(p).options.find(({ id }) => id === 'self')?.label]).toEqual([of.id, gesture, 'self', 'Aan of uit']);
    expect(helpOf(p)).toContain('Tik: aan of uit.');
    // of a plug holding opens the window by itself: there that is as now
    const window = gesture === 'hold' && of === lamp ? 'default' : 'open';
    deep(radiosOf(p), `[data-id="${window}"]`).click();
    expect(p.patches).toEqual([{ patch: { [gesture]: window === 'open' ? { do: 'open' } : null } }]);
    document.body.replaceChildren();
  }
});

test('a flow without a name is called that in the settings of the tile', async () => {
  const nameless = { ...snapshot(), flows: [{ id: 'f-3', name: ' ', kind: 'flow', startable: true }] } as unknown as HomeySnapshot;
  const p = await panel(lock, tileOf(lock, { tap: { do: 'flow', flowId: 'f-3', flowKind: 'flow' } }), { gestures, snapshot: nameless });
  expect([deepText(deep(p.part('mh-gesture-part'), '.chosen .grow')), helpOf(p)]).toEqual(['Naamloze flow', expect.stringContaining('Vasthouden: Naamloze flow starten.')]);
  p.choose(gesturesOf(p)!, 'hold');
  await p.flush();
  expect(radiosOf(p).options[0]!.label).toBe('Naamloze flow starten (zoals nu)');
});

test('a lock has no on or off for any gesture, and says why', async () => {
  const p = await panel(lock, tileOf(lock), { gestures });
  for (const gesture of ['tap', 'hold', 'double']) {
    p.choose(gesturesOf(p)!, gesture);
    await p.flush();
    expect([gesture, radiosOf(p).options.some(({ label }) => /aan of uit/i.test(label)), deepText(deep(p.part('mh-gesture-part'), 'mh-note')).includes('Een slot gaat nooit open of dicht')]).toEqual([gesture, false, true]);
  }
});

test('the choice of a gesture begins at the tap for another tile, and when the window is opened again', async () => {
  const p = await panel(lamp, tileOf(lamp), { gestures });
  const shown = async () => { const was = gesturesOf(p)!.value; p.choose(gesturesOf(p)!, 'hold'); await p.flush(); return [was, gesturesOf(p)!.value]; };
  expect(await shown()).toEqual(['tap', 'hold']);
  p.element.tile = tileOf(lamp, { id: 't-2' });
  await p.flush();
  expect(await shown()).toEqual(['tap', 'hold']);
  p.element.open = false;
  await p.flush();
  p.element.open = true;
  await p.flush();
  expect(gesturesOf(p)!.value).toBe('tap');
});

test('with only the keyboard every choice of holding is made, from the choice of the gesture on', async () => {
  const p = await panel(lamp, tileOf(lamp), { gestures });
  p.element.addEventListener('set-tile', (event) => { p.element.tile = { ...p.element.tile!, ...(event as CustomEvent<Patch>).detail.patch } as TileLayout; });
  deep(gesturesOf(p)!, '[data-id="tap"]').focus();
  key(focused()!, 'ArrowRight');
  await p.flush();
  expect([(focused() as HTMLElement).dataset.id, gesturesOf(p)!.value]).toEqual(['hold', 'hold']);
  deep(radiosOf(p), '[tabindex="0"]').focus();
  const seen: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    key(focused()!, 'ArrowDown');
    await p.flush();
    if (p.sheet().back) { seen.push(p.sheet().heading); deep(p.sheet(), 'mh-button[label="Terug"]').click(); await p.flush(); }
    else seen.push(deepText(focused()!).trim());
  }
  expect(seen).toEqual(['Aan of uit', 'Kies een pop-up', 'Een flow kiezen', 'Een dashboard of kamer kiezen', 'Niets', 'Zoals nu: het venster']);
});

test('buttons for a flow and widgets have no part for gestures', async () => {
  const flowTile = await panel(lamp, tileLayout({ kind: 'flow', id: 't-1', flowId: 'f-1', flowKind: 'advanced', size: 'single' } as never, { id: 't-1' }), { gestures });
  expect(deepAll(flowTile.element, 'mh-gesture-part')).toEqual([]);
  for (const tag of ['mh-show-panel', 'mh-widget-panel', 'mh-hero-panel']) expect([tag, /gesture-part/.test(readFileSync(`src/ui/panels/${tag.slice(3)}.ts`, 'utf8'))]).toEqual([tag, false]);
});
