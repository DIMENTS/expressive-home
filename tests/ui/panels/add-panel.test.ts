// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { boardFromDashboard } from '../../../src/layout/board';
import { createTranslate } from '../../../src/i18n';
import type { MhButton } from '../../../src/ui/parts/button';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { SectionLayout, TileLayout } from '../../../src/layout/types';
import { PLAN_LIMITS } from '../../../src/plan/types';
import '../../../src/ui/panels/add-panel';
import type { MhAddPanel } from '../../../src/ui/panels/add-panel';
import { BUILT_IN_WIDGETS } from '../../../src/widgets/catalog';
import { STORE_ID } from '../../../src/widgets/stores';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { camper } from '../../helpers/camper';
import { fakeInfos } from '../../helpers/fake-stores';
import { board, hubLayout, overview, ownSection } from '../../helpers/layout';
import { mount, record, settle } from '../../helpers/mount';
import { aFloor } from '../../helpers/plans';

afterEach(() => { document.body.replaceChildren(); });

async function panel(props: Record<string, unknown> = {}) {
  const fake = camper();
  let n = 0;
  const element = await mount<MhAddPanel>('mh-add-panel', {
    open: true, ctx: fake.ctx, sectionName: 'Klimaat', boardName: 'Overzicht', board: boardFromDashboard(fake.dashboard, 'overview'), newId: () => `t-${++n}`, ...props,
  });
  await settle(deep(element, 'mh-device-list') as never);
  const adds = record<{ tiles: TileLayout[]; name: string }>(element, 'add-tiles');
  const list = () => deep(element, 'mh-device-list');
  const row = (id: string) => list().shadowRoot!.querySelector<HTMLElement>(`[data-device="${id}"]`)!;
  const plus = (host: HTMLElement) => host.querySelector<HTMLElement>('mh-button')!;
  const expand = async (id: string) => { row(id).querySelector<HTMLElement>('.row-main')!.click(); await settle(list() as never); await settle(element); await settle(list() as never); };
  return { ...fake, element, adds, list, row, plus, expand };
}
const wait = async (element: MhAddPanel) => { await settle(element); for (const el of deepAll(element, 'mh-device-list')) await settle(el as never); };

test('the panel names the section and the dashboard', async () => {
  const { element } = await panel();
  const sheet = deep(element, 'mh-sheet') as HTMLElement & { heading: string; subheading: string };
  expect([sheet.heading, sheet.subheading]).toEqual(['Toevoegen aan Klimaat', 'Overzicht']);
});

test('the plus adds the tiles the app would choose to the section', async () => {
  const p = await panel();
  p.plus(p.row('device-13')).click();
  expect(p.adds).toEqual([{
    name: p.snapshot.devices['device-13']!.name,
    tiles: [
      // a sensor tile placed after the update has its history behind the value once it is made wide
      { id: 't-1', spec: { kind: 'sensor', id: 't-1', deviceId: 'device-13', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: true, trend: true }, size: 'single', label: null, icon: null, source: 'device' },
      { id: 't-2', spec: { kind: 'sensor', id: 't-2', deviceId: 'device-13', size: 'single', capabilityId: 'measure_humidity', showCapabilityTitle: true, trend: true }, size: 'single', label: null, icon: null, source: 'device' },
    ],
  }]);
  expect(p.plus(p.row('device-13')).getAttribute('label')).toBe(`${p.snapshot.devices['device-13']!.name} toevoegen`);
});

test('a value adds one tile from that value', async () => {
  const p = await panel();
  expect(p.row('device-3').querySelector('.row-main')!.getAttribute('aria-expanded')).toBe('false');
  await p.expand('device-3');
  expect(p.row('device-3').querySelector('.row-main')!.getAttribute('aria-expanded')).toBe('true');
  expect(deepText(p.list())).toContain('Of één waarde als eigen tegel:');
  const value = p.list().shadowRoot!.querySelector<HTMLElement>('[data-value="measure_starlink_download"]')!;
  p.plus(value).click();
  const title = p.snapshot.devices['device-3']!.capabilities['measure_starlink_download']!.title;
  expect(p.adds).toEqual([{
    name: `${p.snapshot.devices['device-3']!.name} · ${title}`,
    tiles: [{ id: 't-1', spec: { kind: 'sensor', id: 't-1', deviceId: 'device-3', size: 'single', capabilityId: 'measure_starlink_download', showCapabilityTitle: true, trend: true }, size: 'single', label: null, icon: null, source: 'value' }],
  }]);
});

