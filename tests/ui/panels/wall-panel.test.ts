// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/panels/wall-panel';
import type { MhWallPanel } from '../../../src/ui/panels/wall-panel';
import type { MhAlbumPart, SetAlbumDetail } from '../../../src/ui/panels/album-part';
import type { MhFilesAdding } from '../../../src/ui/panels/files-adding';
import type { SeenFile } from '../../../src/files/types';
import { createTranslate } from '../../../src/i18n';
import { applyEdit } from '../../../src/layout/edit';
import { defaultHubLayout, type Album } from '../../../src/layout/types';
import { FULLY_IN_FRAMES } from '../../../src/wall/fully-frames';
import { defaultFrame, defaultWall, emptyWallHub, type WallHub, type WallSettings } from '../../../src/wall/settings';
import { deepAll } from '../../helpers/deep';
import { fakeFiles, filesContext } from '../../helpers/files';
import { mount, record, settle } from '../../helpers/mount';
import { photoOf as photo, slowly } from '../../helpers/slow-files';

const stops: (() => void)[] = [];
afterEach(() => { document.body.replaceChildren(); stops.splice(0).forEach((stop) => { stop(); }); });

const ON: WallSettings = { ...defaultWall(), on: true };
const ref = (deviceId: string) => ({ deviceId, capabilityId: 'measure_temperature' });
const SOURCES = [{ ref: ref('a'), name: 'Kamersensor', zone: 'Woonkamer' }, { ref: ref('b'), name: 'Tuinsensor', zone: '' }];
const TANKS = [{ id: 't1', name: 'Afvalwater' }, { id: 't2', name: 'Schoon water' }];

async function open(props: Partial<MhWallPanel> = {}) {
  const panel = await mount<MhWallPanel>('mh-wall-panel', { open: true, wall: ON, hub: emptyWallHub(), sources: SOURCES, tanks: TANKS, hasBattery: true, served: true, ...props });
  const root = () => panel.shadowRoot!;
  const all = <E extends HTMLElement>(selector: string) => [...root().querySelectorAll<E>(selector)];
  const text = () => (root().textContent ?? '').replace(/\s+/g, ' ');
  const headings = () => all('h3').map((h) => h.textContent);
  const named = (tag: string, label: string) => all<HTMLElement & { value: string; checked: boolean; options: { id: string; label: string }[] }>(tag).find((e) => (e as unknown as { label: string }).label === label);
  const button = (label: string) => all<HTMLElement & { label: string }>('mh-button').find((b) => b.label === label || b.textContent?.trim() === label);
  const press = async (label: string) => { button(label)!.click(); await settle(panel); };
  const change = (element: HTMLElement, detail: unknown) => element.dispatchEvent(new CustomEvent('change', { detail, bubbles: true, composed: true }));
  return { panel, all, text, headings, named, button, press, change, changes: record<{ wall?: WallSettings; hub?: WallHub }>(panel, 'change') };
}

test('off: only the switch to turn it on, and kiosk mode', async () => {
  const s = await open({ wall: defaultWall() });
  expect(s.headings()).toEqual(['Rustbeeld', 'Kiosk']);
  expect(s.named('mh-switch', 'Rustbeeld tonen')!.checked).toBe(false);
  expect([s.all('mh-choice-group').length, s.all('mh-button').length]).toEqual([0, 0]);
  s.change(s.named('mh-switch', 'Rustbeeld tonen')!, { checked: true });
  expect(s.changes).toEqual([{ wall: ON }]);
});

test('kiosk mode, also while there is no rest screen: what goes away, how to leave it, and what truly closes', async () => {
  const s = await open({ wall: defaultWall() });
  expect(s.headings()).toEqual(['Rustbeeld', 'Kiosk']);
  const kiosk = s.named('mh-switch', 'Kioskstand')!;
  expect(kiosk.checked).toBe(false);
  expect(s.text()).toContain('Bewerken, Thema en Instellingen gaan weg op deze tablet');
  expect(s.text()).toContain('Om eruit te komen: houd het slotje onderin de balk vijf seconden vast.');
  expect(s.text()).toContain('Echt dicht is de rol “Alleen gebruiken” in de instellingen van het appje op je Homey.');
  s.change(kiosk, { checked: true });
  expect(s.changes).toEqual([{ wall: { ...defaultWall(), kiosk: true } }]);
  const on = await open({ wall: { ...ON, kiosk: true } });
  expect(on.named('mh-switch', 'Kioskstand')!.checked).toBe(true);
  on.change(on.named('mh-switch', 'Kioskstand')!, { checked: false });
  expect(on.changes).toEqual([{ wall: { ...ON, kiosk: false } }]);
});

