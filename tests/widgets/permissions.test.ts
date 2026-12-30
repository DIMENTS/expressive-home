import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { ICONS } from '../../src/ui/icons/icons';
import { describePermissions, morePermissions, NOT_YET, permissionsOf, WIDGET_PERMISSIONS, type PermissionView, type WidgetPermission } from '../../src/widgets/permissions';
import { parseWidgetFile, WIDGET_KINDS, type WidgetFile } from '../../src/widgets/widget-file';

type Raw = Record<string, unknown>;
const nl = createTranslate('nl');
const en = createTranslate('en');

/** A widget with these settings, each `[type]` or `[type, what more it says]`; with permissions one of version 2. */
function widget(settings: [type: string, more?: Raw][], permissions?: WidgetPermission[]): WidgetFile {
  const parsed = parseWidgetFile({
    format: 'expressive-home-widget', version: permissions ? 2 : 1, id: 'x', name: 'X', html: '', css: '', js: '', ...(permissions ? { permissions } : {}),
    settings: settings.map(([type, more], index) => ({ id: type === 'store' ? 'store' : `${type}${index}`, type, title: 'X', ...more })),
  });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
}
const READS: WidgetPermission[] = ['devices'];
const CONTROLS: WidgetPermission[] = ['devices', 'control'];
/** The room first, so that a kind can keep to it. */
const ROOM: [string, Raw?] = ['zone'];
const IN_ROOM = { zone: 'zone0' };

const texts = (view: PermissionView): string[] => view.wants.map(({ text }) => text);
const wants = (of: WidgetFile): string[] => texts(describePermissions(of, nl));
const badges = (of: WidgetFile): string[] => describePermissions(of, nl).badges.map(({ text }) => text);

test('of version 1 the settings say what a widget may do: its devices it reads and controls, its flows it starts', () => {
  expect([...permissionsOf(widget([['device'], ['device'], ['text']]))]).toEqual(['devices', 'control']);
  expect([...permissionsOf(widget([['flow']]))]).toEqual(['flows']);
  expect([...permissionsOf(widget([['flow'], ['device']]))]).toEqual(['devices', 'control', 'flows']);
  expect([...permissionsOf(widget([['number']]))]).toEqual([]);
});

test('of version 2 only the file says it, whatever its settings are', () => {
  expect([...permissionsOf(widget([['device']], READS))]).toEqual(['devices']);
  expect([...permissionsOf(widget([], ['weather', 'energy']))].sort()).toEqual(['energy', 'weather']);
  expect(permissionsOf(widget([], [])).size).toBe(0);
});

test('a widget of version 1 says what it says today, with the one sentence of what it never gets', () => {
  const never = [nl('ownWidgets.mayNot')];
  const both = describePermissions(widget([['device'], ['device'], ['flow']]), nl);
  expect(texts(both)).toEqual([nl('ownWidgets.mayRead', { n: 2 }), nl('ownWidgets.mayControl'), nl('ownWidgets.mayFlows', { n: 1 })]);
  expect(both.never).toEqual(never);
  expect(both.badges).toEqual([{ text: '2 apparaten' }, { text: 'bedient apparaten', marked: true }, { text: 'start flows', marked: true }]);
  // one that reads no device says so, also when it starts a flow
  const flow = describePermissions(widget([['flow']]), nl);
  expect(texts(flow)).toEqual([nl('ownWidgets.mayNothing'), nl('ownWidgets.mayFlows', { n: 1 })]);
  expect([flow.never, flow.badges.map(({ text }) => text)]).toEqual([never, ['leest niets', 'start flows']]);
  const none = describePermissions(widget([['text']]), nl);
  expect([texts(none), none.never]).toEqual([[nl('ownWidgets.mayNothing')], never]);
  expect(none.badges).toEqual([{ text: 'leest niets' }, { text: 'bedient niets' }]);
  // the whole of it stands in one text there
  expect(both.wants.map(({ help }) => help)).toEqual(['', '', '']);
});

