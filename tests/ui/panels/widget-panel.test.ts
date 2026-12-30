// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/panels/widget-panel';
import { t } from '../../../src/i18n';
import { builtInSettings } from '../../../src/widgets/settings';
import type { TileLayout } from '../../../src/layout/types';
import { inside, mount, record } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const tile = (widget: string, settings: Record<string, string | number | boolean | null> = {}): TileLayout =>
  ({ id: 't-1', spec: { kind: 'widget', id: 't-1', size: 'single', widget, settings }, size: 'single', label: null, icon: null, source: 'device' });

const open = (widget: string, settings = {}) => mount<HTMLElement>('mh-widget-panel', {
  open: true, t, tile: tile(widget, settings), settings: builtInSettings(widget, t), sectionName: 'Woonkamer',
  picks: { boards: [{ id: 'd-1', name: 'Slaapkamer', icon: 'bed' }], devices: [], capabilities: () => [], flows: [] },
});

test('a note asks for a title, a text of more lines and the accent', async () => {
  const panel = await open('note', { title: 'Boodschappen' });
  const sheet = inside(panel, 'mh-sheet');
  const fields = panel.shadowRoot!.querySelectorAll('mh-text-field');
  expect(fields).toHaveLength(2);
  expect((fields[1] as HTMLElement & { multiline: boolean }).multiline).toBe(true);
  expect(sheet.getAttribute('heading')).toBe('Boodschappen');
  const seen = record<{ patch: { spec: { settings: Record<string, unknown> } }; typing?: boolean }>(panel, 'set-tile');
  fields[0]!.dispatchEvent(new CustomEvent('input', { detail: { value: 'Lijst' } }));
  expect(seen[0]!.patch.spec.settings).toEqual({ title: 'Lijst' });
  expect(seen[0]!.typing).toBe(true);
});

test('a link offers the dashboards to choose from', async () => {
  const panel = await open('board');
  const list = inside<HTMLElement & { options: { id: string; label: string }[] }>(panel, 'mh-radio-list');
  expect(list.options).toEqual([{ id: 'd-1', label: 'Slaapkamer' }]);
  const seen = record<{ patch: { spec: { settings: Record<string, unknown> } } }>(panel, 'set-tile');
  list.dispatchEvent(new CustomEvent('change', { detail: { value: 'd-1' } }));
  expect(seen[0]!.patch.spec.settings).toEqual({ board: 'd-1' });
});

test('the clock can show the date and the seconds, both switches', async () => {
  const panel = await open('clock');
  const switches = panel.shadowRoot!.querySelectorAll<HTMLElement & { checked: boolean }>('mh-switch');
  expect([...switches].map((s) => s.checked)).toEqual([true, false]);
});

test('removing is asked for with a button', async () => {
  const panel = await open('clock');
  const seen = record(panel, 'remove');
  inside(panel, 'mh-button[variant="danger"]').click();
  expect(seen).toHaveLength(1);
});

test('a setting with a search list searches as you type and keeps what is chosen', async () => {
  const asked: string[] = [];
  const panel = await mount<HTMLElement & { updateComplete: Promise<unknown> }>('mh-widget-panel', {
    open: true, t, tile: tile('app:com.example.twitch/channel', { channel: JSON.stringify({ name: 'Oud', id: '1' }) }),
    settings: [{ id: 'channel', type: 'autocomplete', title: 'Kanaal' }], sectionName: 'Woonkamer',
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [], search: async (setting: string, query: string) => { asked.push(`${setting}:${query}`); return [{ name: 'Kanaal een', description: 'live', value: JSON.stringify({ name: 'Kanaal een', id: '123' }) }]; } },
  });
  expect(panel.shadowRoot!.textContent).toContain('Oud');
  const seen = record<{ patch: { spec: { settings: Record<string, unknown> } } }>(panel, 'set-tile');
  inside(panel, 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value: 'kan' } }));
  await new Promise((done) => { setTimeout(done, 400); });
  await panel.updateComplete;
  expect(asked).toEqual(['channel:kan']);
  inside(panel, '[data-choice]').click();
  expect(seen[0]!.patch.spec.settings).toEqual({ channel: JSON.stringify({ name: 'Kanaal een', id: '123' }) });
});

const checks = (panel: HTMLElement) => [...panel.shadowRoot!.querySelectorAll<HTMLElement>('[role="checkbox"]')];
const ticked = (panel: HTMLElement) => checks(panel).filter((c) => c.getAttribute('aria-checked') === 'true').map((c) => c.textContent!.trim());

