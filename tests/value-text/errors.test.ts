import { describe, expect, test } from 'vitest';
import type { DeviceTileSpec } from '../../src/dashboard/types';
import type { Device } from '../../src/homey/types';
import { createTranslate, type Translate } from '../../src/i18n';
import { createTemplateScope } from '../../src/templates/scope';
import { tileView } from '../../src/ui/model/tile-view';
import { checkComparisons, checkLength, checkNames, nearest, placed, sayError } from '../../src/value-text/errors';
import { parseValueText } from '../../src/value-text/parse';
import type { ScopeName, ScopeValue, ValueScope } from '../../src/value-text/scope';
import { cap, device, snapshot } from '../helpers/build';

const nl = createTranslate('nl');
const en = createTranslate('en');

const wrong = (text: string, t: Translate) => {
  const parsed = parseValueText(text);
  if (parsed.ok) throw new Error(`${text} can be read`);
  return sayError(text, parsed.error, t);
};

describe('what cannot be read, in words', () => {
  test('says where it is', () => {
    const text = 'Woonkamer is {if on > 1}warm';
    expect(wrong(text, nl)).toEqual({ at: { from: 13, to: 24 }, line: 1, column: 14, text: '{if} wordt niet afgesloten met {end}.', blocks: true });
    expect([placed(wrong(text, nl), nl), placed(wrong(text, en), en)]).toEqual(['Regel 1, teken 14: {if} wordt niet afgesloten met {end}.', 'Line 1, character 14: {if} is not closed with {end}.']);
  });

  test('counts lines and characters as they are seen', () => {
    const of = (text: string) => { const { line, column } = wrong(text, nl); return [line, column]; };
    expect([of('}'), of('a\n}'), of('a\r\nbc}'), of('a\rb}'), of('🔋🔋}'), of('\n\n {x')]).toEqual([[1, 1], [2, 1], [2, 3], [2, 2], [1, 3], [3, 2]]);
  });

  test.each<[string, string, string]>([
    ['{accu', 'Hier begint een waarde, maar de accolade aan het eind ontbreekt.', 'A value starts here, but the closing brace is missing.'],
    ['}', 'Deze accolade sluit niets. Wil je een accolade laten zien, typ hem dan dubbel.', 'This brace closes nothing. To show a brace, type it twice.'],
    ['{}', 'Tussen de accolades staat geen naam.', 'There is no name between the braces.'],
    ['{if a}x', '{if} wordt niet afgesloten met {end}.', '{if} is not closed with {end}.'],
    ['{end}', '{end} hoort bij een {if} die er niet staat.', '{end} belongs to an {if} that is not there.'],
    ['{else}', '{else} hoort bij een {if} die er niet staat.', '{else} belongs to an {if} that is not there.'],
    ['{if a}x{else}y{else}z{end}', 'Na {else} kan alleen {end} nog komen.', 'After {else} only {end} can follow.'],
    ['{if}x{end}', 'Na if en elif hoort een voorwaarde, bijvoorbeeld: net > 0.', 'After if and elif comes a condition, for example: net > 0.'],
    ['{if a >}x{end}', 'Bij ">" is de voorwaarde niet te lezen. Bijvoorbeeld: net > 0.', 'The condition cannot be read at ">". For example: net > 0.'],
    ['{if a > "b"}x{end}', 'Groter en kleiner kan alleen met een getal.', 'Greater and less only work with a number.'],
    ['{accu:xyzzy}', ':xyzzy bestaat niet.', ':xyzzy does not exist.'],
    ['{accu:nummer}', ':nummer bestaat niet. Bedoelde je :number?', ':nummer does not exist. Did you mean :number?'],
    ['{accu:number:unit}', ':number en :unit kunnen niet samen.', ':number and :unit do not go together.'],
    ['{accu:1:1}', ':1 en :1 kunnen niet samen.', ':1 and :1 do not go together.'],
    ['{a}'.repeat(41), 'Hooguit 40 waarden in één tekst.', 'At most 40 values in one text.'],
    ['{if a}x{end}'.repeat(21), 'Hooguit 20 keuzes in één tekst.', 'At most 20 choices in one text.'],
    ['{if a}'.repeat(5), 'Keuzes kunnen hooguit 4 diep in elkaar staan.', 'Choices can be at most 4 deep inside each other.'],
  ])('%s', (text, dutch, english) => {
    expect([wrong(text, nl), wrong(text, en)].map((said) => [said.text, said.blocks])).toEqual([[dutch, true], [english, true]]);
  });

  test('a format in the words of its explanation is known', () => {
    expect(wrong('{accu:getal}', nl).text).toBe(':getal bestaat niet. Bedoelde je :number?');
    expect(wrong('{accu:Eenheid}', nl).text).toBe(':Eenheid bestaat niet. Bedoelde je :unit?');
    expect(wrong('{accu:capitals}', en).text).toBe(':capitals does not exist. Did you mean :upper?');
    // a word that explains more than one says nothing, and neither does a number of decimals that cannot be
    expect([wrong('{accu:alleen}', nl).text, wrong('{accu:4}', nl).text]).toEqual([':alleen bestaat niet.', ':4 bestaat niet.']);
  });

  test('what is quoted stays short', () => {
    const { text } = wrong(`{if a = "${'heel lang '.repeat(20)}}x{end}`, nl);
    expect(text).toMatch(/^Bij ""heel lang .{20,40}…" is de voorwaarde niet te lezen\./);
  });
});

describe('the nearest word', () => {
  test.each<[string, string[], string | null]>([
    ['nummer', ['number', 'unit'], 'number'], ['gretting', ['greeting', 'net'], 'greeting'], ['Greeting', ['greeting'], 'greeting'], ['nte', ['net', 'on'], 'net'],
    ['measure_temp', ['measure_humidity', 'measure_temperature'], 'measure_temperature'], ['measure_humidty', ['measure_humidity', 'measure_temperature'], 'measure_humidity'],
    ['buiten', ['net', 'time', 'date'], null], ['zz', ['on'], null], ['aan', ['day', 'net'], null], ['x', ['x1'], null], ['', ['net'], null], ['net', [], null],
    // the closest wins, also when only its end is missing, and of two that are as close the first
    ['tme', ['date', 'time'], 'time'], ['dat', ['day', 'date'], 'date'], ['tame', ['tome', 'time'], 'tome'],
  ])('%s among %j is %s', (word, options, best) => {
    expect(nearest(word, options)).toBe(best);
  });
});

describe('names that are not there', () => {
  const words = (text: string): ScopeValue => ({ kind: 'words', text });
  const about = (name: string, text: string, group: ScopeName['group'] = 'house', more: Partial<ScopeName> = {}): [ScopeName, ScopeValue] => [{ name, about: text, group, ...more }, words('x')];
  const scopeOf = (known: [ScopeName, ScopeValue][], t: Translate, extra: Record<string, ScopeValue> = {}): ValueScope => ({
    t, now: new Date(0), names: () => known.map(([name]) => name),
    read: (name) => known.find(([one]) => one.name === name)?.[1] ?? (Object.hasOwn(extra, name) ? extra[name]! : { kind: 'missing' }),
  });
  const place = (t: Translate): [ScopeName, ScopeValue][] => [
    about('time', t('valueText.about.time'), 'time'), about('date', t('valueText.about.date'), 'time'), about('greeting', t('valueText.about.greeting')), about('net', t('valueText.about.net')),
    about('hour', t('valueText.about.hour'), 'time', { onlyIf: true }),
  ];
  const outside: [ScopeName, ScopeValue][] = [
    about('buiten', 'Buitensensor', 'slot'), [{ name: 'buiten.name', about: 'de naam', group: 'slot' }, words('Buitensensor')],
    about('buiten.measure_temperature', 'Temperatuur', 'slot'), about('buiten.measure_humidity', 'Vochtigheid', 'slot'),
  ];
  const said = (text: string, known: (t: Translate) => [ScopeName, ScopeValue][] = place, extra?: Record<string, ScopeValue>) => [nl, en].map((t) => {
    const parsed = parseValueText(text);
    if (!parsed.ok) throw new Error(`${text} cannot be read`);
    return checkNames(parsed, scopeOf(known(t), t, extra), text, t).map((problem) => problem.text);
  });
  const withOutside = (t: Translate) => [...place(t), ...outside];

  test('a text with only known names has no remarks', () => {
    expect(said('{greeting}. Buiten {buiten:number}°, {if hour < 12 and buiten.measure_humidity > 60}nat{end}', withOutside)).toEqual([[], []]);
  });

  test('a device that lacks a value', () => {
    expect(said('{buiten.measure_temp}', withOutside)).toEqual([['measure_temp heeft Buitensensor niet. Bedoelde je measure_temperature?'], ['Buitensensor does not have measure_temp. Did you mean measure_temperature?']]);
    expect(said('{buiten.onoff}', withOutside)).toEqual([['onoff heeft Buitensensor niet.'], ['Buitensensor does not have onoff.']]);
    // the word of the explanation is as good as the name
    expect(said('{buiten.vochtigheid}', withOutside)[0]).toEqual(['vochtigheid heeft Buitensensor niet. Bedoelde je measure_humidity?']);
  });

  test('a text about one device says the same without a name in front', () => {
    const own = (t: Translate): [ScopeName, ScopeValue][] => [...place(t), [{ name: 'name', about: t('valueText.about.name'), group: 'slot' }, words('Eettafel')], about('measure_power', 'Vermogen', 'slot')];
    expect(said('{measure_pwer}', own)).toEqual([['measure_pwer heeft Eettafel niet. Bedoelde je measure_power?'], ['Eettafel does not have measure_pwer. Did you mean measure_power?']]);
    expect(said('{dim}', own)).toEqual([['dim heeft Eettafel niet.'], ['Eettafel does not have dim.']]);
  });

  test('a value of a device where no device is known', () => {
    expect(said('{measure_temperature}')).toEqual([
      ['measure_temperature hoort bij een apparaat. Kies eerst een apparaat en schrijf dan {apparaat.measure_temperature}.'],
      ['measure_temperature belongs to a device. Choose a device first, then write {device.measure_temperature}.'],
    ]);
    // with a device in the text that has it, that one is the example
    expect(said('{measure_temperature}', withOutside)[0]).toEqual(['measure_temperature hoort bij een apparaat. Kies eerst een apparaat en schrijf dan {buiten.measure_temperature}.']);
    expect(said('{measure_power.l1}')[0]).toEqual(['measure_power.l1 hoort bij een apparaat. Kies eerst een apparaat en schrijf dan {apparaat.measure_power.l1}.']);
    expect(said('{if room = "Keuken"}x{end}')[0]).toEqual(['room hoort bij een apparaat. Kies eerst een apparaat en schrijf dan {apparaat.room}.']);
  });

  test('a name that is spelled wrong, or in another language', () => {
    expect(said('{gretting}')).toEqual([['gretting is hier geen waarde. Bedoelde je greeting?'], ['gretting is not a value here. Did you mean greeting?']]);
    expect(said('{begroeting}, {tijd}')[0]).toEqual(['begroeting is hier geen waarde. Bedoelde je greeting?', 'tijd is hier geen waarde. Bedoelde je time?']);
    expect(said('{Buiten}', withOutside)[0]).toEqual(['Buiten is hier geen waarde. Bedoelde je buiten?']);
    expect(said('{buitn.measure_humidity}', withOutside)[0]).toEqual(['buitn.measure_humidity is hier geen waarde. Bedoelde je buiten.measure_humidity?']);
  });

  test('a name that is spelled wrong is that, also where it could still get a device', () => {
    const free = (...names: string[]) => Object.fromEntries(names.flatMap((name): [string, ScopeValue][] => [[name, { kind: 'unknown', is: false }], [`${name}.measure_humidity`, { kind: 'unknown' }]]));
    expect(said('{gretting}, {tijd}', place, free('gretting', 'tijd'))[0]).toEqual(['gretting is hier geen waarde. Bedoelde je greeting?', 'tijd is hier geen waarde. Bedoelde je time?']);
    expect(said('{buitn.measure_humidity}', withOutside, free('buitn'))[0]).toEqual(['buitn.measure_humidity is hier geen waarde. Bedoelde je buiten.measure_humidity?']);
    expect(said('{zon.measure_humidity}', withOutside, free('zon'))[0]).toEqual(['Bij zon is nog geen apparaat gekozen.']);
  });

  test('a name that is like nothing gets no proposal', () => {
    expect(said('{Mijn huis is mooi}')).toEqual([['Mijn huis is mooi is hier geen waarde.'], ['Mijn huis is mooi is not a value here.']]);
    // the big number is only there in the text of the big number, and no other name was meant
    expect(said('{line} {value} {constructor} {__proto__}')[0]).toEqual(['line is hier geen waarde.', 'value is hier geen waarde.', 'constructor is hier geen waarde.', '__proto__ is hier geen waarde.']);
  });

  test('a name for a device that is still to be chosen', () => {
    expect(said('{zolder}')).toEqual([['Bij zolder is nog geen apparaat gekozen.'], ['No device has been chosen for zolder yet.']]);
    expect(said('{zolder.measure_humidity}')[0]).toEqual(['Bij zolder is nog geen apparaat gekozen.']);
    expect(said('{zolder.measure_humidity}', withOutside)[0]).toEqual(['Bij zolder is nog geen apparaat gekozen.']);
    // a word from a long explanation can well be the name of a device
    expect(said('{zon}')[0]).toEqual(['Bij zon is nog geen apparaat gekozen.']);
    // also where such a name can already be read, as not known
    expect(said('{zolder}', place, { zolder: { kind: 'unknown', is: false } })[0]).toEqual(['Bij zolder is nog geen apparaat gekozen.']);
  });

  test('a device that cannot be reached now is no mistake', () => {
    const away = (t: Translate): [ScopeName, ScopeValue][] => [...place(t), [{ name: 'buiten', about: 'Buitensensor', group: 'slot' }, { kind: 'unknown', is: false }]];
    expect(said('{buiten}', away)).toEqual([[], []]);
  });

  test('what only works somewhere else', () => {
    expect(said('{on} van {count}')).toEqual([['on kan alleen in de titel van een sectie.', 'count kan alleen in de titel van een sectie.'], ['on only works in the title of a section.', 'count only works in the title of a section.']]);
    expect(said('{hour}')).toEqual([['hour kan alleen in een voorwaarde.'], ['hour only works in a condition.']]);
  });

  test('names never block, and say where they are', () => {
    const text = 'Nu\n{gretting}, {if zolder > 5}x{end}';
    const parsed = parseValueText(text);
    if (!parsed.ok) throw new Error('cannot be read');
    expect(checkNames(parsed, scopeOf(place(nl), nl), text, nl).map(({ line, column, at, blocks }) => ({ line, column, at, blocks }))).toEqual([
      { line: 2, column: 2, at: { from: 4, to: 12 }, blocks: false },
      { line: 2, column: 17, at: { from: 19, to: 25 }, blocks: false },
    ]);
  });
});

describe('names in a text on a floor plan, which is about one device', () => {
  const meter = device({ id: 'meter', name: 'Meterkast', caps: [
    cap('measure_temperature', { title: 'Temperatuur', units: '°C', value: 21 }), cap('measure_power', { title: 'Vermogen', units: 'W', value: 640 }), cap('measure_power.l1', { title: 'Vermogen fase 1', units: 'W', value: 210 }),
  ] });
  const spec: DeviceTileSpec = { kind: 'multi', id: 't', size: 'single', deviceId: 'meter', capabilityIds: ['measure_temperature', 'measure_power'] };
  const said = (text: string, given: Device | null = meter) => [nl, en].map((t) => {
    const own = given ?? undefined;
    const parsed = parseValueText(text);
    if (!parsed.ok) throw new Error(`${text} cannot be read`);
    const scope = createTemplateScope({ spec, ...(own ? { device: own } : {}), view: tileView(spec, own, t), place: 'plan', slots: {}, now: new Date(0), t, snapshot: snapshot([meter]), net: null, getDevice: () => own });
    return checkNames(parsed, scope, text, t).map((problem) => problem.text);
  });

  test('nothing is said of what it knows, nor of a device that is away or gone', () => {
    const text = '{value} {state} {name} {room} {measure_power.l1:number} {time} {if active or alarm or warn or unavailable or hour > 5}x{end}';
    expect(said(text)).toEqual([[], []]);
    expect(said(text, { ...meter, available: false })).toEqual([[], []]);
    expect(said('{value} {measure_power.l1}', null)).toEqual([[], []]);
  });

  test('a value that this device does not have', () => {
    expect(said('{measure_temp}')).toEqual([['measure_temp heeft Meterkast niet. Bedoelde je measure_temperature?'], ['Meterkast does not have measure_temp. Did you mean measure_temperature?']]);
    expect(said('{measure_power.l9}')[0]).toEqual(['measure_power.l9 heeft Meterkast niet. Bedoelde je measure_power.l1?']);
    expect(said('{dim}')[0]).toEqual(['dim heeft Meterkast niet.']);
    expect(said('{temperatuur}')[0]).toEqual(['temperatuur is hier geen waarde. Bedoelde je measure_temperature?']);
  });

  test('what only counts in a condition', () => {
    for (const name of ['active', 'alarm', 'warn', 'unavailable', 'hour']) expect(said(`{${name}}`)).toEqual([[`${name} kan alleen in een voorwaarde.`], [`${name} only works in a condition.`]]);
  });

  test('what is known in other places, and nobody is sent to choose a device', () => {
    expect(said('{net}')).toEqual([['net is hier geen waarde.'], ['net is not a value here.']]);
    expect(said('{on}')[0]).toEqual(['on kan alleen in de titel van een sectie.']);
    for (const name of ['greeting', 'count', 'line', 'zolder', 'zolder.measure_humidity', 'zolder.name', 'meter', 'meter.dim', 'x', 'locked', 'room.x', 'level', 'button', 'Mijn huis']) for (const [nr, one] of said(`{${name}}{if ${name.includes(' ') ? 'zolder' : name} = 3}x{end}`).entries()) {
      expect([name, nr, one.filter((text) => /apparaat|device/i.test(text))]).toEqual([name, nr, []]);
    }
  });
});

const NOTHING: ScopeValue = { kind: 'missing' };
/** What is said of the comparisons in a text, with what its names stand for. */
const comparisonsIn = (text: string, t: Translate, known: Record<string, ScopeValue> = {}) => {
  const parsed = parseValueText(text);
  if (!parsed.ok) throw new Error(`${text} cannot be read`);
  return checkComparisons(parsed, { t, now: new Date(0), names: () => [], read: (name) => known[name] ?? NOTHING }, text, t);
};

describe('a word of the app that is compared with', () => {
  const known: Record<string, ScopeValue> = {
    deur: { kind: 'words', text: 'Van slot', by: ['deur.locked'] }, day: { kind: 'words', text: 'dinsdag', by: ['weekday'] }, date: { kind: 'words', text: 'dinsdag 24 november' }, radio: { kind: 'words', text: 'Naar 20°', by: [] },
    lamp: { kind: 'number', value: 0, shown: { text: '0', unit: '%' }, said: 'Uit', by: ['lamp.onoff'] }, net: { kind: 'number', value: 5, shown: { text: '5', unit: 'W' } },
    'deur.name': { kind: 'words', text: 'Voordeur', anyLanguage: true }, 'deur.locked': { kind: 'cap', cap: cap('locked', { type: 'boolean', value: false }) }, 'cv.mode': { kind: 'cap', cap: cap('mode', { type: 'enum', value: 'heat', options: [{ id: 'heat', title: 'Verwarmen' }] }) },
    weg: { kind: 'unknown', is: false },
  };
  const said = (condition: string) => [nl, en].map((t) => comparisonsIn(`{if ${condition}}a{end}`, t, known).map(({ text }) => text));

  test('only holds on a screen in this language, and what is behind it holds on each', () => {
    expect(said('deur = "Van slot"')).toEqual([['"Van slot" klopt alleen op een scherm in deze taal. Vergelijk liever deur.locked.'], ['"Van slot" only holds on a screen in this language. Compare deur.locked instead.']]);
    expect(said('day != "dinsdag"')[0]).toEqual(['"dinsdag" klopt alleen op een scherm in deze taal. Vergelijk liever weekday.']);
    // also of a light that has a number, for off it says a word
    expect(said('lamp = "Uit"')[0]).toEqual(['"Uit" klopt alleen op een scherm in deze taal. Vergelijk liever lamp.onoff.']);
    // nothing else says it
    for (const condition of ['date = "24 november"', 'radio = "24 november"']) expect(said(condition)).toEqual([['"24 november" klopt alleen op een scherm in deze taal.'], ['"24 november" only holds on a screen in this language.']]);
  });

  test('is no word of the house or of the hub, nor a number or a name that is not known', () => {
    for (const condition of ['deur.name = "Voordeur"', 'deur.locked = false', 'cv.mode = "heat"', 'lamp = 0', 'net = "x"', 'weg = "x"', 'niets = "x"', 'deur', 'deur != true']) expect([condition, said(condition)]).toEqual([condition, [[], []]]);
  });

  test('never blocks and says where it is, among the numbers, in the order of the text; a long word stays short', () => {
    const text = `{if deur = "Van slot" or net > 6.000}a{elif day = "${'heel lang '.repeat(9)}"}b{end}`;
    expect(comparisonsIn(text, nl, known).map(({ column, at, blocks }) => [column, text.slice(at.from, at.to).slice(0, 10), blocks])).toEqual([[12, '"Van slot"', false], [32, '6.000', false], [51, '"heel lang', false]]);
    expect(comparisonsIn(text, nl, known)[2]!.text).toMatch(/^"heel lang .{20,40}…" klopt alleen/);
  });

  test('of a place that fails nothing is said', () => {
    const text = '{if deur = "x"}a{end}';
    const parsed = parseValueText(text);
    if (!parsed.ok) throw new Error('cannot be read');
    expect(checkComparisons(parsed, { t: nl, now: new Date(0), names: () => [], read: () => { throw new Error('no'); } }, text, nl)).toEqual([]);
  });
});

describe('a number with a sign for thousands', () => {
  const said = (number: string) => [nl, en].map((t) => comparisonsIn(`{if net > ${number}}a{end}`, t).map(({ text }) => text));

  test('is read with a decimal sign, so it says what it counts as', () => {
    // as the dashboard writes thousands in this language, and in the other one
    expect(said('6.000')).toEqual([['6.000 telt hier als 6. Bedoelde je 6000?'], ['6.000 counts as 6 here. Did you mean 6000?']]);
    expect(said('6,000')).toEqual([['6,000 telt hier als 6. Bedoelde je 6000?'], ['6,000 counts as 6 here. Did you mean 6000?']]);
    expect([said('1.500')[0], said('1,500')[1], said('-12.345')[0], said('−12,345')[1], said('250.000')[0]]).toEqual([
      ['1.500 telt hier als 1,5. Bedoelde je 1500?'], ['1,500 counts as 1.5 here. Did you mean 1500?'], ['-12.345 telt hier als -12,345. Bedoelde je -12345?'], ['−12,345 counts as -12.345 here. Did you mean −12345?'],
      ['250.000 telt hier als 250. Bedoelde je 250000?'],
    ]);
  });

  test('is not any other number, nor one with three decimals as the language writes it', () => {
    for (const number of ['6000', '22,5', '22.5', '0.125', '0,125', '6.00', '1.2345', '1234.500', '0', '-3']) expect([number, said(number)]).toEqual([number, [[], []]]);
    expect([said('6,125')[0], said('6.125')[1], said('-6,125')[0], said('−6.125')[1]]).toEqual([[], [], [], []]);
    expect([said('6.125')[0], said('6,125')[1]]).toEqual([['6.125 telt hier als 6,125. Bedoelde je 6125?'], ['6,125 counts as 6.125 here. Did you mean 6125?']]);
  });

  test('is found wherever a condition has one, never blocks, and says where it is', () => {
    const text = 'Nu\n{if net > 5}{if not (hour < 8 or net >= 6.000)}a{end}{elif net=1.500}b{else}{time}{end}';
    expect(comparisonsIn(text, nl).map(({ line, column, at, blocks }) => [line, column, text.slice(at.from, at.to), blocks])).toEqual([[2, 41, '6.000', false], [2, 64, '1.500', false]]);
    expect(comparisonsIn('6.000 is veel, {net} ook', nl)).toEqual([]);
  });
});

describe('a text that is too long', () => {
  const said = (text: string, plainMax: number, t = nl) => checkLength(text, 'title', plainMax, t);

  test('with values it has the room of its place', () => {
    expect(said(`{on}${'a'.repeat(116)}`, 60)).toBeNull();
    expect(said(`{on}${'a'.repeat(117)}`, 60)).toEqual({ at: { from: 120, to: 121 }, line: 1, column: 121, text: 'Hooguit 120 tekens; dit zijn er 121.', blocks: true });
    expect(said(`{on}${'a'.repeat(117)}`, 60, en)?.text).toBe('At most 120 characters; this is 121.');
  });

  test('without values it has the room of a plain name, where there is one', () => {
    expect([said('a'.repeat(60), 60), said(` ${'a'.repeat(60)} `, 60), said(`{{${'a'.repeat(58)}}}`, 60), said('a'.repeat(61), 0)]).toEqual([null, null, null, null]);
    expect(said('a'.repeat(61), 60)).toMatchObject({ at: { from: 60, to: 61 }, text: 'Zonder waarden hooguit 60 tekens; dit zijn er 61.', blocks: true });
    expect(said('a'.repeat(61), 60, en)?.text).toBe('Without values at most 60 characters; this is 61.');
    expect(said('a'.repeat(121), 0)?.text).toBe('Hooguit 120 tekens; dit zijn er 121.');
  });

  test('counts characters as they are seen, also in a text that cannot be read', () => {
    expect(said('🔋'.repeat(60), 60)).toBeNull();
    expect(said('🔋'.repeat(61), 60)?.at).toEqual({ from: 120, to: 122 });
    expect(said(`{on${'a'.repeat(120)}`, 60)?.text).toBe('Hooguit 120 tekens; dit zijn er 123.');
    expect(checkLength('a'.repeat(161), 'greeting', 0, nl)?.text).toBe('Hooguit 160 tekens; dit zijn er 161.');
    expect(checkLength('a'.repeat(500), 'note', 0, nl)).toBeNull();
  });

  test('a note is stored as it is typed, so its blank lines count; and with or without values it has the same room', () => {
    const note = (text: string) => checkLength(text, 'note', 500, nl)?.text ?? null;
    expect([note(`\n${'a'.repeat(499)}`), note(`{{${'a'.repeat(499)}`)]).toEqual([null, null]);
    expect(note(`\n${'a'.repeat(500)}`)).toBe('Hooguit 500 tekens; dit zijn er 501.');
    expect(note(`{{${'a'.repeat(500)}`)).toBe('Hooguit 500 tekens; dit zijn er 501.');
    expect(note(`{time}${'a'.repeat(495)}`)).toBe('Hooguit 500 tekens; dit zijn er 501.');
  });
});