test.each<[WidgetPermission, string, string, string, string]>([
  ['control', 'toggle_on', 'Bedient de apparaten die je kiest', 'Een slot, deur of alarm vraagt altijd eerst in het dashboard.', 'bedient apparaten'],
  ['flows', 'play_circle', 'Start de flows die je kiest', 'Geen andere flows.', 'start flows'],
  ['zones', 'meeting_room', 'Kent de namen van je kamers', 'Alle kamers, en welke in welke ligt.', 'kamernamen'],
  ['history', 'history', 'De geschiedenis van die apparaten', 'Zoals een grafiek: tot 31 dagen terug.', 'geschiedenis'],
  ['storage', 'sticky_note_2', 'Een eigen opslag op je Homey', 'Hooguit 64 kB, op elk apparaat gelijk.', 'opslag'],
  ['storage-away', 'cloud', 'Ook onderweg bij te werken', 'Een gekoppelde telefoon mag erin schrijven. Dat mag, omdat hij niets bedient.', 'onderweg bij te werken'],
  ['weather', 'partly_cloudy_day', 'Het weer', 'Alleen lezen, zoals de widget Weer.', 'weer'],
  ['energy', 'bolt', 'Energie van het huis', 'Alleen lezen, zoals de widget Energie.', 'energie'],
  ['boards', 'dashboard', 'Opent de dashboards die je kiest', 'Alleen als je in de widget bezig bent.', 'opent dashboards'],
  ['assets', 'folder', 'Een foto uit Bestanden die je kiest', 'Hij krijgt alleen dat ene bestand.', 'foto'],
])('what %s gives stands in one line, with an icon, a help and a short word', (id, icon, text, help, badge) => {
  const along: WidgetPermission[] = id === 'control' || id === 'history' ? ['devices'] : id === 'storage-away' ? ['storage'] : [];
  const marked = id === 'control' || id === 'flows' ? { marked: true } : {};
  const view = describePermissions(widget([], [...along, id]), nl);
  expect(view.wants.filter((line) => line.id === id)).toEqual([{ id, icon, text, help, badge, ...marked }]);
  expect(view.badges).toContainEqual({ text: badge, ...marked });
});

test('a permission without a setting that goes with it has a line all the same', () => {
  for (const id of WIDGET_PERMISSIONS) {
    const along: WidgetPermission[] = id === 'control' || id === 'history' ? ['devices'] : id === 'storage-away' ? ['storage'] : [];
    expect(describePermissions(widget([], [...along, id]), nl).wants.map((line) => line.id), id).toEqual([...along, id]);
  }
  expect(describePermissions(widget([], READS), nl).wants).toEqual([{ id: 'devices', icon: 'devices_other', text: 'Eén apparaat dat jij kiest', help: 'Alleen lezen.', badge: '1 apparaat' }]);
});

test('rooms, kinds and devices chosen one by one have a line each, the widest first', () => {
  const view = describePermissions(widget([['device'], ['devices', { max: 6 }], ROOM, ['class', { kind: 'covers', zone: 'zone2' }]].map((one) => one as [string, Raw?]), READS), nl);
  expect(view.wants.map(({ id, icon, text }) => [id, icon, text])).toEqual([
    ['devices', 'meeting_room', 'Eén kamer die jij kiest'],
    ['devices', 'category', 'De gordijnen en zonwering die je kiest'],
    ['devices', 'devices_other', 'Tot 6 apparaten die jij kiest'],
    ['devices', 'devices_other', 'Eén apparaat dat jij kiest'],
  ]);
  expect(view.badges.map(({ text }) => text)).toEqual(['1 kamer', 'gordijnen en zonwering', '7 apparaten', 'bedient niets']);
});

test('a room gives what is in it; its name is only said of a widget that gets the names', () => {
  const help = (permissions: WidgetPermission[]): string => describePermissions(widget([ROOM], permissions), nl).wants[0]!.help;
  expect(help(READS)).toBe('Alles wat erin staat, ook wat er later bij komt. Alleen lezen.');
  expect(help(['devices', 'zones'])).toBe('De naam en alles wat erin staat, ook wat er later bij komt. Alleen lezen.');
  expect(help(CONTROLS)).toBe('Alles wat erin staat, ook wat er later bij komt.');
  expect(wants(widget([['zone'], ['zone'], ['zone']], READS))).toEqual(['3 kamers die jij kiest']);
  expect(badges(widget([['zone'], ['zone'], ['zone']], READS))).toEqual(['3 kamers', 'bedient niets']);
});