test('on: everything there is to choose', async () => {
  const s = await open();
  expect(s.headings()).toEqual(['Rustbeeld', 'Nacht', 'Kiosk', 'Temperatuur', 'Wat aandacht vraagt']);
  expect(s.text()).toContain('Zet op de tablet zelf in dat het scherm aan blijft.');
  expect(s.text()).toContain('Een flow op je Homey kan de nacht eerder aan- of uitzetten.');
  expect(s.text()).toContain('Bijna leeg is onder 15%, bijna vol boven 90%.');
  expect(s.text()).toContain('Rode alarmen staan er altijd.');
});

test('every choice says the new settings, with the rest as they were', async () => {
  const s = await open();
  s.change(s.named('mh-choice-group', 'Na')!, { value: '5' });
  s.change(s.named('mh-switch', 'Nacht')!, { checked: false });
  s.change(s.named('mh-time-field', 'Van')!, { value: '21:00' });
  s.change(s.named('mh-time-field', 'Tot')!, { value: '06:45' });
  s.change(s.named('mh-switch', 'Accu bijna leeg')!, { checked: false });
  expect(s.changes).toEqual([
    { wall: { ...ON, after: 5 } }, { wall: { ...ON, night: { ...ON.night, on: false } } }, { wall: { ...ON, night: { ...ON.night, from: '21:00' } } },
    { wall: { ...ON, night: { ...ON.night, to: '06:45' } } }, { wall: { ...ON, lowBattery: false } },
  ]);
  expect(s.named('mh-choice-group', 'Na')!.options.map((o) => [o.id, o.label])).toEqual([['1', '1 min'], ['2', '2 min'], ['5', '5 min'], ['10', '10 min']]);
  expect(s.named('mh-choice-group', 'Na')!.value).toBe('2');
});

test('a value there is not changes nothing', async () => {
  const s = await open();
  s.change(s.named('mh-choice-group', 'Na')!, { value: '7' });
  s.change(s.named('mh-choice-group', 'Afvalwater')!, { value: 'x' });
  expect(s.changes).toEqual([]);
});

test('without a night there are no times; without the app on the hub there is no flow', async () => {
  const s = await open({ wall: { ...ON, night: { ...ON.night, on: false } } });
  expect([s.all('mh-time-field').length, s.text().includes('flow')]).toEqual([0, false]);
  expect((await open({ served: false })).text()).not.toContain('flow');
});

test('the temperatures: a list that opens, with a room where there is one, and none', async () => {
  const s = await open({ hub: { ...emptyWallHub(), inside: ref('a') } });
  expect(s.text()).toContain('Kamersensor');
  expect(s.all('mh-radio-list')).toHaveLength(0);
  const chooser = s.button('Binnen kiezen')!;
  const inner = chooser.shadowRoot!.querySelector('button')!;
  expect([inner.getAttribute('aria-expanded'), inner.getAttribute('aria-label')]).toEqual(['false', 'Binnen kiezen']);
  await s.press('Binnen kiezen');
  await settle(chooser as never);
  expect(inner.getAttribute('aria-expanded')).toBe('true');
  const list = s.named('mh-radio-list', 'Binnen')!;
  expect([list.options.map((o) => o.label), list.value]).toEqual([['Geen', 'Kamersensor · Woonkamer', 'Tuinsensor'], 'a/measure_temperature']);
  s.change(list, { value: 'b/measure_temperature' });
  s.change(list, { value: 'none' });
  expect(s.changes).toEqual([{ hub: { ...emptyWallHub(), inside: ref('b') } }, { hub: emptyWallHub() }]);
  // the other one opens, this one closes
  await s.press('Buiten kiezen');
  expect(s.all<HTMLElement & { label: string }>('mh-radio-list').map((l) => l.label)).toEqual(['Buiten']);
  await s.press('Buiten kiezen');
  expect(s.all('mh-radio-list')).toHaveLength(0);
});

test('a sensor that was chosen and went is none', async () => {
  const s = await open({ hub: { ...emptyWallHub(), outside: ref('gone') } });
  await s.press('Buiten kiezen');
  expect(s.named('mh-radio-list', 'Buiten')!.value).toBe('none');
});