test('a list with ticks keeps ids with commas in the order they were ticked; what is gone shows as (weg) and can be unticked', async () => {
  const values = Array.from({ length: 9 }, (_, i) => ({ id: `v-${i + 1}`, title: `Variabele ${i + 1}` }));
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('logic', { ids: 'v-3,v-gone' }), sectionName: 'Woonkamer',
    settings: [{ id: 'ids', type: 'pick', title: 'Welke variabelen', values }],
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  expect(inside(panel, '[role="group"]').getAttribute('aria-label')).toBe('Welke variabelen');
  expect(checks(panel)).toHaveLength(10);
  expect(ticked(panel)).toEqual(['Variabele 3', '(weg)']);
  expect(panel.shadowRoot!.textContent).toContain('Hooguit 8');
  const seen = record<{ patch: { spec: { settings: Record<string, unknown> } } }>(panel, 'set-tile');
  checks(panel)[0]!.click();
  expect(seen[0]!.patch.spec.settings).toEqual({ ids: 'v-3,v-gone,v-1' });
  checks(panel).find((c) => c.textContent!.includes('(weg)'))!.click();
  expect(seen[1]!.patch.spec.settings).toEqual({ ids: 'v-3' });
});

test('with eight ticked the others cannot be ticked, and say so', async () => {
  const values = Array.from({ length: 9 }, (_, i) => ({ id: `v-${i + 1}`, title: `Variabele ${i + 1}` }));
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('logic', { ids: 'v-1,v-2,v-3,v-4,v-5,v-6,v-7,v-8' }), sectionName: 'Woonkamer',
    settings: [{ id: 'ids', type: 'pick', title: 'Welke variabelen', values }],
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  const last = checks(panel)[8]!;
  expect(last.getAttribute('aria-disabled')).toBe('true');
  expect(checks(panel)[0]!.hasAttribute('aria-disabled')).toBe(false);
  const seen = record(panel, 'set-tile');
  last.click();
  expect(seen).toHaveLength(0);
  checks(panel)[0]!.click();
  expect(seen).toHaveLength(1);
});

test('an id that cannot be kept whole is not offered', async () => {
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('timeline'), sectionName: 'Woonkamer',
    settings: [{ id: 'owners', type: 'pick', title: 'Van wie', values: [{ id: 'homey:manager:flow', title: 'Flows' }, { id: `homey:app:${'x'.repeat(120)}`, title: 'Lang' }, { id: 'a,b', title: 'Komma' }] }],
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  expect(checks(panel).map((c) => c.textContent!.trim())).toEqual(['Flows']);
});

test('a chart chooses at most four values with history from what the page gives', async () => {
  const history = Array.from({ length: 5 }, (_, i) => ({ id: `d-${i + 1}/measure_temperature`, title: `Kamer ${i + 1} · Temperatuur` }));
  const mountChart = (settings: Record<string, string>) => mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('chart', settings), sectionName: 'Woonkamer',
    settings: [{ id: 'values', type: 'values', title: 'Waarden' }],
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [], history },
  });
  const panel = await mountChart({ values: 'd-2/measure_temperature' });
  expect(ticked(panel)).toEqual(['Kamer 2 · Temperatuur']);
  expect(panel.shadowRoot!.textContent).toContain('Hooguit 4');
  const seen = record<{ patch: { spec: { settings: Record<string, unknown> } } }>(panel, 'set-tile');
  checks(panel)[0]!.click();
  expect(seen[0]!.patch.spec.settings).toEqual({ values: 'd-2/measure_temperature,d-1/measure_temperature' });
  document.body.replaceChildren();
  const full = await mountChart({ values: history.slice(0, 4).map(({ id }) => id).join(',') });
  expect(checks(full)[4]!.getAttribute('aria-disabled')).toBe('true');
});

test('a choice that cannot be chosen now is greyed with its reason in its title, and a setting may say a word under it', async () => {
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('chart', { form: 'together' }), sectionName: 'Woonkamer',
    settings: [{ id: 'form', type: 'dropdown', title: 'Vorm', default: 'apart', help: 'Ze staan onder elkaar.',
      values: [{ id: 'apart', title: 'Onder elkaar' }, { id: 'together', title: 'Samen · Alleen met dezelfde eenheid', disabled: true }] }],
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  const list = inside<HTMLElement & { options: { id: string; label: string; disabled?: boolean }[] }>(panel, 'mh-radio-list');
  expect(list.options).toEqual([{ id: 'apart', label: 'Onder elkaar' }, { id: 'together', label: 'Samen · Alleen met dezelfde eenheid', disabled: true }]);
  expect(inside(panel, 'section .help').textContent).toBe('Ze staan onder elkaar.');
});