test('a kind says whether it can keep to a room, and is never told smaller than it is', () => {
  const lines = (...settings: [string, Raw?][]) => describePermissions(widget(settings, READS), nl).wants.filter(({ icon }) => icon === 'category').map(({ text, help, badge }) => [text, help, badge]);
  const house = 'In het hele huis, ook wat er later bij komt. Alleen lezen.';
  // the rooms inside a room are only read when the person chooses that with the room
  const room = 'In één kamer, als je wilt met de kamers erin, of in het hele huis, ook wat er later bij komt. Alleen lezen.';
  expect(lines(['class', { kind: 'lights' }])).toEqual([['Alle lampen in huis', house, 'lampen']]);
  expect(lines(ROOM, ['class', { kind: 'lights', ...IN_ROOM }])).toEqual([['De lampen die je kiest', room, 'lampen']]);
  expect(lines(['class'])).toEqual([['Eén soort apparaten die jij kiest', house, '1 soort']]);
  expect(lines(ROOM, ['class', IN_ROOM])).toEqual([['Eén soort apparaten die jij kiest', room, '1 soort']]);
  // the same kind twice is one line, two kinds left open are two
  expect(lines(ROOM, ['class', { kind: 'lights' }], ['class', { kind: 'lights', ...IN_ROOM }], ['class', { kind: 'media' }])).toEqual([
    ['De lampen die je kiest', room, 'lampen'], ['Alle speakers en tv’s in huis', house, 'speakers en tv’s'],
  ]);
  expect(lines(ROOM, ['class'], ['class', IN_ROOM])).toEqual([['2 soorten apparaten die jij kiest', room, '2 soorten']]);
});

test('devices chosen one by one are counted, of every setting together', () => {
  expect(wants(widget([['devices']], READS))).toEqual(['Tot 12 apparaten die jij kiest']);
  expect(wants(widget([['devices', { max: 4 }], ['devices', { max: 6 }]], READS))).toEqual(['Tot 10 apparaten die jij kiest']);
  expect(wants(widget([['devices', { max: 4, kind: 'lights' }], ['devices', { max: 3 }], ['devices', { max: 2, kind: 'lights' }]], READS))).toEqual(['Tot 6 lampen die jij kiest', 'Tot 3 apparaten die jij kiest']);
  expect(badges(widget([['devices', { max: 4, kind: 'lights' }], ['devices', { max: 3 }]], READS))).toEqual(['lampen', '3 apparaten', 'bedient niets']);
  // at most one is one
  expect(wants(widget([['devices', { max: 1 }]], READS))).toEqual(['Eén apparaat dat jij kiest']);
  expect(wants(widget([['device'], ['devices', { max: 1, kind: 'lights' }], ['capability', { device: 'device0' }]], READS))).toEqual(['2 apparaten die jij kiest']);
  expect(badges(widget([['device'], ['device']], READS))).toEqual(['2 apparaten', 'bedient niets']);
});

test('without control every line of devices says that they are only read', () => {
  const settings: [string, Raw?][] = [ROOM, ['class', { kind: 'lights' }], ['devices'], ['device']];
  const helps = (permissions: WidgetPermission[]): boolean[] => describePermissions(widget(settings, permissions), nl).wants.filter(({ id }) => id === 'devices').map(({ help }) => help.endsWith('Alleen lezen.'));
  expect(helps(READS)).toEqual([true, true, true, true]);
  expect(helps(CONTROLS)).toEqual([false, false, false, false]);
});

