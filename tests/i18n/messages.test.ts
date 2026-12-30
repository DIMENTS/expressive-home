import { expect, test } from 'vitest';
import { createSwitchableTranslate, createTranslate, resolveLanguage, t } from '../../src/i18n';
import { nl } from '../../src/i18n/nl';
import { en } from '../../src/i18n/en';
import type { MessageKey } from '../../src/i18n';
import type { TileSpec } from '../../src/dashboard/types';
import type { FilesNo, SeenFile } from '../../src/files/types';
import type { InsideFound } from '../../src/ui/model/inside-check';
import type { SlotNameProblem } from '../../src/value-text/types';

test('placeholders are filled and every message is a non-empty string', () => {
  expect(t('count.on', { n: 3 })).toBe('3 aan');
  for (const [key, text] of Object.entries(nl)) expect([key, typeof text === 'string' && text.length > 0]).toEqual([key, true]);
});

test('an apostrophe is the sign of its own, never the straight one of a typewriter', () => {
  for (const texts of [nl, en]) expect(Object.entries(texts).filter(([, text]) => /\p{L}'|'\p{L}/u.test(text))).toEqual([]);
});

test('before a vowel it is an, not a, in English', () => {
  expect(Object.entries(en).filter(([, text]) => /\ba [‘“]?(?!uni|use|one\b|eu)[aeiou]/iu.test(text))).toEqual([]);
});

test('no size in a text can break in the middle of a line', () => {
  for (const texts of [nl, en]) expect(Object.entries(texts).filter(([, text]) => / × /.test(text))).toEqual([]);
});

test('a placeholder without a value stays visible instead of vanishing', () => {
  expect(t('tile.more')).toBe('Meer over {name}');
});

test('the keys other tasks rely on carry their texts', () => {
  expect(t('tile.join', { a: 'Aan', b: '80%' })).toBe('Aan · 80%');
  expect(t('chip.alarm', { device: 'Rookmelder', alarm: 'Rook' })).toBe('Rookmelder · Rook');
  expect(t('notify.controlFailed', { name: 'Plafond' })).toBe('Plafond reageerde niet.');
  expect(t('tank.of', { volume: '58', capacity: '90' })).toBe('58 van 90 liter');
});

test('a translate function knows its language and locale', () => {
  expect([t.language, t.locale]).toEqual(['nl', 'nl-NL']);
  const english = createTranslate('en');
  expect([english.language, english.locale]).toEqual(['en', 'en-GB']);
});

test('resolveLanguage', () => {
  expect(resolveLanguage(null, ['nl-NL', 'en'])).toBe('nl');
  expect(resolveLanguage(null, ['nl-BE'])).toBe('nl');
  expect(resolveLanguage(null, ['NL'])).toBe('nl');
  expect(resolveLanguage(null, ['de-DE', 'nl'])).toBe('en');
  expect(resolveLanguage(null, [])).toBe('en');
  expect(resolveLanguage('nl', ['en-GB'])).toBe('nl');
  expect(resolveLanguage('en', ['nl-NL'])).toBe('en');
});

test('a switchable translate follows setLanguage', () => {
  const translate = createSwitchableTranslate('nl');
  expect([translate.language, translate.locale]).toEqual(['nl', 'nl-NL']);
  const same = translate;
  translate.setLanguage('en');
  expect(same).toBe(translate);
  expect([translate.language, translate.locale]).toEqual(['en', 'en-GB']);
  translate.setLanguage('nl');
  expect(translate('count.on', { n: 3 })).toBe('3 aan');
});

test('every key has the same placeholders in both languages', () => {
  for (const key of Object.keys(nl) as MessageKey[]) {
    const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    expect(names(en[key]), key).toEqual(names(nl[key]));
    expect(en[key].trim(), key).not.toBe('');
  }
  expect(Object.keys(en).sort()).toEqual(Object.keys(nl).sort());
});

test('bold parts stay balanced in English', () => {
  for (const [key, text] of Object.entries(en)) expect([key, (text.match(/\*\*/g) ?? []).length % 2]).toEqual([key, 0]);
});

test('English is a language of its own', () => {
  const english = createTranslate('en');
  expect(english('count.on', { n: 2 })).toBe('2 on');
  expect(english('hero.timeLeft', { duration: '2 days and 4 hours' })).toBe('About 2 days and 4 hours left');
  expect(english('settings.disconnectHelp')).toBe('Removes the key from this browser. Your theme and layout are kept.');
});

