import type { HeroChoice, HubLayout } from '../../src/layout/types';
import type { ValueText } from '../../src/value-text/types';
import { board, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from './layout';

/** A note, with its text with values when it has one. */
export const noteTile = (id: string, text: string, values?: ValueText) =>
  tileLayout({ kind: 'widget', id, size: 'wide', widget: 'note', settings: { text }, ...(values ? { values } : {}) });

export const ownHero = (partial: Partial<HeroChoice> = {}): HeroChoice => ({ main: { deviceId: 'accu', capabilityId: 'measure_battery' }, line: null, stats: [], name: 'Accu', ...partial });

export const OWN_THEME = 't-0123456789abcdef';

/** Every text with values a layout can hold, each naming a device of its own: "greets" for the greeting and so on. */
export const withEveryText = (): HubLayout => hubLayout([
  { ...overview(null), greeting: { text: '{greeting}. Buiten {out:number}°', slots: { out: { deviceId: 'greets' } } } },
  board('d-1', [
    heroSection('hero:d-1', ownHero({
      nameText: { text: 'Accu {cell}', slots: { cell: { deviceId: 'names' } } },
      lineText: { text: 'Nog {left}', slots: { left: { deviceId: 'lines', capabilityId: 'measure_time' } } },
    })),
    ownSection('own:a', [
      noteTile('t-note', 'Binnen is het warm', { text: 'Binnen is het {in}\nnu', slots: { in: { deviceId: 'notes', capabilityId: 'measure_temperature' } } }),
      sensorTile('t-1', 'd1'),
    ], { name: 'Licht', title: { text: 'Licht: {on} van {count}, {out}', slots: { out: { deviceId: 'titles' } } }, counter: false }),
  ], { greeting: { text: 'Hallo {name1}', slots: { name1: { deviceId: 'hallo' } } } }),
], {
  themeSlots: { glas: { out: { deviceId: 'themes' } }, [OWN_THEME]: { out: { deviceId: 'themes-own', capabilityId: 'measure_humidity' } } },
  houseSlots: { sun: { deviceId: 'house', capabilityId: 'measure_power' } },
});

/** The devices that layout names, in the order it does. */
export const EVERY_DEVICE = ['greets', 'hallo', 'names', 'lines', 'titles', 'notes', 'themes', 'themes-own', 'house'];