test('the same device can be added twice, with new ids', async () => {
  const p = await panel();
  p.plus(p.row('device-8')).click();
  p.plus(p.row('device-8')).click();
  expect(p.adds.map((a) => a.tiles[0]!.id)).toEqual(['t-1', 't-2']);
  expect(p.element.open).toBe(true);
});

test('what is in the hero is in the list as an ordinary device', async () => {
  const p = await panel();
  expect(p.row('device-9').textContent).toContain('In de blikvanger');
  p.plus(p.row('device-9')).click();
  expect(p.adds[0]!.tiles[0]!.spec).toMatchObject({ deviceId: 'device-9' });
  expect(p.row('device-1').textContent!.replace(/\s+/g, ' ')).toContain('Op dit dashboard · Verlichting');
});

test('searching narrows the list; no match says so', async () => {
  const p = await panel();
  const name = p.snapshot.devices['device-3']!.name;
  const field = deep(p.element, 'mh-text-field');
  field.dispatchEvent(new CustomEvent('input', { detail: { value: name }, bubbles: true, composed: true }));
  await wait(p.element);
  expect(p.row('device-3')).not.toBeNull();
  expect(p.list().shadowRoot!.querySelectorAll('[data-device]').length).toBeLessThan(27);
  field.dispatchEvent(new CustomEvent('input', { detail: { value: 'bestaat niet' }, bubbles: true, composed: true }));
  await wait(p.element);
  expect(deepText(p.element)).toContain('Geen apparaat met die naam.');
});

test('flows have their own list and add a flow tile', async () => {
  const p = await panel();
  deep(p.element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'flows' }, bubbles: true, composed: true }));
  await wait(p.element);
  const rows = deepAll(p.element, '[data-flow]');
  expect(rows).toHaveLength(2);
  expect(rows[0]!.textContent!.replace(/\s+/g, ' ')).toContain('Op dit dashboard · Flows');
  p.plus(rows[1]!).click();
  expect(p.adds).toEqual([{ name: 'Flow 2', tiles: [{ id: 't-1', spec: { kind: 'flow', id: 't-1', flowId: 'flow-2', flowKind: 'flow', size: 'single' }, size: 'single', label: null, icon: null, source: 'device' }] }]);
});

test('the current value of an opened device is live', async () => {
  const p = await panel();
  await p.expand('device-13');
  const shown = () => p.list().shadowRoot!.querySelector('[data-value="measure_temperature"]')!.textContent!;
  p.store.apply({ type: 'capability', deviceId: 'device-13', capabilityId: 'measure_temperature', value: 12.5, at: null });
  p.flush();
  await wait(p.element);
  expect(shown()).toContain('12,5');
});

test('the panel reports close, and follows the language', async () => {
  const p = await panel();
  const closes = record(p.element, 'close');
  deep(p.element, 'mh-sheet').dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  expect(closes).toHaveLength(1);
  p.element.ctx = { ...p.ctx, t: createTranslate('en') };
  await wait(p.element);
  expect((deep(p.element, 'mh-sheet') as HTMLElement & { heading: string }).heading).toBe('Add to Klimaat');
  expect(p.element.open).toBe(true);
});

test('the rooms are headings right under the title of the panel', async () => {
  const p = await panel();
  const list = deep(p.element, 'mh-device-list').shadowRoot!;
  expect(list.querySelectorAll('h3').length).toBeGreaterThan(0);
  expect(list.querySelectorAll('h4')).toHaveLength(0);
});

test('a button says what it is; on the app on the hub somebody without any hears how to get one', async () => {
  const flows = async (p: Awaited<ReturnType<typeof panel>>) => {
    deep(p.element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'flows' }, bubbles: true, composed: true }));
    await wait(p.element);
    return deepText(p.element);
  };
  const some = await panel();
  some.store.apply({ type: 'structure', zones: some.store.getSnapshot()!.zones, flows: [{ id: 'button:film', name: 'Film kijken', kind: 'flow', startable: true }] });
  some.flush();
  expect(await flows(some)).toContain('Knop van een flow');
  const none = await panel();
  none.state.served = true;
  none.store.apply({ type: 'structure', zones: none.store.getSnapshot()!.zones, flows: [] });
  none.flush();
  expect(await flows(none)).toContain('Er is op een dashboardknop gedrukt');
  const own = await panel();
  own.store.apply({ type: 'structure', zones: own.store.getSnapshot()!.zones, flows: [] });
  own.flush();
  expect(await flows(own)).toContain('Geen flow die je handmatig kunt starten.');
});