test('flexible layout keys exist in both languages with matching placeholders', () => {
  const english = createTranslate('en');
  expect(t('board.menu.layout')).toBe('Indeling…');
  expect(english('board.menu.layout')).toBe('Layout…');
  expect(t('edit.section.movedFlow', { name: 'Woonkamer', index: 2, count: 4 })).toContain('Woonkamer');
  expect(english('edit.section.movedFlow', { name: 'Living room', index: 2, count: 4 })).toContain('Living room');
  expect(t('edit.tile.resizeLabel', { name: 'Lamp', cols: 2, rows: 1 })).toContain('2');
  expect(english('edit.tile.resizeLabel', { name: 'Lamp', cols: 2, rows: 1 })).toContain('2');
  expect(t('edit.tile.resized', { name: 'Lamp', cols: 2, rows: 2 })).toContain('Lamp');
  expect(english('edit.tile.resized', { name: 'Lamp', cols: 2, rows: 2 })).toContain('Lamp');
  expect(t('panel.emptyTitle')).toBeTruthy();
  expect(english('panel.emptyTitle')).toBeTruthy();
});

/** The text of a key in Dutch and in English. */
function both(key: string, params?: Record<string, string | number>): [string, string] {
  return [t(key as MessageKey, params), createTranslate('en')(key as MessageKey, params)];
}

test('own CSS inside a box says in words what cannot be done, and what moving to version 2 does', () => {
  expect(both('css.part.tile-inside')).toEqual(['De binnenkant van een tegel', 'The inside of a tile']);
  expect(both('css.reason.inside-only')).toEqual(['werkt alleen op een onderdeel binnen de doos', 'works only on a part inside the box']);
  expect(both('css.reason.colour-filter')).toEqual(['kan niet: daarmee kan een tegel op een alarm lijken', 'cannot be used: it could make a tile look like an alarm']);
  expect(both('css.reason.flash')).toEqual([
    'te snel: iets mag hooguit drie keer per seconde wisselen, en één ronde duurt minstens 334 ms',
    'too fast: nothing may change more than three times a second, and one round takes at least 334 ms',
  ]);
  expect(both('css.upgrade')).toEqual(['Overzetten naar versie 2', 'Move to version 2']);
  expect(both('calm.title')).toEqual(['Zuinig tekenen', 'Lighter drawing']);
});

test('every kind of tile and the hero have a name, and every reason one stays plain has a sentence that fits them all', () => {
  const kinds: Record<TileSpec['kind'] | 'hero', [string, string]> = {
    light: ['Lamp', 'Light'], switch: ['Schakelaar', 'Switch'], sensor: ['Sensor', 'Sensor'], multi: ['Meer waarden', 'Several values'],
    tank: ['Tank', 'Tank'], button: ['Knop', 'Button'], generic: ['Losse waarde', 'Single value'], flow: ['Flowknop', 'Flow button'],
    climate: ['Klimaat', 'Climate'], cover: ['Zonwering', 'Blind'], media: ['Muziek en tv', 'Music and TV'],
    guard: ['Slot, garagedeur of alarm', 'Lock, garage door or alarm'], fan: ['Ventilator', 'Fan'], vacuum: ['Robotstofzuiger', 'Robot vacuum'],
    appliance: ['Huishoudelijk apparaat', 'Appliance'], charger: ['Laadpaal', 'Charger'], car: ['Auto', 'Car'], mower: ['Robotmaaier', 'Robot mower'],
    fridge: ['Koelkast', 'Fridge'], cooking: ['Koken', 'Cooking'], humidity: ['Vochtigheid', 'Humidity'], camera: ['Camera', 'Camera'], widget: ['Widget', 'Widget'],
    hero: ['Blikvanger', 'Hero'],
  };
  for (const [kind, names] of Object.entries(kinds)) expect([kind, both(`css.kind.${kind}`)]).toEqual([kind, names]);
  const found: Record<Exclude<InsideFound, 'ok'>, true> = { small: true, outside: true, 'over-control': true, 'over-state': true, unreadable: true, low: true };
  for (const what of Object.keys(found)) {
    const [dutch, english] = both(`css.fell.${what}`, { kind: 'Tank' });
    expect([what, dutch.startsWith('Bij Tank '), english.startsWith('On Tank ')]).toEqual([what, true, true]);
    // The hero is no tile, so no sentence calls what it names one.
    expect([what, /tegel/.test(dutch), /tile/.test(english)]).toEqual([what, false, false]);
  }
  expect(both('css.fell.outside', { kind: t('css.kind.light') })[0]).toBe('Bij Lamp valt de bediening buiten de doos; die doos blijft gewoon');
  expect(both('css.fell.outside', { kind: 'Hero' })[1]).toBe('On Hero the controls fall outside the box; that box stays plain');
});