test('with nothing to choose from, the setting says what it was given to say', async () => {
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('logic'), sectionName: 'Woonkamer',
    settings: [{ id: 'ids', type: 'pick', title: 'Welke variabelen', values: [], none: 'Je Homey heeft nog geen variabelen.' }],
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  expect(checks(panel)).toHaveLength(0);
  expect(panel.shadowRoot!.textContent).toContain('Je Homey heeft nog geen variabelen.');
});

test('a switch of a setting says under it what it does, where the widget says so', async () => {
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('logic'), sectionName: 'Woonkamer',
    settings: [{ id: 'adjust', type: 'checkbox', title: 'Aanpassen op het dashboard', default: false, help: 'Een flow die wacht, start meteen.' }],
    picks: { boards: [], devices: [], capabilities: () => [], flows: [] },
  });
  expect([...panel.shadowRoot!.querySelectorAll('.help')].map((node) => node.textContent)).toEqual(['Een flow die wacht, start meteen.']);
});

test('a list to tick says under it what choosing none means, where the widget says so', async () => {
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('people'), sectionName: 'Woonkamer',
    settings: [{ id: 'who', type: 'pick', title: 'Wie', help: 'Niemand gekozen: iedereen.', values: [{ id: 'u1', title: 'Sanne' }] }],
    picks: { boards: [], devices: [], capabilities: () => [], flows: [] },
  });
  expect([...panel.shadowRoot!.querySelectorAll('.help')].map((node) => node.textContent)).toEqual(['Hooguit 8', 'Niemand gekozen: iedereen.']);
});

test('away from home whom Who’s home shows, turning changing on, and the variables of a Logic that changes are set at home', async () => {
  const away = (widget: string, settings: Record<string, string | boolean>, defs: ReturnType<typeof builtInSettings>) => mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile(widget, settings), sectionName: 'Woonkamer', away: true, settings: defs,
    picks: { boards: [], devices: [], capabilities: () => [], flows: [] },
  });
  const who = [{ id: 'who', type: 'pick' as const, title: 'Wie', values: [{ id: 'u1', title: 'Sanne' }] }, { id: 'sleep', type: 'checkbox' as const, title: 'Slapen tonen', default: true }];
  const people = await away('people', { who: 'u1' }, who);
  expect(people.shadowRoot!.querySelectorAll('.check')).toHaveLength(0);
  expect([...people.shadowRoot!.querySelectorAll('.at-home')].map((note) => note.textContent!.trim())).toEqual(['Dit stel je thuis in.']);
  expect(people.shadowRoot!.querySelectorAll('mh-switch')).toHaveLength(1);
  const logic = [{ id: 'variables', type: 'pick' as const, title: 'Variabelen', values: [{ id: 'v1', title: 'Vakantie' }] }, { id: 'adjust', type: 'checkbox' as const, title: 'Aanpassen', default: false }];
  const looking = await away('logic', { variables: 'v1' }, logic);
  expect([looking.shadowRoot!.querySelectorAll('.check').length, looking.shadowRoot!.querySelectorAll('mh-switch').length, looking.shadowRoot!.querySelectorAll('.at-home').length]).toEqual([1, 0, 1]);
  const changing = await away('logic', { variables: 'v1', adjust: true }, logic);
  expect([changing.shadowRoot!.querySelectorAll('.check').length, changing.shadowRoot!.querySelectorAll('mh-switch').length, changing.shadowRoot!.querySelectorAll('.at-home').length]).toEqual([0, 1, 1]);
});

test('a list with ticks that is not read yet, or cannot be, says so; what was chosen stays as it is, never "(weg)"', async () => {
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('logic', { ids: 'v-3,v-4' }), sectionName: 'Woonkamer',
    settings: [{ id: 'ids', type: 'pick', title: 'Welke variabelen', values: [], waiting: 'De lijst wordt gelezen…' }],
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  expect(checks(panel)).toHaveLength(0);
  expect(inside(panel, 'section .help').textContent).toBe('De lijst wordt gelezen…');
  expect(panel.shadowRoot!.textContent).not.toContain('(weg)');
  document.body.replaceChildren();
  const chart = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('chart', { values: 'd-1/measure_temperature' }), sectionName: 'Woonkamer',
    settings: [{ id: 'values', type: 'values', title: 'Waarden' }],
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [], history: 'Geen verbinding' },
  });
  expect(checks(chart)).toHaveLength(0);
  expect(inside(chart, 'section .help').textContent).toBe('Geen verbinding');
});