test('the tanks, each with what it is watched for', async () => {
  const hub: WallHub = { ...emptyWallHub(), tanks: { t2: 'low' } };
  const s = await open({ hub });
  expect([s.named('mh-choice-group', 'Afvalwater')!.value, s.named('mh-choice-group', 'Schoon water')!.value]).toEqual(['off', 'low']);
  expect(s.named('mh-choice-group', 'Afvalwater')!.options.map((o) => o.label)).toEqual(['Niet', 'Bijna leeg', 'Bijna vol']);
  s.change(s.named('mh-choice-group', 'Afvalwater')!, { value: 'high' });
  s.change(s.named('mh-choice-group', 'Schoon water')!, { value: 'off' });
  expect(s.changes).toEqual([{ hub: { ...hub, tanks: { t2: 'low', t1: 'high' } } }, { hub: { ...hub, tanks: {} } }]);
});

test('what there is not cannot be chosen', async () => {
  const none = await open({ sources: [], tanks: [], hasBattery: false });
  expect(none.headings()).toEqual(['Rustbeeld', 'Nacht', 'Kiosk']);
  const battery = await open({ sources: [], tanks: [] });
  expect(battery.headings()).toEqual(['Rustbeeld', 'Nacht', 'Kiosk', 'Wat aandacht vraagt']);
  expect([battery.text().includes('bijna vol'), battery.text().includes('Rode alarmen staan er altijd.')]).toEqual([false, true]);
  expect((await open({ hasBattery: false })).named('mh-switch', 'Accu bijna leeg')).toBeUndefined();
});

test('having a look, at the day and at the night', async () => {
  const s = await open();
  const looks = record<{ look: string }>(s.panel, 'preview');
  await s.press('Rustbeeld bekijken');
  await s.press('Nacht bekijken');
  expect(looks).toEqual([{ look: 'day' }, { look: 'night' }]);
});

test('it closes, and begins anew the next time', async () => {
  const s = await open();
  await s.press('Binnen kiezen');
  const closes = record(s.panel, 'close');
  s.all('mh-sheet')[0]!.dispatchEvent(new CustomEvent('close'));
  expect(closes).toHaveLength(1);
  s.panel.open = false;
  await settle(s.panel);
  s.panel.open = true;
  await settle(s.panel);
  expect(s.all('mh-radio-list')).toHaveLength(0);
});

test('in English', async () => {
  const s = await open({ t: createTranslate('en') });
  expect(s.headings()).toEqual(['Rest screen', 'Night', 'Kiosk', 'Temperature', 'What needs attention']);
  expect(s.named('mh-switch', 'Kiosk mode')!.checked).toBe(false);
  expect(s.text()).toContain('Truly closed is the role ‘Use only’ in the settings of the app on your Homey.');
  expect(s.text()).toContain('On the tablet itself, set the screen to stay on.');
  expect(s.named('mh-choice-group', 'Afvalwater')!.options.map((o) => o.label)).toEqual(['Off', 'Almost empty', 'Almost full']);
});

test('while there is nothing to look at, there are no buttons for it', async () => {
  const s = await open({ canPreview: false });
  expect([s.button('Rustbeeld bekijken'), s.button('Nacht bekijken'), s.text().includes('Zo ziet het eruit')]).toEqual([undefined, undefined, false]);
});

test('with Fully Kiosk: how bright the rest screen is and what the night does to the screen', async () => {
  const s = await open({ fully: true });
  expect(s.headings()).toEqual(['Rustbeeld', 'Nacht', 'Scherm', 'Kiosk', 'Temperatuur', 'Wat aandacht vraagt']);
  const rest = s.named('mh-choice-group', 'Helderheid van het rustbeeld')!;
  const night = s.named('mh-choice-group', 'Het scherm in de nacht')!;
  expect([rest.options.map((o) => o.label), rest.value]).toEqual([['Niet dimmen', '50%', '25%', '10%'], 'none']);
  expect([night.options.map((o) => o.label), night.value]).toEqual([['Niet dimmen', 'Heel zwak'], 'none']);
  s.change(rest, { value: '10' });
  s.change(night, { value: 'dim' });
  s.change(night, { value: 'off' });
  expect(s.changes.map((c) => c.wall!.screen)).toEqual([{ ...defaultWall().screen, rest: 10 }, { ...defaultWall().screen, night: 'dim' }]);
  expect(s.text()).not.toContain('Enable JavaScript Interface');
  expect([s.button('Probeer'), s.text().includes('anderhalve minuut')]).toEqual([undefined, false]);
});

