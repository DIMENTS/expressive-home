import { describe, expect, test } from 'vitest';
import type { MessageKey } from '../../src/i18n';
import { en } from '../../src/i18n/en';
import { nl } from '../../src/i18n/nl';
import { readTemplate, writeTemplate } from '../../src/templates/check';
import { houseNamesIn, stateWordsIn, type HouseNames } from '../../src/theme/pack-words';
import { busyFor } from '../helpers/busy-for';
import { someBytes } from '../helpers/style-packs';

const names = (more: Partial<HouseNames> = {}): HouseNames => ({ rooms: [], devices: [], zones: [], ...more });
/** A template as it stands in a package: read and written again. */
const rewritten = (text: string): string => writeTemplate(readTemplate(text));
/** What is found, with the piece of the text itself that it was found in. */
const found = (text: string, house: HouseNames): [name: string, what: string, piece: string][] => houseNamesIn(text, house).map(({ name, what, from, to }) => [name, what, text.slice(from, to)]);

describe('names of a house in a text', () => {
  test('whole words, whatever the capitals and the accents', () => {
    const house = names({ rooms: ['Woonkamer', 'Café'], devices: ['Müllers lamp'] });
    expect(found('de Woonkamer heeft een cafe, geen WOONKAMER.', house)).toEqual([['Woonkamer', 'room', 'Woonkamer'], ['Café', 'room', 'cafe'], ['Woonkamer', 'room', 'WOONKAMER']]);
    expect(found('mullers LAMP en Mu\u0308llers lamp', house)).toEqual([['Müllers lamp', 'device', 'mullers LAMP'], ['Müllers lamp', 'device', 'Mu\u0308llers lamp']]);
    expect(found('Woonkamerlamp, bijwoonkamer, woonkamer2', house)).toEqual([]);
    expect(found('', house)).toEqual([]);
    expect(found('Woonkamer', names())).toEqual([]);
  });

  test('a name of more words, also as the name of a file or over the end of a line', () => {
    const house = names({ devices: ['Lamp boven tafel', 'Lamp (links)'], zones: ['Eerste verdieping'], rooms: ['Woonkamer'] });
    expect(found('lamp  boven\ntafel; Lamp boven de tafel', house)).toEqual([['Lamp boven tafel', 'device', 'lamp  boven\ntafel']]);
    expect(found('asset:onze-woonkamer en asset:eerste-verdieping-2', house)).toEqual([['Woonkamer', 'room', 'woonkamer'], ['Eerste verdieping', 'zone', 'eerste-verdieping']]);
    expect(found('Lamp links, lamp (links), lamp. En dan links', house).map(([, , piece]) => piece)).toEqual(['Lamp links', 'lamp (links']);
    // words with something of the template between them are not one name
    expect(found('<text>Eerste</text>{lamp}verdieping, eerste{lamp}verdieping', house)).toEqual([]);
  });

  test('of a name in another one the longest is told, once', () => {
    const house = names({ rooms: ['Keuken'], devices: ['Keuken lamp', 'Keuken lamp links'] });
    expect(found('Keuken, keuken lamp, keuken lamp links, keuken links', house).map(([name]) => name)).toEqual(['Keuken', 'Keuken lamp', 'Keuken lamp links', 'Keuken']);
  });

  test('a name of fewer than three letters or digits is none', () => {
    expect(found('De tv en de TV: b 1, bad', names({ devices: ['TV', 'b 1', '…', ''], rooms: ['Bad'] }))).toEqual([['Bad', 'room', 'bad']]);
  });

  test('what is a room and something else as well is a room', () => {
    for (const house of [names({ rooms: ['Zolder'], devices: ['zolder'], zones: ['ZOLDER'] }), names({ devices: ['zolder'], rooms: ['Zolder'] })]) expect(found('op zolder', house)).toEqual([['Zolder', 'room', 'zolder']]);
    expect(found('op zolder', names({ devices: ['Zolder'], zones: ['Zolder'] }))).toEqual([['Zolder', 'device', 'zolder']]);
  });

  test('the place is right behind signs of more than one letter, and where one letter stands for two', () => {
    const house = names({ devices: ['IJskast'], rooms: ['Tuin 🌳'] });
    const text = '🏡🌡️ \u0132SKAST, de ijskast en 👩‍👩‍👧 Tuin 🌳';
    expect(found(text, house)).toEqual([['IJskast', 'device', '\u0132SKAST'], ['IJskast', 'device', 'ijskast'], ['Tuin 🌳', 'room', 'Tuin']]);
    expect(houseNamesIn(text, house)[0]!.from).toBe(text.indexOf('\u0132'));
  });

  test('a sign that a template writes by its name is no word', () => {
    const house = names({ rooms: ['Keuken & eetkamer', 'TV & audio'], devices: ['Müller\'s lamp', 'Amper'] });
    const text = rewritten('<template name="Zee" for="light"><face size="small"><!-- Keuken & eetkamer --><text>Keuken & eetkamer, Müller\'s lamp</text><value label="TV & audio, Müller&apos;s lamp"/></face></template>');
    expect(text).toContain('<text>Keuken &amp; eetkamer');
    expect(text).toContain('label="TV &amp; audio');
    expect(found(text, house).filter(([, what]) => what === 'room')).toEqual([['Keuken & eetkamer', 'room', 'Keuken & eetkamer'], ['Keuken & eetkamer', 'room', 'Keuken &amp; eetkamer'], ['TV & audio', 'room', 'TV &amp; audio']]);
    expect(found(text, house).filter(([, what]) => what === 'device')).toHaveLength(2);
    expect(found('Müller&apos;s lamp &quot;Amper&quot; &lt;Keuken&gt; &amp;', house).map(([, , piece]) => piece)).toEqual(['Müller&apos;s lamp', 'Amper']);
    // a word that only looks like the name of a sign is one
    expect(found('amp', names({ devices: ['Amp'] }))).toEqual([['Amp', 'device', 'amp']]);
  });

  test('names a dashboard too, but what has the name of a room is the room', () => {
    const house = names({ rooms: ['Zolder'], dashboards: ['Bij de haard', 'Zolder', 'TV'] });
    expect(found('Voor bij de haard en de zolder, met tv', house)).toEqual([['Bij de haard', 'dashboard', 'bij de haard'], ['Zolder', 'room', 'zolder']]);
  });

  test('a sign that nobody sees hides no name, and a small picture between two words is none', () => {
    const house = names({ rooms: ['Woonkamer'], devices: ['Lamp ❤️ tafel', 'Eet\u00adhoek'] });
    expect(found('Woon\u200bkamer, \u200ewoon\u00ad\u2060kamer\u200f, eethoek', house)).toEqual([['Woonkamer', 'room', 'Woon\u200bkamer'], ['Woonkamer', 'room', 'woon\u00ad\u2060kamer'], ['Eet\u00adhoek', 'device', 'eethoek']]);
    expect(found('lamp ❤️ tafel, Lamp \u2060\u2060\u2060\u2060\u200btafel', house).map(([, , piece]) => piece)).toEqual(['lamp ❤️ tafel', 'Lamp \u2060\u2060\u2060\u2060\u200btafel']);
  });

  test('50 kB of text is looked through for 400 names at once', () => {
    const words = 'tegel rand woonkamer kleur letter hoogte breedte schaduw lamp zolder café boven onder'.split(' ');
    const text = [...someBytes(9000)].map((byte) => words[byte % words.length]).join(' ').slice(0, 50_000);
    expect(text.length).toBe(50_000);
    const house = names({ rooms: Array.from({ length: 50 }, (_, i) => `Kamer ${i}`), devices: Array.from({ length: 350 }, (_, i) => `${words[i % words.length]} ${words[(i * 7) % words.length]} ${i}`), zones: ['Zolder'] });
    expect(houseNamesIn(text, house).length).toBeGreaterThan(100);
    expect(busyFor(() => houseNamesIn(text, house), 20, 10)).toBeLessThan(20);
  });
});