test('widgets have their own list; the plus adds one with its defaults, nothing else is added', async () => {
  const p = await panel();
  deep(p.element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'widgets' }, bubbles: true, composed: true }));
  await wait(p.element);
  const rows = deepAll(p.element, '[data-widget]');
  expect(rows.map((row) => row.getAttribute('data-widget'))).toEqual(['clock', 'note', 'board', 'gauge', 'countdown', 'group', 'weather', 'energy', 'calendar',
    'mood', 'logic', 'care', 'people', 'timeline', 'chart']);
  expect(p.adds).toEqual([]);
  p.plus(rows[0]!).click();
  expect(p.adds).toEqual([{ name: 'Klok', tiles: [{ id: 't-1', spec: { kind: 'widget', id: 't-1', size: 'wide', widget: 'clock', settings: {} }, size: 'wide', label: null, icon: null, source: 'device' }] }]);
});

describe('a list', () => {
  const listed = async (offered: 'yes' | 'no' | 'wait' | null, single = false) => {
    const now = { offered };
    const infos = fakeInfos([]);
    const stores = { ...infos.client, offered: () => now.offered };
    const fake = camper();
    (fake.ctx as { widgets?: unknown }).widgets = { boards: () => [], openBoard: () => {}, ...(offered === null ? {} : { stores }) };
    const p = await panel({ ctx: fake.ctx, single });
    deep(p.element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'widgets' }, bubbles: true, composed: true }));
    await wait(p.element);
    return { ...p, now, infos, row: () => deepAll(p.element, '[data-widget="list"]')[0] };
  };

  test('is there with the others, in a section and for a panel, and every one gets a store of its own', async () => {
    for (const single of [false, true]) {
      const p = await listed('yes', single);
      expect(deepAll(p.element, '[data-widget]').map((row) => row.getAttribute('data-widget'))).toEqual(BUILT_IN_WIDGETS.map(({ id }) => id));
      p.plus(p.row()!).click();
      p.plus(p.row()!).click();
      const settings = p.adds.map(({ tiles }) => (tiles[0]!.spec as WidgetTileSpec).settings);
      expect(settings).toEqual([{ store: expect.stringMatching(STORE_ID) }, { store: expect.stringMatching(STORE_ID) }]);
      expect(settings[0]).not.toEqual(settings[1]);
      expect(p.adds[0]).toMatchObject({ name: 'Lijstje', tiles: [{ size: 'wide', spec: { widget: 'list' } }] });
      document.body.replaceChildren();
    }
  });

  test('is not there when the app on the hub is of before, or where nothing can be kept', async () => {
    for (const offered of ['no', null] as const) {
      const p = await listed(offered);
      expect([p.row(), deepText(p.element).includes('Lijstje')]).toEqual([undefined, false]);
      document.body.replaceChildren();
    }
  });

  test('where nothing can be kept an own widget that keeps something does not come in either; until that is known it waits', async () => {
    for (const [offered, noStores] of [['no', true], [null, true], ['yes', false], ['wait', false]] as const) {
      const p = await listed(offered);
      expect([offered, (deep(p.element, 'mh-own-widgets') as HTMLElement & { noStores: boolean }).noStores]).toEqual([offered, noStores]);
      document.body.replaceChildren();
    }
  });

  test('waits until the hub said what it can do', async () => {
    const p = await listed('wait');
    expect([p.row()!.querySelector('.needs')!.textContent!.trim(), p.row()!.querySelector('mh-button')]).toEqual(['Even geduld…', null]);
    p.now.offered = 'yes';
    p.infos.say([]);
    await wait(p.element);
    expect([p.row()!.querySelector('.needs'), p.row()!.querySelectorAll('mh-button').length]).toEqual([null, 1]);
    // closed, it follows nothing
    p.element.open = false;
    await wait(p.element);
    expect(p.infos.listeners.size).toBe(0);
  });
});