const DIM = { ...ON, screen: { ...ON.screen, night: 'dim' as const } };
const WORKED = { at: new Date(2026, 11, 6, 22, 15).getTime(), ok: true };
const tried = (wall: WallSettings, offTried: { at: number; ok: boolean } | null, off = false): WallSettings => ({ ...wall, screen: { ...wall.screen, off, offTried } });
const TRY_HELP = 'Het scherm gaat anderhalve minuut uit en komt vanzelf terug. Komt het niet terug, druk dan op de aan-knop van de tablet; dan werkt Uit op deze tablet niet.';
const OFF_HELP = 'Uit: aanraken maakt het scherm niet wakker. Dat doen een alarm, een flow en de aan-knop van de tablet.';
const DIM_HELP = 'Fully Kiosk dimt het scherm van deze tablet.';

test('Off, on a page of the app where Fully can switch the screen: only after a trial that worked', async () => {
  const s = await open({ fully: true, canOff: true, wall: DIM });
  const night = () => s.named('mh-choice-group', 'Het scherm in de nacht')! as unknown as { options: { id: string; label: string; disabled?: boolean }[]; value: string };
  expect(night().options.map((o) => [o.id, o.label, o.disabled === true])).toEqual([['none', 'Niet dimmen', false], ['dim', 'Heel zwak', false], ['off', 'Uit', true]]);
  expect(night().value).toBe('dim');
  s.change(s.named('mh-choice-group', 'Het scherm in de nacht')!, { value: 'off' });
  expect(s.changes).toEqual([]);
  // before the trial: what it does, and what to do when the screen stays off
  expect(s.text()).toContain('Probeer het uitzetten');
  expect(s.text()).toContain('Anderhalve minuut uit');
  expect(s.text()).toContain(`${DIM_HELP}`);
  expect(s.text()).toContain(TRY_HELP);
  expect(s.text()).not.toContain(OFF_HELP);
  const tries = record(s.panel, 'try-off');
  await s.press('Probeer');
  expect(tries).toHaveLength(1);
  // while it is being tried, once is enough
  s.panel.trying = true;
  await settle(s.panel);
  expect(s.button('Probeer')!.hasAttribute('busy')).toBe(true);
  await s.press('Probeer');
  expect(tries).toHaveLength(1);
});

test('after a trial that worked Off can be chosen, and what wakes the screen is said', async () => {
  const s = await open({ fully: true, canOff: true, wall: tried(DIM, WORKED) });
  const group = () => s.named('mh-choice-group', 'Het scherm in de nacht')! as unknown as { options: { id: string; disabled?: boolean }[]; value: string };
  expect([group().options.find((o) => o.id === 'off')!.disabled === true, group().value]).toEqual([false, 'dim']);
  expect(s.text()).toContain('Werkt op deze tablet · 6 december');
  expect(s.text()).not.toContain(TRY_HELP);
  s.change(s.named('mh-choice-group', 'Het scherm in de nacht')!, { value: 'off' });
  expect(s.changes.map((c) => c.wall!.screen)).toEqual([{ ...DIM.screen, off: true, offTried: WORKED }]);
  const off = await open({ fully: true, canOff: true, wall: tried(DIM, WORKED, true) });
  const chosen = off.named('mh-choice-group', 'Het scherm in de nacht')!;
  expect(chosen.value).toBe('off');
  expect(off.text()).toContain(OFF_HELP);
  expect(off.text()).not.toContain(DIM_HELP);
  off.change(chosen, { value: 'dim' });
  off.change(chosen, { value: 'none' });
  expect(off.changes.map((c) => c.wall!.screen)).toEqual([{ ...DIM.screen, off: false, offTried: WORKED }, { ...DIM.screen, night: 'none', off: false, offTried: WORKED }]);
});

test('a trial that did not work: Heel zwak is the darkest, and it can be tried again', async () => {
  const s = await open({ fully: true, canOff: true, wall: tried(DIM, { ...WORKED, ok: false }) });
  const group = s.named('mh-choice-group', 'Het scherm in de nacht')! as unknown as { options: { id: string; disabled?: boolean }[] };
  expect(group.options.find((o) => o.id === 'off')!.disabled).toBe(true);
  expect(s.text()).toContain('Uit werkte niet op deze tablet. Heel zwak is het donkerst.');
  expect(s.text()).toContain(TRY_HELP);
  expect(s.text()).not.toContain('Werkt op deze tablet');
  expect(s.button('Probeer')).toBeDefined();
});

