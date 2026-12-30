import { vi } from 'vitest';
import type { WidgetTileSpec } from '../../src/dashboard/types';
import type { ShownDensity } from '../../src/theme/types';
import type { BoxContext, DashboardStatus } from '../../src/ui/app/context';
import { createTile } from '../../src/ui/tiles/registry';
import type { MhWidgetTile } from '../../src/ui/tiles/widget-tile';
import { readCalendar } from '../../src/widgets/calendar';
import { readEnergyReport } from '../../src/widgets/energy';
import { readWeather } from '../../src/widgets/weather';
import { mockCalendar } from '../../src/mock/calendar';
import { cap, device } from './build';
import { fakeLists, fakeStore, fakeStores, listSpec } from './fake-stores';
import { settle } from './mount';
import { fakeContext } from './ui-context';

/** The moment these widgets are looked at: 11:08 in the winter. */
export const WIDGETS_NOW = new Date(2026, 10, 30, 11, 8).getTime();

const hour = (h: number, days = 0): number => (WIDGETS_NOW + (h * 60 - 8 + days * 1440) * 60_000) / 1000;
const forecast = (time: number, max: number) => ({ time, iconId: 'clear_day', temperature: max, temperatureMax: max, temperatureMin: max - 3 });
const WEATHER = readWeather({
  when: new Date(WIDGETS_NOW).toISOString(), iconId: 'clouds_heavy_day', state: 'Geheel bewolkt', temperature: 6, temperatureMax: 8, temperatureMin: 2, temperatureUnits: '°C',
  forecastHourly: [0, 1, 2, 3, 4].map((h) => forecast(hour(h), 6 + h)), forecast: [1, 2, 3, 4, 5].map((day) => forecast(hour(1, day), 8 + day)),
});
const ENERGY = readEnergyReport({
  electricity: { consumedPeriod: 4.82, generatedPeriod: 6.2, batteryChargedPeriod: null, batteryDischargedPeriod: null, importedPeriod: null, exportedPeriod: null, devices: { consumed: { lamp: 1.1 } } },
  subReports: Object.fromEntries([8, 9, 10].map((h) => [new Date(2026, 10, 30, h).toISOString(), { electricity: { consumedPeriod: 0.6, generatedPeriod: 0.2 } }])),
});
const PEOPLE = ['Sanne', 'Joris'].map((name, at) => ({ id: `u${at}`, name, enabled: true, present: at === 0, asleep: false }));
const NOTICES = [{ id: 'n1', owner: 'homey:manager:flow', ownerName: 'Flows', at: WIDGETS_NOW - 180_000, text: 'De wasmachine is klaar.' }];
const MOODS = ['Avond', 'Film'].map((name) => ({ id: name, name, zone: 'living', devices: { lamp: ['onoff'] } }));
const VARIABLES = [{ id: 'guests', name: 'Gasten', type: 'boolean', value: true }, { id: 'washes', name: 'Wasbeurten', type: 'number', value: 3 }];

const house = () => [
  device({ id: 'lamp', name: 'Leeslamp', zoneId: 'living', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] }),
  device({ id: 'raam', name: 'Raamsensor', zoneId: 'living', deviceClass: 'sensor', caps: [cap('measure_battery', { value: 12 }), cap('measure_temperature', { units: '°C', decimals: 1, value: 21.2 })] }),
];

/** What a widget is set to here. */
const SETTINGS: Readonly<Record<string, WidgetTileSpec['settings']>> = {
  clock: { date: true }, note: { text: 'Oud papier aan de weg' }, gauge: { device: 'raam', capability: 'measure_temperature', min: 0, max: 40 }, countdown: { date: '2026-12-25' },
  board: { board: 'b2' }, group: { devices: 'lamp' }, weather: {}, energy: {}, calendar: {}, care: {}, people: {}, timeline: {},
  chart: { values: 'raam/measure_temperature' }, mood: {}, logic: { variables: 'guests,washes', adjust: true },
};
export const WHOLE_WIDGETS = ['clock', 'note', 'gauge', 'countdown', 'board', 'group', 'weather', 'energy', 'calendar', 'care', 'people', 'timeline'] as const;
export const BEHIND_WIDGETS = ['chart', 'mood', 'logic', 'list'] as const;

export function widgetSpec(widget: string, more: Partial<WidgetTileSpec> = {}): WidgetTileSpec {
  if (widget === 'list') return listSpec({}, more);
  return { kind: 'widget', id: `w-${widget}`, size: 'single', widget, settings: { ...SETTINGS[widget] }, ...more };
}

const source = <T>(value: T) => ({
  get: () => ({ value, at: WIDGETS_NOW, error: null }), refresh: () => {}, clear: () => {},
  listen: (listener: (state: { value: T; at: number; error: null }) => void) => { listener({ value, at: WIDGETS_NOW, error: null }); return () => {}; },
});

export interface WidgetHow { spec?: Partial<WidgetTileSpec>; density?: ShownDensity; box?: BoxContext; status?: Partial<DashboardStatus>; props?: Partial<Pick<MhWidgetTile, 'editing' | 'panel' | 'full'>>; /** Instead of what there is to read. */ widgets?: object }

/** A widget of the app with something to show, on the page. */
export async function widgetTile(widget: string, { spec, density = 'comfortable', box, status, props = {}, widgets = {} }: WidgetHow = {}) {
  const fake = fakeContext(house(), status);
  const did = { openBoard: vi.fn(), openCalendar: vi.fn(), openCare: vi.fn(), openPeople: vi.fn(), openTimeline: vi.fn(), openChart: vi.fn(), openLogic: vi.fn(), openMoods: vi.fn(), setMood: vi.fn(async () => true), setVariable: vi.fn(async () => true) };
  const store = fakeStore();
  store.lines('Melk', 'Brood');
  const energy = source(ENERGY);
  const calendar = readCalendar(mockCalendar(WIDGETS_NOW, 'nl', Intl.DateTimeFormat().resolvedOptions().timeZone));
  fake.ctx.widgets = {
    ...did, boards: () => [{ id: 'b2', name: 'Boven', icon: 'bed' }], weather: source(WEATHER), energy: () => energy, calendar: source(calendar), people: source(PEOPLE), timeline: source(NOTICES),
    moods: source(MOODS), variables: source(VARIABLES), stores: fakeStores(store).client, lists: fakeLists().access, ...widgets,
  } as never;
  if (box) Object.assign(fake.ctx, { box });
  const tile = createTile(widgetSpec(widget, spec), fake.ctx, density) as MhWidgetTile;
  Object.assign(tile, props);
  document.body.append(tile);
  for (let i = 0; i < 6; i += 1) await settle(tile);
  return { ...fake, tile, did };
}