test('a choice that starts another over: that other one goes with it, and only when the choice changes', async () => {
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('mood', { zone: 'living', moods: 'evening,movie' }), sectionName: 'Woonkamer',
    settings: [
      { id: 'zone', type: 'dropdown', title: 'Kamer', resets: ['moods'], values: [{ id: 'living', title: 'Woonkamer' }, { id: 'hall', title: 'Gang' }] },
      { id: 'moods', type: 'pick', title: 'Welke moods', values: [{ id: 'evening', title: 'Avond' }, { id: 'movie', title: 'Film' }] },
    ],
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  const seen = record<{ patch: { spec: { settings: Record<string, unknown> } } }>(panel, 'set-tile');
  const list = inside<HTMLElement>(panel, 'mh-radio-list');
  list.dispatchEvent(new CustomEvent('change', { detail: { value: 'living' } }));
  list.dispatchEvent(new CustomEvent('change', { detail: { value: 'hall' } }));
  expect(seen.map((event) => event.patch.spec.settings)).toEqual([{ zone: 'living', moods: 'evening,movie' }, { zone: 'hall' }]);
});

test('with no room left for one more, also below eight, the others cannot be ticked, and it says so', async () => {
  const id = (i: number) => `homey:app:${String(i).repeat(90)}`.slice(0, 100);
  const values = Array.from({ length: 6 }, (_, i) => ({ id: id(i + 1), title: `Afzender ${i + 1}` }));
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('timeline', { from: values.slice(0, 4).map((value) => value.id).join(',') }), sectionName: 'Woonkamer',
    settings: [{ id: 'from', type: 'pick', title: 'Van wie', values }],
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  expect(checks(panel).map((check) => check.getAttribute('aria-disabled'))).toEqual([null, null, null, null, 'true', 'true']);
  expect(panel.shadowRoot!.textContent).toContain('Meer past er niet bij');
});

test('widget panel offers width 1..4 and height 1..3 and reports cols/rows patches', async () => {
  const panel = await open('clock');
  const groups = [...panel.shadowRoot!.querySelectorAll<HTMLElement & { value: string; options: { id: string; label: string; disabled?: boolean }[] }>('mh-choice-group')];
  expect(groups).toHaveLength(2);
  expect([groups[0]!.value, groups[0]!.options.map((o) => o.id)]).toEqual(['1', ['1', '2', '3', '4']]);
  expect([groups[1]!.value, groups[1]!.options.map((o) => [o.id, o.label])]).toEqual(['1', [['1', '1 rij'], ['2', '2 rijen'], ['3', '3 rijen']]]);
  const seen = record<{ patch: { cols?: number; rows?: number } }>(panel, 'set-tile');
  groups[0]!.dispatchEvent(new CustomEvent('change', { detail: { value: '3' }, bubbles: true, composed: true }));
  groups[1]!.dispatchEvent(new CustomEvent('change', { detail: { value: '2' }, bubbles: true, composed: true }));
  expect(seen).toEqual([{ patch: { cols: 3 } }, { patch: { rows: 2 } }]);
});

test('a widget with a SECOND_ROW content setting enabled, cols >= 2, and height 1 (except chart) shows the minimum height note', async () => {
  const wideWeather: TileLayout = { ...tile('weather', { days: true }), size: 'wide' };
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: wideWeather, settings: builtInSettings('weather', t), sectionName: 'Woonkamer',
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  expect(panel.shadowRoot!.textContent).toContain('Met de gekozen extra inhoud blijft deze widget minstens twee rijen hoog.');

  document.body.replaceChildren();
  const singleWeather = await open('weather', { days: true });
  expect(singleWeather.shadowRoot!.textContent).not.toContain('Met de gekozen extra inhoud blijft deze widget minstens twee rijen hoog.');

  document.body.replaceChildren();
  const wideChart = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: { ...tile('chart', { taller: true }), size: 'wide' }, settings: builtInSettings('chart', t), sectionName: 'Woonkamer',
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  expect(wideChart.shadowRoot!.textContent).not.toContain('Met de gekozen extra inhoud blijft deze widget minstens twee rijen hoog.');

  document.body.replaceChildren();
  const tall = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: { ...wideWeather, rows: 2 }, settings: builtInSettings('weather', t), sectionName: 'Woonkamer',
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  expect(tall.shadowRoot!.textContent).not.toContain('Met de gekozen extra inhoud blijft deze widget minstens twee rijen hoog.');
});