test('Off is not there where the page cannot switch the screen, also when it was chosen on this device before', async () => {
  const s = await open({ fully: true, canOff: false, wall: tried(DIM, WORKED, true) });
  const night = s.named('mh-choice-group', 'Het scherm in de nacht')!;
  expect([night.options.map((o) => o.label), night.value]).toEqual([['Niet dimmen', 'Heel zwak'], 'dim']);
  expect([s.button('Probeer'), s.text().includes(OFF_HELP), s.text().includes(DIM_HELP)]).toEqual([undefined, false, true]);
});

test('the name of this tablet in the flow cards, on a page of the app with a rest screen', async () => {
  const s = await open({ fully: true, tabletName: 'Tablet in de hal' });
  expect(s.headings()).toEqual(['Rustbeeld', 'Nacht', 'Scherm', 'Kiosk', 'Flows', 'Temperatuur', 'Wat aandacht vraagt']);
  expect(s.text()).toContain('In flows heet deze tablet Tablet in de hal');
  expect(s.text()).toContain('Kies hem in de kaarten “Toon een dashboard op een wandtablet”, “Maak een wandtablet wakker” en “Toon een bericht op een wandtablet”. De naam verander je in de instellingen van het appje op je Homey.');
  expect((await open({ tabletName: null })).headings()).not.toContain('Flows');
  expect((await open({ served: false, tabletName: 'Tablet in de hal' })).headings()).not.toContain('Flows');
  expect((await open({ wall: defaultWall(), tabletName: 'Tablet in de hal' })).headings()).not.toContain('Flows');
  const en = await open({ t: createTranslate('en'), fully: true, canOff: true, wall: tried(DIM, WORKED), tabletName: 'Hall tablet' });
  expect(en.headings()).toContain('Flows');
  expect(en.text()).toContain('In flows this tablet is called Hall tablet');
  expect(en.text()).toContain('Choose it in the cards ‘Show a dashboard on a wall tablet’, ‘Wake a wall tablet’ and ‘Show a message on a wall tablet’. You change the name in the settings of the app on your Homey.');
  expect(en.text()).toContain('Try switching it off');
  expect(en.text()).toContain('Works on this tablet · 6 December');
  expect(en.named('mh-choice-group', 'The screen at night')!.options.map((o) => o.label)).toEqual(['Do not dim', 'Very faint', 'Off']);
});

test('on a house with cameras the flow cards include the one of the cameras', async () => {
  const s = await open({ fully: true, tabletName: 'Tablet in de hal', cameras: true });
  expect(s.text()).toContain('Kies hem in de kaarten “Toon een dashboard op een wandtablet”, “Maak een wandtablet wakker”, “Toon een bericht op een wandtablet” en “Toon een camera op een wandtablet”. De naam verander je in de instellingen van het appje op je Homey.');
  const en = await open({ t: createTranslate('en'), fully: true, tabletName: 'Hall tablet', cameras: true });
  expect(en.text()).toContain('Choose it in the cards ‘Show a dashboard on a wall tablet’, ‘Wake a wall tablet’, ‘Show a message on a wall tablet’ and ‘Show a camera on a wall tablet’. You change the name in the settings of the app on your Homey.');
});

test('without Fully Kiosk: one sentence on how the screen could be dimmed, and no choices for it', async () => {
  const s = await open();
  expect(s.headings()).not.toContain('Scherm');
  expect(s.text()).toContain('Met Fully Kiosk op een Android-tablet kan het dashboard het scherm echt dimmen. Zet daarvoor in Fully onder Advanced Web Settings “Enable JavaScript Interface” aan.');
});

test('that own widgets can reach Fully Kiosk is said only where Fully is, and only once it is known that they can', async () => {
  const WARNING = 'Eigen widgets kunnen op deze tablet bij Fully Kiosk. Vertrouw je een widget niet, zet dan in Fully de JavaScript-koppeling uit.';
  const warned = async (props: Partial<MhWallPanel>): Promise<boolean> => (await open(props)).all('mh-note').some((note) => note.textContent!.trim() === WARNING);
  expect(await warned({ fully: true, frames: 'yes' })).toBe(true);
  // the widgets run there without a rest screen as well
  expect(await warned({ fully: true, frames: 'yes', wall: defaultWall() })).toBe(true);
  expect([await warned({ fully: true, frames: 'unknown' }), await warned({ fully: true, frames: 'no' }), await warned({ fully: false, frames: 'yes' })]).toEqual([false, false, false]);
  // nobody has to say what is known: it is written down
  expect((await open({ fully: true })).panel.frames).toBe(FULLY_IN_FRAMES);
  const en = await open({ t: createTranslate('en'), fully: true, frames: 'yes' });
  expect(en.text()).toContain('Own widgets can reach Fully Kiosk on this tablet. If you do not trust a widget, switch off the JavaScript interface in Fully.');
});