test('texts with values: what is wrong is said with the braces of {if} and {end} left as they are', () => {
  expect(both('valueText.error.noEnd')).toEqual(['{if} wordt niet afgesloten met {end}.', '{if} is not closed with {end}.']);
  expect(both('valueText.error.afterElse', { word: 'x' })).toEqual(['Na {else} kan alleen {end} nog komen.', 'After {else} only {end} can follow.']);
  const [dutch, english] = both('valueText.error.noEnd');
  expect(both('valueText.at', { line: 1, column: 14, text: dutch })[0]).toBe('Regel 1, teken 14: {if} wordt niet afgesloten met {end}.');
  expect(both('valueText.at', { line: 1, column: 14, text: english })[1]).toBe('Line 1, character 14: {if} is not closed with {end}.');
  expect(both('valueText.error.deviceLacksBest', { word: 'measure_temp', device: 'Buitensensor', best: 'measure_temperature' })).toEqual([
    'measure_temp heeft Buitensensor niet. Bedoelde je measure_temperature?', 'Buitensensor does not have measure_temp. Did you mean measure_temperature?']);
  expect(both('valueText.unknown')).toEqual([
    'Is een waarde onbekend, dan geldt hier {else}. (Bij ‘Tonen als’ blijft een tegel dan staan.)',
    'If a value is unknown, {else} applies here. (With ‘Show when’ a tile stays then.)']);
});

test('texts with values: every name to fill in is explained, and the window of the greeting has its words', () => {
  expect(both('valueText.about.time')).toEqual(['de tijd', 'the time']);
  expect(both('valueText.about.weekday')).toEqual(['de dag als getal, maandag is 1', 'the day as a number, Monday is 1']);
  expect(both('greetingDialog.away', { name: 'buiten', text: 'Buiten –°' })).toEqual(['buiten onbereikbaar: Buiten –°', 'buiten unreachable: Buiten –°']);
  expect(both('section.dialog.counterHelp')).toEqual(['Wat rechts naast de titel staat, zoals "2 aan".', 'What stands to the right of the title, such as "2 on".']);
  const problems: Record<SlotNameProblem, true> = { empty: true, shape: true, reserved: true, capability: true, taken: true };
  for (const problem of Object.keys(problems)) expect([problem, `valueSlots.error.${problem}` in nl]).toEqual([problem, true]);
});

test('texts with values: one decimal and one choice are not many', () => {
  expect(both('valueText.about.placesOne')).toEqual(['1 cijfer achter de komma', '1 decimal']);
  expect(both('valueText.about.places', { count: 2 })).toEqual(['2 cijfers achter de komma', '2 decimals']);
  expect(both('valueText.choicesCountOne')).toEqual(['1 keuze', '1 choice']);
  expect(both('valueText.choicesCount', { count: 5 })).toEqual(['5 keuzes', '5 choices']);
});

test('a pop-up says its name, what a tap opens and why something is not possible', () => {
  expect(both('popup.label', { name: 'Verlichting' })).toEqual(['Verlichting, venster', 'Verlichting, window']);
  expect(both('popup.gone')).toEqual(['Deze pop-up bestaat niet meer.', 'This pop-up no longer exists.']);
  expect(both('smart.tap.popup', { name: 'Verlichting' })).toEqual(['tik: opent pop-up Verlichting', 'tap: opens pop-up Verlichting']);
  // Said in English as something that happens: "Security, open" would sound like the state of the house.
  expect(both('section.foldedOpen', { name: 'Verlichting', count: '4 aan' })).toEqual(['Verlichting, 4 aan, openen', 'Verlichting, 4 aan, opens in a window']);
  expect(both('section.foldedOpenPlain', { name: 'Beveiliging' })).toEqual(['Beveiliging, openen', 'Beveiliging, opens in a window']);
  expect(both('board.menu.notInBar')).toEqual(['Niet in de balk', 'Not in the bar']);
  expect(both('settings.roomsOpenPopup')).toEqual(['Als pop-up', 'As a pop-up']);
});

test('swiping is explained once, and can be switched off by name', () => {
  expect(both('swipe.tip')).toEqual(['Veeg naar links of rechts voor een ander dashboard.', 'Swipe left or right for another dashboard.']);
  expect(both('swipe.tipOk')).toEqual(['Begrepen', 'Got it']);
  expect(both('settings.swipe')).toEqual(['Vegen tussen dashboards', 'Swipe between dashboards']);
});