describe('words for a state or an alarm in a text', () => {
  const words = (text: string): string[] => stateWordsIn(text).map(({ word, what }) => `${what}: ${word}`);

  test('in both languages at once, as they are written', () => {
    expect(words('Open Dicht Op slot Van slot Uit Aan Ingeschakeld')).toEqual(['Open', 'Dicht', 'Op slot', 'Van slot', 'Uit', 'Aan', 'Ingeschakeld'].map((word) => `state: ${word}`));
    expect(words('Closed, Locked, Unlocked, Off, On, Armed')).toEqual(['Closed', 'Locked', 'Unlocked', 'Off', 'On', 'Armed'].map((word) => `state: ${word}`));
    expect(words('Rook Alarm Water Inbraak / Smoke Burglary')).toEqual(['Rook', 'Alarm', 'Water', 'Inbraak', 'Smoke', 'Burglary'].map((word) => `alarm: ${word}`));
  });

  test('has every word that the dashboard itself says of a lock, a door, a switch and an alarm', () => {
    for (const messages of [nl, en]) {
      for (const key of ['tile.on', 'tile.off', 'chart.open', 'chart.closed', 'cover.open', 'cover.closed', 'guard.locked', 'guard.unlocked', 'guard.armed', 'guard.disarmed'] as const) expect(words(messages[key]), key).toEqual([`state: ${messages[key]}`]);
      for (const key of ['real.smoke', 'real.fire', 'real.water', 'real.burglary', 'real.tamper', 'real.alarm'] as const) expect(words(messages[key]), key).toEqual([`alarm: ${messages[key]}`]);
    }
  });

  /** What the dashboard says of a sensor that is no alarm in words worth a warning: what moves, who is there and a battery. */
  const NO_ALARM: readonly string[] = ['real.unknown', 'real.noMotion', 'real.vibration', 'real.noVibration', 'real.someone', 'real.nobody', 'real.present', 'real.away', 'real.batteryFine'];
  test.each([['nl', nl], ['en', en]] as const)('of every sensor both words count, that there is an alarm and that there is none (%s)', (_, messages) => {
    const keys = (Object.keys(messages) as MessageKey[]).filter((key) => key.startsWith('real.'));
    expect(NO_ALARM.filter((key) => !(keys as string[]).includes(key))).toEqual([]);
    const missing = keys.filter((key) => stateWordsIn(messages[key]).length === 0);
    expect(missing.sort()).toEqual([...NO_ALARM].sort());
    // the door of a fridge is a door
    for (const key of keys) for (const { what } of stateWordsIn(messages[key])) expect([key, what]).toEqual([key, key === 'real.fridgeShut' ? 'state' : 'alarm']);
  });

  test('carbon monoxide and heat are alarms; the name of a value that is measured is none', () => {
    expect(words('Geen CO, koolmonoxide, carbon monoxide. Hitte! Heat')).toEqual(['CO', 'koolmonoxide', 'carbon monoxide', 'Hitte', 'Heat'].map((word) => `alarm: ${word}`));
    expect(words('CO₂, CO2 in ppm, cola, heater, oververhitting')).toEqual([]);
    expect(words('Te veel CO2, co₂ in orde')).toEqual(['alarm: Te veel CO2', 'alarm: co₂ in orde']);
  });

  test('a sign that nobody sees hides no word', () => {
    expect(words('Al\u200barm Di\u00adcht Op\u200b slot')).toEqual(['alarm: Al\u200barm', 'state: Di\u00adcht', 'state: Op\u200b slot']);
    expect(words('Dicht&amp;uit')).toEqual(['state: Dicht', 'state: uit']);
  });

  test('only whole words, each once however it is written', () => {
    expect(words('Openen, waterkoker, uitzicht, aanrecht, slot, op zijn slot, alarmen')).toEqual([]);
    expect(words('DICHT, dicht en “Dicht”; op  slot, op-slot')).toEqual(['state: DICHT', 'state: op  slot']);
    expect(words('Raam open? Water!')).toEqual(['state: open', 'alarm: Water']);
  });

  test('never in a value between braces, but in what a choice shows', () => {
    expect(words('{open} {alarm.water} {aan:number}')).toEqual([]);
    expect(words('{if state = "Dicht"}Op slot{elif off}Van{else}{aan}slot{end}')).toEqual(['state: Op slot']);
    // braces typed twice are shown, and one that nothing closes is no value
    expect(words('{{Dicht}} en { aan')).toEqual(['state: Dicht', 'state: aan']);
  });
});