// ----- the photo frame -----

const PHOTOS: Partial<SeenFile>[] = [{ name: 'strand' }, { name: 'zee' }];
const SUMMER = { id: 'a-zomer', name: 'Zomer', photos: ['asset:strand', 'asset:zee'] };
const EMPTY = { id: 'a-winter', name: '', photos: [] };
async function withFrame(props: Partial<MhWallPanel> = {}, way: Parameters<ReturnType<typeof fakeFiles>['say']>[0] = {}) {
  const source = fakeFiles(PHOTOS);
  source.say(way);
  const s = await open({ files: filesContext(source), albums: [SUMMER, EMPTY], mayAlbums: true, ...props });
  const sheet = () => s.all<HTMLElement & { heading: string; subheading: string; back: boolean; panel: HTMLElement }>('mh-sheet')[0]!;
  return {
    ...s, sheet, part: () => s.all<MhAlbumPart>('mh-album-part')[0], put: async (next: Partial<MhWallPanel>) => { Object.assign(s.panel, next); await settle(s.panel); await settle(s.panel); },
    goBack: async () => { sheet().dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true })); await settle(s.panel); await settle(s.panel); },
    say: async (type: string, detail: unknown) => { s.all('mh-album-part')[0]!.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(s.panel); await settle(s.panel); },
  };
}
const CHOSEN: WallHub = { ...emptyWallHub(), album: 'a-zomer' };

test('the photo frame stands with the rest screen, not in kiosk mode and only in a house with files', async () => {
  expect((await withFrame()).headings()).toContain('Fotolijst');
  expect((await withFrame({ wall: defaultWall() })).headings()).not.toContain('Fotolijst');
  expect((await withFrame({ wall: { ...ON, kiosk: true } })).headings()).not.toContain('Fotolijst');
  expect((await withFrame({}, { where: 'none' })).headings()).not.toContain('Fotolijst');
  expect((await open()).headings()).not.toContain('Fotolijst');
});

test('without an album it is the usual rest screen, and there is nothing more to choose', async () => {
  const s = await withFrame();
  expect(s.text()).toContain('Album Geen, het gewone rustbeeld');
  expect([s.named('mh-choice-group', 'Een andere foto elke'), s.named('mh-choice-group', 'Volgorde'), s.named('mh-switch', 'Naam van het album tonen')]).toEqual([undefined, undefined, undefined]);
  await s.press('Album kiezen');
  const list = s.named('mh-radio-list', 'Album')!;
  expect([list.value, list.options.map(({ label }) => label)]).toEqual(['none', ['Geen, het gewone rustbeeld', 'Zomer', 'Nieuw album']]);
  s.change(list, { value: 'a-zomer' });
  expect(s.changes).toEqual([{ hub: CHOSEN }]);
});

test('an album belongs to this Homey, how it is shown to this tablet', async () => {
  const s = await withFrame({ hub: CHOSEN });
  expect(s.text()).toContain('Album Zomer');
  const every = s.named('mh-choice-group', 'Een andere foto elke')!;
  const order = s.named('mh-choice-group', 'Volgorde')!;
  const name = s.named('mh-switch', 'Naam van het album tonen')!;
  expect([every.value, every.options.map(({ label }) => label), order.value, order.options.map(({ label }) => label), name.checked])
    .toEqual(['5', ['1 min', '5 min', '15 min', '60 min'], 'shuffle', ['Door elkaar', 'Op volgorde'], true]);
  s.change(every, { value: '15' });
  s.change(order, { value: 'order' });
  s.change(name, { checked: false });
  expect(s.changes).toEqual([{ wall: { ...ON, frame: { ...defaultFrame(), every: 15 } } }, { wall: { ...ON, frame: { ...defaultFrame(), order: 'order' } } }, { wall: { ...ON, frame: { ...defaultFrame(), name: false } } }]);
  await s.press('Album kiezen');
  s.change(s.named('mh-radio-list', 'Album')!, { value: 'none' });
  expect(s.changes.at(-1)).toEqual({ hub: emptyWallHub() });
  expect(s.changes.at(-1)!.hub).not.toHaveProperty('album');
});

