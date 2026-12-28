// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/panels/wall-panel';
import type { MhWallPanel } from '../../../src/ui/panels/wall-panel';
import { createTranslate } from '../../../src/i18n';
import { defaultWall, emptyWallHub, type WallHub, type WallSettings } from '../../../src/wall/settings';
import { mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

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