test('the plus of an own widget places it in the first size its file has', async () => {
  const file = { format: 'expressive-home-widget', id: 'card', name: 'Card', html: '', css: '', js: '' };
  const placed = async (raw: Record<string, unknown>): Promise<TileLayout[]> => {
    const parsed = parseWidgetFile({ ...file, ...raw });
    if (!parsed.ok) throw new Error(parsed.reason);
    const fake = camper();
    (fake.ctx as { widgets?: unknown }).widgets = { boards: () => [], openBoard: () => {}, own: () => [parsed.widget] };
    const element = await mount<MhAddPanel>('mh-add-panel', { open: true, ctx: fake.ctx, sectionName: 'Klimaat', boardName: 'Overzicht', board: boardFromDashboard(fake.dashboard, 'overview'), newId: () => 't-1' });
    deep(element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'widgets' }, bubbles: true, composed: true }));
    await wait(element);
    const adds = record<{ tiles: TileLayout[]; name: string }>(element, 'add-tiles');
    deep(element, '[data-own="card"] mh-button.add').click();
    expect(adds.map(({ name }) => name)).toEqual(['Card']);
    document.body.replaceChildren();
    return adds[0]!.tiles;
  };
  const tile = (size: 'single' | 'wide', more: Partial<TileLayout> = {}): TileLayout =>
    ({ id: 't-1', spec: { kind: 'widget', id: 't-1', size, widget: 'own:card', settings: {} }, size, ...more, label: null, icon: null, source: 'device' });
  expect(await placed({ version: 1, sizes: ['wide', 'single'] })).toEqual([tile('wide')]);
  expect(await placed({ version: 1 })).toEqual([tile('single')]);
  expect(await placed({ version: 2, permissions: [], sizes: { cols: [3, 4], rows: [2, 3] } })).toEqual([tile('wide', { cols: 3, rows: 2 })]);
  // what keeps something gets a store of its own at once, a new one for each tile
  const keeps = { version: 2, permissions: ['storage'], settings: [{ id: 'store', type: 'store', title: 'Kept in' }] };
  const stores = [await placed(keeps), await placed(keeps)].map(([one]) => (one!.spec as WidgetTileSpec).settings);
  expect(stores).toEqual([{ store: expect.stringMatching(STORE_ID) }, { store: expect.stringMatching(STORE_ID) }]);
  expect(stores[0]).not.toEqual(stores[1]);
});

test('a widget that needs a right this key lacks is offered all the same, with a grey line that says which', async () => {
  const fake = camper({ missingWidgets: ['readMoods', 'setMood', 'readNotifications'] });
  const element = await mount<MhAddPanel>('mh-add-panel', { open: true, ctx: fake.ctx, sectionName: 'Klimaat', boardName: 'Overzicht', board: boardFromDashboard(fake.dashboard, 'overview'), newId: () => 't-1' });
  deep(element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'widgets' }, bubbles: true, composed: true }));
  await wait(element);
  const needs = (id: string) => deepAll(element, `[data-widget="${id}"] .needs`).map((line) => line.textContent!.trim());
  expect(needs('mood')).toEqual(['Vraagt het recht om moods te zien']);
  expect(needs('timeline')).toEqual(['Vraagt het recht om meldingen te zien']);
  expect([needs('logic'), needs('people'), needs('care'), needs('chart'), needs('clock')]).toEqual([[], [], [], [], []]);
  expect(deepAll(element, '[data-widget="mood"] mh-button')).toHaveLength(1);
});

test('away from home Who’s home is not offered to place: that is done at home', async () => {
  const fake = camper();
  (fake.ctx as { widgets?: unknown }).widgets = { boards: () => [], openBoard: () => {}, ownAtHomeOnly: () => true };
  const element = await mount<MhAddPanel>('mh-add-panel', { open: true, ctx: fake.ctx, sectionName: 'Klimaat', boardName: 'Overzicht', board: boardFromDashboard(fake.dashboard, 'overview'), newId: () => 't-1' });
  deep(element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'widgets' }, bubbles: true, composed: true }));
  await wait(element);
  expect(deepAll(element, '[data-widget="people"] mh-button')).toHaveLength(0);
  expect(deepAll(element, '[data-widget="people"] .needs').map((line) => line.textContent!.trim())).toEqual(['Alleen thuis neer te zetten']);
  // the rest may, Logic too: it only shows until changing is turned on at home
  expect([deepAll(element, '[data-widget="logic"] mh-button'), deepAll(element, '[data-widget="mood"] mh-button')].map((buttons) => buttons.length)).toEqual([1, 1]);
});