test('in panel mode the widget panel uses Panel as subheading and hides width and height', async () => {
  const panel = await mount<HTMLElement>('mh-widget-panel', {
    open: true, t, tile: tile('clock'), settings: builtInSettings('clock', t), sectionName: 'Woonkamer', inPanel: true,
    picks: { boards: [], devices: [], switchable: [], capabilities: () => [], flows: [] },
  });
  expect(inside(panel, 'mh-sheet').getAttribute('subheading')).toBe('Paneel');
  expect(panel.shadowRoot!.querySelectorAll('mh-choice-group')).toHaveLength(0);
});


const one = (type: string, value: string | number | boolean | null | undefined, more: Record<string, unknown> = {}) => mount<HTMLElement>('mh-widget-panel', {
  open: true, t, tile: tile('own:example', value === undefined ? {} : { x: value }), sectionName: 'Woonkamer', widgetTitle: 'Voorbeeld', settings: [{ id: 'x', type, title: 'Een instelling', ...more }],
  picks: {
    boards: [{ id: 'd-1', name: 'Slaapkamer', icon: 'bed' }], devices: [{ id: 'a', title: 'Lamp' }, { id: 'b', title: 'Stekker' }], switchable: [{ id: 'b', title: 'Stekker' }],
    capabilities: () => [], flows: [{ id: 'f', title: 'Film' }], history: [{ id: 'a/dim', title: 'Lamp · Dimmen' }],
  },
});
/** What stands in the window for the one setting, before the part with conditions: the names of its elements, and its words. */
const drawn = (panel: HTMLElement): { elements: string; words: string[] } => {
  const parts = [...panel.shadowRoot!.querySelector('.fields')!.children];
  const own = parts.slice(0, parts.findIndex((part) => part.localName === 'mh-show-rules')).flatMap((part) => [part, ...part.querySelectorAll('*')]);
  return {
    elements: own.map((element) => element.localName).filter((name) => name !== 'span').join(' '),
    words: own.filter((element) => element.children.length === 0).map((element) => element.textContent!.trim()).filter((text) => text !== ''),
  };
};

test.each(['someDevices', 'zone', 'class', 'asset', 'store'])('a setting of the kind %s says that nothing is chosen yet, whatever is in it, and reports nothing', async (type) => {
  for (const value of [undefined, 'a,b']) {
    const panel = await one(type, value);
    const seen = record(panel, 'set-tile');
    expect(drawn(panel)).toEqual({ elements: 'section h3 p', words: ['Een instelling', 'Nog niets gekozen'] });
    inside(panel, 'section h3').click();
    inside(panel, 'section p').click();
    expect(seen).toEqual([]);
    document.body.replaceChildren();
  }
});

test.each([
  ['text', 'Hallo', {}, 'mh-text-field', []],
  ['textarea', 'Hallo', {}, 'mh-text-field', []],
  ['number', 5, {}, 'mh-text-field', []],
  ['checkbox', true, {}, 'div mh-switch', ['Een instelling']],
  ['dropdown', 'a', { values: [{ id: 'a', title: 'A' }] }, 'section h3 div mh-radio-list', ['Een instelling']],
  ['device', 'a', {}, 'section h3 div mh-radio-list', ['Een instelling']],
  ['capability', 'dim', { device: 'y' }, 'section h3 p', ['Een instelling', 'Nog niets gekozen']],
  ['flow', 'f', {}, 'section h3 div mh-radio-list', ['Een instelling']],
  ['board', 'd-1', {}, 'section h3 div mh-radio-list', ['Een instelling']],
  ['devices', 'b', {}, 'section h3 div div button mh-icon', ['Een instelling', 'Stekker']],
  ['anyDevices', 'b', {}, 'section h3 div div button mh-icon button mh-icon', ['Een instelling', 'Lamp', 'Stekker']],
  ['date', '2026-12-24', {}, 'section h3 input', ['Een instelling']],
  ['autocomplete', null, {}, 'section h3 p mh-text-field', ['Een instelling', 'Nog niets gekozen']],
  ['pick', 'a', { values: [{ id: 'a', title: 'A' }] }, 'section h3 p div div button mh-icon', ['Een instelling', 'Hooguit 8', 'A']],
  ['values', 'a/dim', {}, 'section h3 p div div button mh-icon', ['Een instelling', 'Hooguit 4', 'Lamp · Dimmen']],
])('a setting of the kind %s is drawn with its own choice', async (type, value, more, elements, words) => {
  expect(drawn(await one(type, value, more))).toEqual({ elements, words });
});