test('what was chosen before stays with the next choice', async () => {
  const s = await withFrame({ hub: CHOSEN, wall: { ...ON, frame: { every: 60, order: 'order', name: false } } });
  s.change(s.named('mh-switch', 'Naam van het album tonen')!, { checked: true });
  expect(s.changes).toEqual([{ wall: { ...ON, frame: { every: 60, order: 'order', name: true } } }]);
});

test('an album that is gone counts as none, and an empty one says so', async () => {
  const gone = await withFrame({ hub: { ...emptyWallHub(), album: 'a-weg' } });
  expect(gone.text()).toContain('Album Geen, het gewone rustbeeld');
  expect(gone.named('mh-choice-group', 'Volgorde')).toBeUndefined();
  const empty = await withFrame({ hub: { ...emptyWallHub(), album: 'a-winter' } });
  expect(empty.text()).toContain('Album Nieuw album');
  expect(empty.text()).toContain('Dit album is leeg.');
  expect((await withFrame({ hub: CHOSEN })).text()).not.toContain('Dit album is leeg.');
});

test('a device that only uses the dashboard chooses an album, and does not see the list', async () => {
  const s = await withFrame({ mayAlbums: false });
  expect(s.button('Album kiezen')).toBeDefined();
  expect(s.button('Albums bekijken')).toBeUndefined();
  const arranges = await withFrame();
  await arranges.press('Albums bekijken');
  expect(arranges.part()).toBeDefined();
  await arranges.put({ mayAlbums: false });
  expect([arranges.part(), arranges.sheet().back, arranges.headings().includes('Fotolijst')]).toEqual([undefined, false, true]);
});

test('the albums are a second page of the window and adding photos a third; back goes one at a time', async () => {
  const s = await withFrame();
  await s.press('Albums bekijken');
  expect([s.sheet().heading, s.sheet().subheading, s.sheet().back, s.headings()]).toEqual(['Albums', 'Voor dit huis; elke wandtablet kiest er zelf een.', true, []]);
  expect([s.part()!.albums, s.part()!.adding]).toEqual([[SUMMER, EMPTY], null]);
  await s.say('add-photos', { id: 'a-zomer' });
  expect([s.sheet().heading, s.sheet().subheading, s.part()!.adding]).toEqual(['Foto’s toevoegen', 'Zomer', 'a-zomer']);
  await s.goBack();
  expect([s.sheet().heading, s.part()!.adding]).toEqual(['Albums', null]);
  await s.goBack();
  expect([s.sheet().back, s.part(), s.headings().includes('Fotolijst')]).toEqual([false, undefined, true]);
  // closed and opened again it starts at the front
  await s.press('Albums bekijken');
  await s.put({ open: false });
  await s.put({ open: true });
  expect(s.part()).toBeUndefined();
});

test('while its page is open the album can go: then the list is there again', async () => {
  const s = await withFrame();
  await s.press('Albums bekijken');
  await s.say('add-photos', { id: 'a-zomer' });
  await s.put({ albums: [EMPTY] });
  expect([s.sheet().heading, s.sheet().subheading]).toEqual(['Albums', 'Voor dit huis; elke wandtablet kiest er zelf een.']);
});

test('what the albums report comes from the window itself, also once their page is gone', async () => {
  const s = await withFrame();
  const heard = [record(s.panel, 'set-album'), record(s.panel, 'remove-album'), record(s.panel, 'open-files')];
  await s.press('Albums bekijken');
  await s.say('set-album', { album: SUMMER, out: true });
  await s.say('remove-album', { id: 'a-zomer' });
  await s.say('open-files', { start: 'tidy' });
  expect(heard).toEqual([[{ album: SUMMER, out: true }], [{ id: 'a-zomer' }], [{ start: 'tidy' }]]);
  const part = s.part()!;
  await s.put({ open: false });
  expect(part.isConnected).toBe(false);
  part.dispatchEvent(new CustomEvent('set-album', { detail: { album: EMPTY }, bubbles: true, composed: true }));
  expect(heard[0]).toHaveLength(2);
});