test('choosing devices, flows or widgets keeps the same choice, so the focus stays on it and Escape still closes', async () => {
  const p = await panel();
  const choice = deep(p.element, 'mh-choice-group');
  for (const value of ['flows', 'widgets', 'devices', 'widgets', 'flows']) {
    choice.dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true }));
    await wait(p.element);
    expect([value, deep(p.element, 'mh-choice-group') === choice]).toEqual([value, true]);
    expect(choice.isConnected).toBe(true);
  }
});

test('in single mode a multi-tile device emits only its primary tile and closes immediately', async () => {
  const emptyBoard = { id: 'b-panel', left: [], right: [], arrangement: { kind: 'panel' as const } };
  const p = await panel({ single: true, sectionName: 'Paneel', board: emptyBoard });
  const closes = record(p.element, 'close');
  expect((deep(p.element, 'mh-sheet') as HTMLElement & { heading: string }).heading).toBe('Toevoegen aan Paneel');
  p.plus(p.row('device-13')).click();
  expect(p.adds).toHaveLength(1);
  expect(p.adds[0]!.tiles).toHaveLength(1);
  expect(p.adds[0]!.tiles[0]!.spec).toMatchObject({ kind: 'sensor', deviceId: 'device-13', capabilityId: 'measure_temperature' });
  expect(closes).toHaveLength(1);
});

test('in single mode adding a value, flow or widget emits one tile and closes', async () => {
  const p = await panel({ single: true, sectionName: 'Paneel' });
  const closes = record(p.element, 'close');

  await p.expand('device-3');
  const value = p.list().shadowRoot!.querySelector<HTMLElement>('[data-value="measure_starlink_download"]')!;
  p.plus(value).click();
  expect(p.adds).toHaveLength(1);
  expect(closes).toHaveLength(1);

  deep(p.element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'flows' }, bubbles: true, composed: true }));
  await wait(p.element);
  p.plus(deepAll(p.element, '[data-flow]')[0]!).click();
  expect(p.adds).toHaveLength(2);
  expect(closes).toHaveLength(2);

  deep(p.element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'widgets' }, bubbles: true, composed: true }));
  await wait(p.element);
  p.plus(deepAll(p.element, '[data-widget]')[0]!).click();
  expect(p.adds).toHaveLength(3);
  expect(closes).toHaveLength(3);
});

test('for a panel an own widget that cannot fill one has no plus and says so; one that can is placed in its first size', async () => {
  const read = (raw: Record<string, unknown>): WidgetFile => {
    const parsed = parseWidgetFile({ format: 'expressive-home-widget', html: '', css: '', js: '', permissions: [], ...raw });
    if (!parsed.ok) throw new Error(parsed.reason);
    return parsed.widget;
  };
  const files = [
    read({ version: 2, id: 'tile', name: 'Tile', sizes: { cols: [1, 2] } }),
    read({ version: 2, id: 'panel', name: 'Panel', sizes: { cols: [3, 4], rows: [2, 3], panel: true } }),
    read({ version: 1, id: 'old', name: 'Old', sizes: ['wide'] }),
  ];
  const shown = async (single: boolean) => {
    const fake = camper();
    fake.ctx.widgets = { boards: () => [], openBoard: () => {}, own: () => files };
    const element = await mount<MhAddPanel>('mh-add-panel', { open: true, ctx: fake.ctx, single, sectionName: 'Paneel', boardName: 'Overzicht', board: boardFromDashboard(fake.dashboard, 'overview'), newId: () => 't-1' });
    deep(element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value: 'widgets' }, bubbles: true, composed: true }));
    await wait(element);
    const plus = (id: string) => deepAll(element, `[data-own="${id}"] mh-button.add`);
    return { element, plus, needs: (id: string) => deepAll(element, `[data-own="${id}"] .needs`).map((line) => line.textContent!.trim()) };
  };

  const panel = await shown(true);
  expect(files.map(({ id }) => [id, panel.plus(id).length, panel.needs(id)])).toEqual([['tile', 0, ['Niet als paneel']], ['panel', 1, []], ['old', 1, []]]);
  // the rest of its row stays: it can still be shared
  expect(deepAll(panel.element, '[data-own="tile"] mh-button').map((button) => (button as MhButton).label)).toEqual(['Tile delen of weghalen', 'Tile openen in de werkbank']);
  const adds = record<{ tiles: TileLayout[]; name: string }>(panel.element, 'add-tiles');
  panel.plus('panel')[0]!.click();
  expect(adds).toEqual([{ name: 'Panel', tiles: [
    { id: 't-1', spec: { kind: 'widget', id: 't-1', size: 'wide', widget: 'own:panel', settings: {} }, size: 'wide', cols: 3, rows: 2, label: null, icon: null, source: 'device' },
  ] }]);
  document.body.replaceChildren();

  // in a section every one of them has its plus
  const section = await shown(false);
  expect(files.map(({ id }) => [id, section.plus(id).length, section.needs(id)])).toEqual([['tile', 1, []], ['panel', 1, []], ['old', 1, []]]);
});