test('a file it can be given is told by its kind, and how many there are', () => {
  const lines = (...files: (string | undefined)[]) => describePermissions(widget(files.map((file) => ['asset', { file }]), ['assets']), nl).wants.map(({ text, help, badge }) => [text, help, badge]);
  expect(lines(undefined)).toEqual([['Een foto uit Bestanden die je kiest', 'Hij krijgt alleen dat ene bestand.', 'foto']]);
  expect(lines('icon', 'font', 'image')).toEqual([
    ['Een foto uit Bestanden die je kiest', 'Hij krijgt alleen dat ene bestand.', 'foto'],
    ['Een lettertype uit Bestanden dat je kiest', 'Hij krijgt alleen dat ene bestand.', 'lettertype'],
    ['Een icoon uit Bestanden dat je kiest', 'Hij krijgt alleen dat ene bestand.', 'icoon'],
  ]);
  expect(lines('image', 'image', 'font', 'font', 'icon', 'icon', 'icon')).toEqual([
    ['2 foto’s uit Bestanden die je kiest', 'Hij krijgt alleen die bestanden.', 'foto'],
    ['2 lettertypen uit Bestanden die je kiest', 'Hij krijgt alleen die bestanden.', 'lettertype'],
    ['3 iconen uit Bestanden die je kiest', 'Hij krijgt alleen die bestanden.', 'icoon'],
  ]);
});

test('only controlling and starting flows are marked; without both it says that it controls nothing', () => {
  const nothing = 'Hij bedient niets: geen apparaten, geen flows.';
  const never = nl('ownWidgets.wants.never');
  const marked = (permissions: WidgetPermission[]) => describePermissions(widget([], permissions), nl).wants.filter((line) => line.marked).map(({ id }) => id);
  expect(marked([...WIDGET_PERMISSIONS].filter((one) => one !== 'storage-away'))).toEqual(['control', 'flows']);
  expect(describePermissions(widget([], CONTROLS), nl)).toMatchObject({ never: [never], badges: [{ text: '1 apparaat' }, { text: 'bedient apparaten', marked: true }] });
  expect(describePermissions(widget([], ['flows']), nl)).toMatchObject({ never: [never], badges: [{ text: 'start flows', marked: true }] });
  expect(describePermissions(widget([], ['weather']), nl)).toMatchObject({ never: [nothing, never], badges: [{ text: 'weer' }, { text: 'bedient niets' }] });
});

test('what it controls is told by its kind only when it can be nothing else', () => {
  const badge = (...settings: [string, Raw?][]): string => describePermissions(widget(settings, CONTROLS), nl).wants.find(({ id }) => id === 'control')!.badge;
  expect(badge(['class', { kind: 'lights' }], ['devices', { kind: 'lights' }])).toBe('bedient lampen');
  expect(badge(['class', { kind: 'lights' }], ['class', { kind: 'covers' }])).toBe('bedient apparaten');
  expect(badge(['class', { kind: 'lights' }], ['device'])).toBe('bedient apparaten');
  // everything in the room is chosen as well
  expect(badge(ROOM, ['class', { kind: 'lights', ...IN_ROOM }])).toBe('bedient apparaten');
  expect(badge(['class'])).toBe('bedient apparaten');
  expect(badge()).toBe('bedient apparaten');
});

test('a widget that wants nothing says that too', () => {
  expect(describePermissions(widget([['text']], []), nl)).toEqual({
    wants: [{ id: 'nothing', icon: 'widgets', text: 'Alleen zichzelf tonen', help: 'Hij leest niets van je huis.', badge: 'leest niets' }],
    never: ['Hij bedient niets: geen apparaten, geen flows.', nl('ownWidgets.wants.never')],
    badges: [{ text: 'leest niets' }, { text: 'bedient niets' }],
  });
});

/** A widget that draws a tile. */
function drawing(kinds: string[]): WidgetFile {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'ring', name: 'Ring', html: '', css: '', js: '', permissions: [], draws: { kinds } }, { draws: true });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
}

test('a widget that draws a tile hears of the device of that tile, and says so', () => {
  expect(describePermissions(drawing(['climate']), nl)).toEqual({
    wants: [{
      id: 'ownDevice', icon: 'devices_other', text: 'Alleen het apparaat van de tegel die hij tekent',
      help: 'De naam, de stand en de waarden, alleen lezen. Van een alarm hoort hij niets.', badge: 'eigen apparaat',
    }],
    never: ['Hij bedient niets: geen apparaten, geen flows.', nl('ownWidgets.wants.neverDraws')],
    badges: [{ text: 'eigen apparaat' }, { text: 'bedient niets' }],
  });
  expect(describePermissions(drawing(['climate']), en).wants[0]).toMatchObject({ text: 'Only the device of the tile it draws', badge: 'own device' });
  // however many kinds it draws, it is one tile each time
  expect(describePermissions(drawing(['climate', 'light']), nl)).toEqual(describePermissions(drawing(['climate']), nl));
  expect(permissionsOf(drawing(['climate'])).size).toBe(0);
});