/** Photos are being added to the winter album, and what the window reports is done to a layout as the app does. */
async function whileAdding(...files: File[]) {
  const source = fakeFiles(PHOTOS);
  const s = await withFrame({ files: filesContext(source) });
  let layout = { ...defaultHubLayout(), albums: [SUMMER, EMPTY] as Album[] };
  const edit = async (next: typeof layout): Promise<void> => { layout = next; await s.put({ albums: next.albums }); };
  s.panel.addEventListener('set-album', (event) => { void edit(applyEdit(layout, { type: 'set-album', album: (event as CustomEvent<SetAlbumDetail>).detail.album }) as typeof layout); });
  await s.press('Albums bekijken');
  await s.say('add-photos', { id: 'a-winter' });
  const adding = deepAll(s.part()!, 'mh-files-adding')[0] as MhFilesAdding;
  const slow = slowly(source, stops);
  slow.begin(adding, ...files);
  return {
    ...s, adding, source, through: slow.through, done: async () => { await slow.done(adding); await s.put({}); },
    rename: (name: string) => edit(applyEdit(layout, { type: 'set-album', album: { id: 'a-winter', name, photos: ['asset:zee'] } }) as typeof layout),
    throwAway: () => edit(applyEdit(layout, { type: 'remove-album', id: 'a-winter' }) as typeof layout), winter: () => layout.albums.find(({ id }) => id === 'a-winter'),
  };
}

test('photos that are being added go on on every other page of the window, and only there', async () => {
  const s = await whileAdding(photo('een.jpg'), photo('twee.jpg', 1100), photo('drie.jpg', 1200));
  await s.through(1);
  await s.goBack();
  await s.goBack();
  expect([s.sheet().back, s.headings().includes('Fotolijst'), s.part()!.hidden]).toEqual([false, true, true]);
  // whether there is a rest screen is of this tablet, the album of the house
  await s.put({ wall: defaultWall() });
  await s.through(2);
  await s.done();
  expect(s.winter()!.photos).toEqual(['asset:een', 'asset:twee', 'asset:drie']);
  expect(s.part()).toBeUndefined();
  await s.put({ wall: ON });
  await s.press('Albums bekijken');
  expect(s.part()!.hidden).toBe(false);
});

test('with the window closed only the one that was under way is still kept', async () => {
  const s = await whileAdding(photo('een.jpg'), photo('twee.jpg', 1100));
  await s.goBack();
  await s.goBack();
  await s.put({ open: false });
  expect(s.part()).toBeUndefined();
  await s.through(1);
  await s.done();
  expect(s.winter()!.photos).toEqual(['asset:een']);
});

test('one that comes in after the window closed changes nothing else of its album', async () => {
  const s = await whileAdding(photo('laat.jpg'));
  await s.put({ open: false });
  await s.rename('Winter 2026');
  await s.through(1);
  await s.done();
  expect(s.winter()).toEqual({ id: 'a-winter', name: 'Winter 2026', photos: ['asset:zee', 'asset:laat'] });
});

test('one that comes in after its album was thrown away does not bring that back', async () => {
  const s = await whileAdding(photo('laat.jpg'));
  await s.put({ open: false });
  await s.throwAway();
  await s.through(1);
  await s.done();
  expect([s.winter(), s.source.view().files.map(({ name }) => name)]).toEqual([undefined, ['strand', 'zee', 'laat']]);
});

test('the frame and its albums are there in English too', async () => {
  const t = createTranslate('en');
  const s = await withFrame({ t, hub: CHOSEN });
  expect(s.headings()).toContain(t('frame.title'));
  expect(s.text()).toContain(t('frame.help'));
  expect(s.named('mh-choice-group', t('frame.order'))!.options.map(({ label }) => label)).toEqual([t('frame.shuffle'), t('frame.inOrder')]);
});

test('on every page the focus stays in the window, so that Escape and Tab keep working, and back it is on the button that led there', async () => {
  const s = await withFrame();
  const calm = async () => { for (let turn = 0; turn < 12; turn += 1) { await Promise.resolve(); await settle(s.panel); } };
  const active = () => { let at = document.activeElement; while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement; return at!; };
  const host = () => (active().getRootNode() as ShadowRoot).host;
  const inPart = (selector: string) => s.part()!.shadowRoot!.querySelector<HTMLElement>(selector)!;
  s.button('Albums bekijken')!.focus();
  s.button('Albums bekijken')!.click();
  await calm();
  expect(active()).toBe(s.sheet().panel);
  inPart('mh-fold-row').dispatchEvent(new CustomEvent('toggle', { detail: { open: true } }));
  await calm();
  inPart('.add').focus();
  inPart('.add').click();
  await calm();
  expect(s.part()!.adding).toBe('a-zomer');
  expect(active()).toBe(s.sheet().panel);
  await s.goBack();
  await calm();
  expect(host()).toBe(inPart('.add'));
  await s.goBack();
  await calm();
  expect(host()).toBe(s.button('Albums bekijken'));
});