test('files and the veil over a photo: what is full, what a name may be and how strong the veil has to be', () => {
  expect(both('files.no.full')).toEqual(['Bestanden is vol. Ruim op, en leeg daarna Net weggegooid.', 'Files is full. Tidy up, then empty Just deleted.']);
  expect(both('files.room', { size: '3 MB', limit: '150 MB', count: 4, most: 500 })).toEqual(['3 MB van 150 MB · 4 van 500', '3 MB of 150 MB · 4 of 500']);
  expect(both('files.removeUsed', { name: 'avondmeer', places: 'Thuis' })).toEqual(['avondmeer is nog in gebruik: Thuis. Daar valt het weg.', 'avondmeer is still in use: Thuis. It will be gone there.']);
  expect(both('files.dayLeft')).toEqual(['Nog 1 dag', '1 day left']);
  expect(both('veil.under', { n: 34 })).toEqual(['Onder 34%: tekst op de foto slecht te lezen', 'Below 34%: text on the photo is hard to read']);
  expect(both('css.part.tile-picture')).toEqual(['De foto van een apparaat, op de plek van het icoon', 'The photo of a device, in place of the icon']);
  expect(both('incoming.renamed', { name: 'meer-2', asked: 'meer' })).toEqual(['Komt binnen als meer-2, want meer bestaat al.', 'Comes in as meer-2, because meer is taken.']);
});

test('every reason why a file was not added or cannot be read is said in both languages', () => {
  const why = { role: 1, away: 1, bad: 1, kind: 1, 'too-big': 1, full: 1, count: 1, disk: 1, name: 1, aliases: 1, gone: 1, busy: 1, unreachable: 1, update: 1 } satisfies Record<FilesNo, 1>;
  const lost = { key: 1, missing: 1 } satisfies Record<NonNullable<SeenFile['lost']>, 1>;
  const keys = [...(Object.keys(why) as FilesNo[]).map((no) => `files.no.${no}` as const), ...(Object.keys(lost) as (keyof typeof lost)[]).map((how) => `files.lost.${how}` as const)];
  for (const key of keys) for (const text of both(key, { n: 5 })) expect(text, key).toMatch(/^[A-Z][^{}]+\.$/);
});

test('photos: where one applies, the photo frame, and an album that not everything went into', () => {
  expect(both('backdrop.scopeAllHelp')).toEqual(['Elk dashboard zonder eigen foto, en Kamers.', 'Every dashboard without a photo of its own, and Rooms.']);
  expect(both('frame.help')).toEqual(['Overdag foto’s op het rustbeeld. ’s Nachts en bij een rood alarm niet.', 'Photos on the rest screen by day. Not at night, and not during a red alarm.']);
  expect(both('album.partly', { n: 7, asked: 12 })).toEqual(['7 van 12 foto’s toegevoegd; Bestanden is vol.', '7 of 12 photos added; Files is full.']);
  expect(both('roomPhoto.auto', { n: 48 })).toEqual(['Vanzelf: 48%, gemeten aan deze foto', 'Automatic: 48%, measured from this photo']);
  expect(both('settings.photosMissing.one')).toEqual(['1 foto ontbreekt in Bestanden.', '1 photo is missing from Files.']);
});

test('more reach for widgets: what one wants is said in plain words, with what it may not do', () => {
  expect(both('ownWidgets.wants.zone')).toEqual(['Eén kamer die jij kiest', 'One room you choose']);
  expect(both('ownWidgets.wants.kindHouse', { kind: t('ownWidgets.kind.lights') })[0]).toBe('Alle lampen in huis');
  expect(both('ownWidgets.wants.kindHouse', { kind: createTranslate('en')('ownWidgets.kind.lights') })[1]).toBe('All lights in the house');
  expect(both('ownWidgets.wants.controlHelp')).toEqual(['Een slot, deur of alarm vraagt altijd eerst in het dashboard.', 'A lock, door or alarm always asks in the dashboard first.']);
  expect(both('ownWidgets.update.versions', { from: '1.0', to: '1.1' })).toEqual(['1.0 → 1.1', '1.0 → 1.1']);
  expect(both('widget.leftWhy')).toEqual(['Hij probeerde een andere pagina te openen.', 'It tried to open another page.']);
});