test('a widget that becomes one that draws a tile wants that device as something new', () => {
  for (const was of [widget([['device']]), widget([['device']], READS), widget([], [])]) expect(morePermissions(was, drawing(['climate']))).toEqual(['ownDevice']);
  expect(morePermissions(drawing(['climate']), drawing(['climate', 'light']))).toEqual([]);
  expect(morePermissions(drawing(['climate']), widget([['device']], READS))).toEqual(['devices']);
});

test('the lines stand in the same order, in whatever order a file names its permissions: nobody can hide one at the end', () => {
  const all = [...WIDGET_PERMISSIONS].filter((one) => one !== 'storage-away');
  expect(describePermissions(widget([], [...all].reverse()), nl).wants.map(({ id }) => id)).toEqual(all);
});

test('in both languages every line has words, an icon there is, and one badge with the same mark', () => {
  const settings: [string, Raw?][] = [ROOM, ['zone'], ['class', IN_ROOM], ['devices'], ['device'], ['asset'], ['asset', { file: 'font' }], ['asset', { file: 'icon' }]];
  const all: WidgetPermission[] = [...WIDGET_PERMISSIONS].filter((one) => one !== 'storage-away');
  const some = [
    widget([]), widget([['device'], ['flow']]), widget([['flow']]), widget([], []), widget(settings, all), widget([], ['storage', 'storage-away']),
    ...WIDGET_KINDS.map((kind) => widget([['class', { kind }], ['devices', { kind }]], CONTROLS)),
  ];
  for (const one of some) {
    const [dutch, english] = [describePermissions(one, nl), describePermissions(one, en)];
    for (const view of [dutch, english]) {
      for (const line of view.wants) {
        expect(line.text).toMatch(/^\p{Lu}|^\d/u);
        expect(Object.hasOwn(ICONS, line.icon), line.icon).toBe(true);
        expect(view.badges.filter(({ text, marked }) => text === line.badge && marked === line.marked), line.text).toHaveLength(1);
      }
      // nothing is left open, and nothing is a key without a text
      expect(JSON.stringify(view)).not.toMatch(/[{]\w+[}]|ownWidgets\./);
      expect(view.never.length).toBeGreaterThan(0);
    }
    expect(english.wants.map(({ id }) => id)).toEqual(dutch.wants.map(({ id }) => id));
    for (const [index, line] of dutch.wants.entries()) expect(english.wants[index]!.text).not.toBe(line.text);
  }
});

test('a newer version wants more only by what the one before did not have', () => {
  const sensor = widget([['device']]);
  expect(morePermissions(sensor, widget([['device']], CONTROLS))).toEqual([]);
  expect(morePermissions(sensor, widget([['zone']], ['weather', 'control', 'devices', 'history']))).toEqual(['history', 'weather']);
  expect(morePermissions(widget([['device']], READS), widget([['device']], CONTROLS))).toEqual(['control']);
  expect(morePermissions(widget([['device']], CONTROLS), widget([['device']], READS))).toEqual([]);
  expect(morePermissions(widget([]), widget([['flow']]))).toEqual(['flows']);
});

test('there is nothing a file may name that this version cannot give yet', () => {
  expect([...NOT_YET]).toEqual([]);
});

test('what a widget wants is put into words in one place only', () => {
  // "May not:" before a line is no sentence about a permission: a window says it to who cannot see the icon
  const words = /ownWidgets\.(?:wants\.(?!no\b)|badge\.)/;
  const files = readdirSync('src', { recursive: true }).map((path) => `src/${path}`).filter((path) => path.endsWith('.ts') && !path.startsWith('src/i18n/'));
  expect(files.filter((path) => words.test(readFileSync(path, 'utf8')))).toEqual(['src/widgets/permissions.ts']);
});
