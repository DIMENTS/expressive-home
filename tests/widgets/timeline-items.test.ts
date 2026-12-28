import { expect, test } from 'vitest';
import { noticeDay, noticeWhen, plainText, TIMELINE_MAX, timelineItems, timelineLabel, timelineSettings, type Notice } from '../../src/widgets/timeline';
import { createTranslate, t } from '../../src/i18n';

const MINUTE = 60_000;
const NOW = new Date(2026, 11, 6, 14, 0).getTime();
const notice = (id: string, owner: string, at: number, text: string, ownerName = 'Flows'): Notice => ({ id, owner, ownerName, at, text });

test('newest first, at most fifty, as plain text; what is left without text is left out', () => {
  const list = [
    notice('a', 'homey:manager:flow', NOW - 18 * MINUTE, 'Voordeur is 10 minuten open.'),
    notice('b', 'homey:manager:flow', NOW - 3 * MINUTE, 'De **wasmachine** is klaar.'),
    notice('c', 'homey:app:com.example', NOW - 3 * 60 * MINUTE, '  Batterij  van\nRaamsensor   bijna leeg ', 'Homey'),
    notice('d', 'homey:manager:flow', NOW - MINUTE, '**  **'),
  ];
  expect(timelineItems(list, {}).map((item) => [item.id, item.text])).toEqual([
    ['b', 'De wasmachine is klaar.'],
    ['a', 'Voordeur is 10 minuten open.'],
    ['c', 'Batterij van Raamsensor bijna leeg'],
  ]);
  const many = Array.from({ length: 60 }, (_, i) => notice(`n${i}`, 'homey:manager:flow', NOW - i * MINUTE, `Melding ${i}`));
  const kept = timelineItems(many, {});
  expect([TIMELINE_MAX, kept.length, kept[0]!.id, kept.at(-1)!.id]).toEqual([50, 50, 'n0', 'n49']);
});

test('the same moment keeps the order of the hub', () => {
  const list = [notice('x', 'o', NOW, 'Eerste'), notice('y', 'o', NOW, 'Tweede')];
  expect(timelineItems(list, {}).map((item) => item.id)).toEqual(['x', 'y']);
});

test('from whom: only those chosen; none chosen is everyone; one that is gone shows nothing', () => {
  const list = [
    notice('a', 'homey:manager:flow', NOW - MINUTE, 'Flow'),
    notice('b', 'homey:app:com.example', NOW - 2 * MINUTE, 'App', 'Weer'),
    notice('c', 'homey:manager:energy', NOW - 3 * MINUTE, 'Energie', 'Energie'),
  ];
  expect(timelineItems(list, { from: '' }).map((item) => item.id)).toEqual(['a', 'b', 'c']);
  expect(timelineItems(list, { from: 'homey:manager:energy,homey:manager:flow' }).map((item) => item.id)).toEqual(['a', 'c']);
  expect(timelineItems(list, { from: 'homey:app:gone' })).toEqual([]);
});

test('marks of the hub are left out, and the text is never read as markup', () => {
  expect(['**Voordeur** open', 'Tags <b>blijven</b> tekst', 'Twee\n\nregels', 'Één * ster blijft', '\u0000Stuur\u0007tekens​ weg'].map(plainText))
    .toEqual(['Voordeur open', 'Tags <b>blijven</b> tekst', 'Twee regels', 'Één * ster blijft', 'Stuurtekens weg']);
});

test('when: just now, minutes, the time today, yesterday, a weekday, a date', () => {
  const when = (at: number, language: 'nl' | 'en' = 'nl') => noticeWhen(at, NOW, language === 'nl' ? t : createTranslate('en'));
  expect([NOW - 20_000, NOW - 3 * MINUTE, NOW - 59 * MINUTE, new Date(2026, 11, 6, 11, 2).getTime(), new Date(2026, 11, 5, 21, 30).getTime(),
    new Date(2026, 11, 4, 18, 40).getTime(), new Date(2026, 10, 20, 9, 5).getTime(), NOW + 5 * MINUTE].map((at) => when(at)))
    .toEqual(['Zojuist', '3 min', '59 min', '11:02', 'gisteren 21:30', 'vrijdag 18:40', '20 november 09:05', 'Zojuist']);
  expect([NOW - 3 * MINUTE, new Date(2026, 11, 5, 21, 30).getTime(), new Date(2026, 11, 4, 18, 40).getTime(), new Date(2026, 10, 20, 9, 5).getTime()].map((at) => when(at, 'en')))
    .toEqual(['3 min', 'yesterday 21:30', 'Friday 18:40', '20 November 09:05']);
});

test('today or earlier, by the day of the device', () => {
  expect([NOW - 3 * MINUTE, new Date(2026, 11, 6, 0, 1).getTime(), new Date(2026, 11, 5, 23, 59).getTime()].map((at) => noticeDay(at, NOW))).toEqual(['today', 'today', 'earlier']);
});

test('the sentence for a screen reader: the name of the widget, then each with from whom and when', () => {
  const items = [notice('b', 'f', NOW - 3 * MINUTE, 'De wasmachine is klaar.'), notice('c', 'a', NOW - 3 * 60 * MINUTE, 'Morgen vorst', '')];
  expect(timelineLabel(items, NOW, t, 'Tijdlijn')).toBe('Tijdlijn: De wasmachine is klaar. (Flows, 3 min); Morgen vorst (11:00)');
  expect(timelineLabel([], NOW, t, 'Tijdlijn')).toBe('Tijdlijn: Nog geen meldingen');
});

test('the settings: from whom, from the senders the hub knows, by name; and more lines, off', () => {
  const defs = timelineSettings([{ id: 'homey:manager:flow', name: 'Flows' }, { id: 'homey:app:com.example', name: 'Afvalkalender' }], t);
  expect(defs.map((def) => [def.id, def.type, def.title, def.default])).toEqual([
    ['from', 'pick', 'Van wie', undefined],
    ['more', 'checkbox', 'Meer regels (breed)', false],
  ]);
  expect(defs[0]!.values!.map((value) => [value.id, value.title])).toEqual([['homey:app:com.example', 'Afvalkalender'], ['homey:manager:flow', 'Flows']]);
  expect(defs[0]!.none).toBe('Nog geen meldingen');
  expect(defs[0]!.help).toBe('Niemand gekozen: alles.');
});