test('lists and what widgets keep: how much there is more, what waits, and how long something can be put back', () => {
  expect(both('widget.list')).toEqual(['Lijstje', 'List']);
  expect(both('list.more', { n: 12 })).toEqual(['Nog 12 …', '12 more …']);
  expect(both('list.waiting', { n: 3 })).toEqual(['Geen verbinding · 3 wachten', 'No connection · 3 waiting']);
  expect(both('css.part.list-item')).toEqual(['Een regel in de widget Lijstje', 'A line in the List widget']);
  expect(both('stores.removedOne')).toEqual(['Weggehaald · nog 1 dag', 'Removed · 1 day left']);
  expect(both('stores.take.fresh', { board: 'Thuis' })).toEqual(['Een nieuwe lijst op Thuis', 'A new list on Thuis']);
  expect(both('ownStore.write')).toEqual(['Ook bijwerken', 'Update too']);
});

test('full screen and the workbench: the corner button, a right that is missing, what a store can do, and pointing at a piece', () => {
  expect(both('corner.alarmIn', { alarm: 'Rook', room: 'Keuken' })[0]).toBe('Rook in Keuken');
  expect(both('boardLayout.full')).toEqual(['Heel scherm', 'Full screen']);
  expect(both('workbench.problem.permission', { call: 'Homey.weather.get()', right: 'weather' })).toEqual([
    'Homey.weather.get() vraagt het recht weather. Dat staat niet in het bestand, dus het dashboard weigert het.',
    'Homey.weather.get() needs the permission weather. It is not in the file, so the dashboard refuses it.']);
  expect(both('workbench.api.storeUpdate')).toEqual(['Bewaart alleen als niemand anders hem intussen veranderde.', 'Keeps it only if nobody else changed it meanwhile.']);
  expect(both('pointAt.lines', { where: 'JS 8' })[0]).toBe('JS 8 · tik of Enter om erheen te gaan · pijltjes: een ander stuk');
});

test('floor plans: what one is called, what is out of view and what stays when it is taken away', () => {
  expect(both('plan.label', { name: 'Thuis', floor: 'Boven' })).toEqual(['Thuis, plattegrond, Boven', 'Thuis, floor plan, Boven']);
  expect(both('plan.remove.text')).toEqual(['De sectie en haar tegels blijven.', 'The section and its tiles stay.']);
  expect(both('plan.look.real')).toEqual(['Van een slot, garagedeur of alarm staat de echte stand er altijd bij.', 'A lock, garage door or alarm always shows its real state.']);
  expect(both('plan.name.living')).toEqual(['Woonkamer', 'Living room']);
  expect(both('css.part.plan-room')).toEqual(['Een kamer op een plattegrond', 'A room on a floor plan']);
});

test('widgets that draw tiles: what one may do, where to choose it, and where in its code something was found', () => {
  expect(both('tileWidget.name', { name: 'Glas' })).toEqual(['Widget: Glas', 'Widget: Glas']);
  expect(both('tileWidget.badge')).toEqual(['Eigen code · leest alleen zijn eigen apparaat · bedient niets', 'Code of its own · reads only its own device · controls nothing']);
  expect(both('tileWidget.limitLaptop', { n: 16, other: 8 })[1]).toMatch(/^On this laptop code of its own draws at most 16 tiles at once, on a wall tablet or phone 8\./);
  expect(both('ownWidgets.badge.draws', { kinds: 'Lamp' })).toEqual(['soort tegel: Lamp', 'kind of tile: Lamp']);
  expect(both('flagNote.at', { text: 'Een wachtwoordveld.', where: 'HTML', line: 12 })).toEqual(['Een wachtwoordveld. (HTML, regel 12)', 'Een wachtwoordveld. (HTML, line 12)']);
  expect(both('workbench.noTile')).toEqual(['Homey.tile werkt alleen in een widget die een soort tegel tekent.', 'Homey.tile only works in a widget that draws a kind of tile.']);
});

test('drawing on a floor plan: where a corner stands, why something cannot be, and how rooms are linked', () => {
  expect(both('plan.drew.corner', { n: 3, x: 200, y: 80 })).toEqual(['Hoek 3: x 200, y 80.', 'Corner 3: x 200, y 80.']);
  expect(both('plan.no.wall')).toEqual(['Hier is geen muur. Een deur of raam staat altijd in een muur.', 'There is no wall here. A door or window always sits in a wall.']);
  expect(both('plan.no.rooms', { max: 60 })).toEqual(['Op één verdieping passen hooguit 60 kamers.', 'One floor can have at most 60 rooms.']);
  expect(both('plan.link.found.other', { n: 4 })).toEqual(['4 kamers heten zoals een ruimte in Homey.', '4 rooms have the same name as a zone in Homey.']);
  expect(both('plan.own.real')).toEqual(['De echte stand blijft er altijd bij staan.', 'The real state always stays next to it.']);
});