describe('a floor plan', () => {
  const PLAN = { floors: [aFloor('f-in')] };
  const van = ownSection('own:van', [], { name: 'Camper', plan: PLAN });
  const layout = (...sections: SectionLayout[]) => hubLayout([overview(null), board('d-2', sections)]);
  const rows = (element: MhAddPanel) => [...element.shadowRoot!.querySelectorAll<HTMLElement>('[data-plan]')];
  const names = (element: MhAddPanel) => rows(element).map((row) => row.querySelector('.text')!.firstChild!.nextSibling!.textContent);
  const reports = (element: MhAddPanel) => { const closed = record(element, 'close'); return { added: record<{ from: SectionLayout | null }>(element, 'add-plan'), closed }; };

  test('is not in the window before the app can make one', async () => {
    const { element } = await panel({ layout: layout(van), single: true });
    const { element: alike } = await panel({ single: true });
    expect(rows(element)).toEqual([]);
    expect(deepText(element)).toBe(deepText(alike));
    // nor without the layout to tell whether there is room
    expect(rows((await panel({ canPlan: true })).element)).toEqual([]);
  });

  test('is one row above everything else, that asks for a new one and closes the window', async () => {
    const { element } = await panel({ canPlan: true, layout: layout(van) });
    expect(names(element)).toEqual(['Plattegrond']);
    const [row] = rows(element);
    expect(row!.compareDocumentPosition(deep(element, 'mh-choice-group')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const { added, closed } = reports(element);
    expect(row!.querySelector('mh-button')!.getAttribute('label')).toBe('Plattegrond toevoegen');
    row!.querySelector<HTMLElement>('mh-button')!.click();
    expect([added, closed]).toEqual([[{ from: null }], [null]]);
  });

  test('for a panel is also one of those in the house', async () => {
    const { element } = await panel({ canPlan: true, layout: layout(van), single: true });
    expect(names(element)).toEqual(['Plattegrond Camper', 'Plattegrond']);
    const { added } = reports(element);
    rows(element)[0]!.querySelector<HTMLElement>('mh-button')!.click();
    expect(added).toEqual([{ from: van }]);
    expect(names((await panel({ canPlan: true, layout: layout(), single: true })).element)).toEqual(['Plattegrond']);
  });

  test('says why there cannot be one more, and has nothing to press then', async () => {
    const { element } = await panel({ canPlan: true, layout: layout(...Array.from({ length: PLAN_LIMITS.plans }, (_, i) => ({ ...van, id: `own:${i}` }))) });
    expect(rows(element)[0]!.querySelector('mh-button')).toBeNull();
    expect(rows(element)[0]!.querySelector('.needs')!.textContent).toBe('Er kunnen hooguit 8 plattegronden in huis zijn.');
    element.layout = layout();
    await settle(element);
    expect(rows(element)[0]!.querySelector('.needs')).toBeNull();
  });

  test('stands beside every list, and not where own widgets are read, shared or taken in', async () => {
    const { element } = await panel({ canPlan: true, layout: layout() });
    for (const value of ['flows', 'widgets']) {
      deep(element, 'mh-choice-group').dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true }));
      await settle(element);
      expect(rows(element)).toHaveLength(1);
    }
    element.at = { kind: 'import' };
    await settle(element);
    expect(rows(element)).toEqual([]);
    Object.assign(element, { at: null, own: { kind: 'list' }, workbench: 'read' });
    await settle(element);
    expect(rows(element)).toEqual([]);
  });
});
