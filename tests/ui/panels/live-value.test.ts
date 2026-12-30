// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Device } from '../../../src/homey/types';
import { createTranslate, t } from '../../../src/i18n';
import { liveBytes } from '../../../src/theme/live-doc';
import { checkLiveValue, LIVE_LIMITS, mayFollow, SKY_FILLED, type LiveTheme, type LiveValue } from '../../../src/theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import type { SkyStand } from '../../../src/theme/sky';
import { lampStand, lampValue, liveStep, type LampStand } from '../../../src/theme/live';
import { computeLook, styleOf } from '../../../src/theme/styles';
import { CATALOGUE } from '../../../src/theme/values/catalogue';
import type { Slots } from '../../../src/value-text/types';
import { createHouseFacts } from '../../../src/ui/app/live-house';
import { livePlan } from '../../../src/ui/app/live-plan';
import type { ChoiceBase } from '../../../src/ui/parts/choice-group';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import '../../../src/ui/panels/all-values';
import type { MhAllValues, ValuesPreview, ValuesSave } from '../../../src/ui/panels/all-values';
import type { FollowHouse, MhLiveValue } from '../../../src/ui/panels/live-value';
import { swatchOf } from '../../../src/ui/panels/value-colour';
import type { Weather } from '../../../src/widgets/weather';
import { cap, device } from '../../helpers/build';
import { deepAll } from '../../helpers/deep';
import { page } from '../../helpers/live-page';
import { key, mount, record, settle } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { buttonIn, offered, pickDevice, textHouse, words } from '../../helpers/text-house';

afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const coloured = (id: string, name: string, hue: number, more: Partial<Device> = {}): Device => device({
  id, name, deviceClass: 'light', ...more,
  caps: [cap('onoff', { type: 'boolean', value: true }), cap('light_hue', { value: hue }), cap('light_saturation', { value: 1 }), cap('dim', { value: 0.4 })],
});
const MOOD = coloured('mood', 'Sfeerlamp', 0.08);
const STRIP = coloured('strip', 'Ledstrip', 0.75);
const NIGHT: SkyStand = { from: 'night', to: 'night', share: 0 };
const THEME: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-draft00000001', name: 'Mijn thema', values: {} };
const GREEN = '#3b6939';
const SKY: LiveValue = { source: 'sky', colours: { night: '#0b1d45', day: '#9fcbee' } };

interface Given { live?: LiveTheme; slots?: Slots; file?: ThemeFile; devices?: Device[]; sky?: SkyStand | null; weather?: Weather | null; south?: boolean; bySun?: boolean; room?: number; still?: FollowHouse['still']; props?: Partial<MhAllValues> }

/** "Alle waarden" of a house with two lamps with colours, one without, and a few sensors, with one colour opened. */
async function editor({ live, slots = {}, file = THEME, devices = [MOOD, STRIP], sky = NIGHT, weather = null, south = false, bySun = false, room, still, props = {} }: Given = {}, open: string | null = 'page-bg') {
  const house = textHouse(devices);
  const given: FollowHouse = { ctx: house.ctx, live, slots, sky, weather, south, bySun, room, still };
  const panel = await mount<MhAllValues>('mh-all-values', { file, seed: GREEN, mode: 'light', house: given, ...props });
  const root = panel.shadowRoot!;
  const previews = record<ValuesPreview>(panel, 'values-preview');
  const part = () => root.querySelector<MhLiveValue>('mh-live-value')!;
  const shadow = () => part().shadowRoot!;
  const flush = async () => { for (let i = 0; i < 6; i += 1) { await settle(panel); if (part()) await settle(part()); } };
  const row = (name: string) => [...root.querySelectorAll<HTMLElement>('li.row')].find((one) => (one.querySelector('code') ?? one.querySelector('.label span'))?.textContent === name)!;
  const search = async (name: string) => { panel.query = name; await flush(); };
  const openRow = async (name: string) => { await search(name); if (!row(name)) throw new Error(`no row ${name}`); if (panel.picking !== name) row(name).querySelector<HTMLElement>('.swatch')!.click(); await flush(); };
  const choice = () => shadow().querySelector<ChoiceBase>('mh-choice-group')!;
  const click = async (element: Element | null | undefined) => { (element as HTMLElement).click(); await flush(); };
  const type = async (field: Element, value: string) => { field.dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true })); await flush(); };
  const moment = (name: string) => shadow().querySelector<HTMLElement>(`[data-moment="${name}"]`)!;
  if (open) await openRow(open);
  return {
    ...house, panel, root, previews, part, shadow, flush, row, search, openRow, choice, click, type, moment,
    /** What the theme follows and its places, as the try-out has them now. */
    now: () => previews.at(-1)!.live, places: () => { const saves = record<ValuesSave>(panel, 'look-save'); buttonIn(root, 'Bewaren als mijn thema').click(); return saves[0]!.slots; },
    set: async (value: string) => { choice().dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true })); await flush(); },
    source: (name: string) => click(shadow().querySelector(`[data-source="${name}"]`)),
    moments: () => [...shadow().querySelectorAll<HTMLElement>('[data-moment]')],
    try: (name: string) => click(moment(name).querySelector('.try')),
    layer: async (value: string) => { [...root.querySelectorAll('mh-choice-group')].find((group) => group.getAttribute('label') === 'Je verandert')!.dispatchEvent(new CustomEvent('change', { detail: { value }, bubbles: true, composed: true })); await flush(); },
    field: (label: string) => [...shadow().querySelectorAll('mh-text-field')].find((one) => one.label.startsWith(label))!,
    undo: () => click(root.querySelector('.undo')), redo: () => click([...root.querySelectorAll('mh-button')].find((one) => one.label === 'Opnieuw')),
  };
}
const colourOf = (element: Element): string => element.querySelector<HTMLElement>('i[data-colour]')!.dataset['colour']!;
const focused = (): string => deepActiveElement()?.getAttribute('aria-label') || words(deepActiveElement());

describe('fixed, or following the house', () => {
  test('the choice stands above every colour that may follow, and nowhere else, also with the rest shown', async () => {
    const e = await editor({}, null);
    e.panel.rest = true;
    const colours = CATALOGUE.filter(({ kind }) => kind.kind === 'colour').map(({ name }) => name);
    const asked: string[] = [];
    for (const name of [...colours.filter((one) => /^(page|tile|flow|banner)-/.test(one)), 'c-primary']) {
      await e.openRow(name);
      if (e.part()) asked.push(name);
      expect(e.row(name).querySelector('.picker'), name).toBeTruthy();
      expect(e.part() !== null, name).toBe(mayFollow(name));
    }
    expect(asked).toEqual(expect.arrayContaining(['page-bg', 'tile-bg', 'c-primary']));
    expect(asked.filter((name) => ['tile-alert-bg', 'tile-warn-bg', 'banner-bg'].includes(name))).toEqual([]);
  });

  test('without a house that can be followed the window is what it was, whatever the theme follows', async () => {
    const plain = async (props: Record<string, unknown>) => {
      const panel = await mount<MhAllValues>('mh-all-values', { file: THEME, seed: GREEN, mode: 'light', ...props });
      const previews = record(panel, 'values-preview');
      const saves = record(panel, 'look-save');
      panel.picking = 'c-primary';
      await settle(panel);
      const drawn = structure(panel);
      panel.shadowRoot!.querySelector('mh-text-field[help]')!.dispatchEvent(new CustomEvent('input', { detail: { value: '#112233' }, bubbles: true, composed: true }));
      await settle(panel);
      buttonIn(panel.shadowRoot!, 'Bewaren als mijn thema').click();
      return { drawn, previews, saves };
    };
    const { drawn, previews, saves } = await plain({});
    expect(await plain({ house: undefined })).toEqual({ drawn, previews, saves });
    expect(drawn).not.toMatch(/mh-live-value|volgt/i);
    expect([Object.keys(previews[0] as object), Object.keys(saves[0] as object)]).toEqual([['file', 'cssFrom'], ['file', 'poor', 'cssFrom', 'takenIn']]);
  });

  test('it begins fixed, with the picker there was; following begins with the sky, filled as for the base colour, and each moment without a colour has the fixed one', async () => {
    const e = await editor();
    expect([e.choice().value, e.choice().options.map(({ label }) => label)]).toEqual(['fixed', ['Vast', 'Volgt het huis']]);
    expect([e.part().querySelector('.picker .roles') !== null, e.shadow().querySelector('slot') !== null, e.moments()]).toEqual([true, true, []]);
    await e.set('follows');
    expect(e.now()).toEqual({ both: { 'page-bg': SKY_FILLED } });
    expect(e.shadow().querySelector('slot')).toBeNull();
    expect(e.moments().map((one) => [words(one.querySelector('.name')), words(one.querySelector('.value'))])).toEqual([['Nacht', '#2b4c8c'], ['Ochtend', '#e08a4f'], ['Dag', 'var(--c-surface-container)'], ['Avond', '#a4588c']]);
    await e.source('weather');
    expect(e.now()).toEqual({ both: { 'page-bg': { source: 'weather', colours: {} } } });
    expect(e.moments().map((one) => words(one.querySelector('.name')))).toEqual(['Zon', 'Half bewolkt', 'Bewolkt', 'Regen', 'Sneeuw', 'Onweer', 'Mist']);
    expect(new Set(e.moments().map((one) => words(one.querySelector('.value'))))).toEqual(new Set(['var(--c-surface-container)']));
    await e.source('season');
    expect(e.moments().map((one) => words(one.querySelector('.name')))).toEqual(['Lente', 'Zomer', 'Herfst', 'Winter']);
    // back to a source that had colours: they are still there
    await e.source('sky');
    expect(e.now()!.both!['page-bg']).toEqual(SKY_FILLED);
  });

  test('back to fixed keeps the fixed value, and following again has the colours it had', async () => {
    const e = await editor({ file: { ...THEME, values: { both: { 'page-bg': '#eef4ea' } } }, live: { both: { 'page-bg': SKY } } });
    expect(e.choice().value).toBe('follows');
    await e.set('fixed');
    expect([e.now(), e.previews.at(-1)!.file.values]).toEqual([undefined, { both: { 'page-bg': '#eef4ea' } }]);
    expect([e.choice().value, words(e.row('page-bg').querySelector('.value'))]).toEqual(['fixed', '#eef4ea']);
    await e.set('follows');
    expect(e.now()).toEqual({ both: { 'page-bg': SKY } });
  });

  test('light alone goes along with both until something is chosen there; fixed there is a value of light alone', async () => {
    const e = await editor({ live: { both: { 'page-bg': SKY } } });
    await e.layer('light');
    expect([e.choice().value, e.moments().length]).toEqual(['follows', 4]);
    await e.source('weather');
    expect(e.now()).toEqual({ both: { 'page-bg': SKY }, light: { 'page-bg': { source: 'weather', colours: {} } } });
    await e.undo();
    await e.set('fixed');
    expect([e.now(), e.previews.at(-1)!.file.values]).toEqual([{ both: { 'page-bg': SKY } }, { light: { 'page-bg': 'var(--c-surface-container)' } }]);
    expect(e.choice().value).toBe('fixed');
  });

  test('the 25th cannot be chosen, and it says why; one that follows already can still change', async () => {
    const names = CATALOGUE.map(({ name }) => name).filter((name) => mayFollow(name) && !['page-bg', 'tile-bg'].includes(name)).slice(0, LIVE_LIMITS.values - 2);
    const full: LiveTheme = { seed: SKY_FILLED, both: { ...Object.fromEntries(names.map((name) => [name, { source: 'season', colours: {} } as LiveValue])), 'tile-bg': SKY } };
    const e = await editor({ live: full });
    expect(e.choice().options.map(({ disabled }) => disabled === true)).toEqual([false, true]);
    expect(words(e.shadow().querySelector('.full'))).toBe('Een thema kan 24 levende waarden hebben; maak er eerst een vast.');
    await e.openRow('tile-bg');
    expect(e.choice().options.some(({ disabled }) => disabled)).toBe(false);
    await e.set('fixed');
    await e.openRow('page-bg');
    expect([e.choice().options.some(({ disabled }) => disabled), e.shadow().querySelector('.full')]).toEqual([false, null]);
  });

  test('where all themes together have no room left it cannot be chosen either', async () => {
    const e = await editor({ room: liveBytes({ themes: { [THEME.id]: { both: { 'page-bg': SKY_FILLED } } } }) - 1 });
    expect(e.choice().options.map(({ disabled }) => disabled === true)).toEqual([false, true]);
    expect(words(e.shadow().querySelector('.full'))).toBe('Hier is geen ruimte meer voor een levende waarde.');
  });
});

describe('a colour for a moment', () => {
  test('changing one opens the picker of a fixed colour, with the same check', async () => {
    const e = await editor({ live: { both: { 'page-bg': SKY } } });
    const change = () => e.moment('night').querySelector<HTMLElement>('.change')!;
    expect([change().getAttribute('aria-label'), change().getAttribute('aria-expanded')]).toEqual(['Wijzigen: Nacht', 'false']);
    await e.click(change());
    expect([change().getAttribute('aria-expanded'), e.moment('night').querySelectorAll('.role').length, e.shadow().querySelectorAll('.picker').length]).toEqual(['true', expect.any(Number), 1]);
    const inPicker = (label: string) => [...e.moment('night').querySelectorAll('mh-text-field, mh-slider')].find((one) => (one as unknown as { label: string }).label.includes(label))!;
    await e.type(inPicker('Kleurcode'), 'rood');
    expect(e.previews).toEqual([]);
    await e.type(inPicker('Kleurcode'), '#101820');
    expect(e.now()!.both!['page-bg']).toEqual({ source: 'sky', colours: { night: '#101820', day: '#9fcbee' } });
    await e.type(inPicker('Kleurcode'), '#101821');
    // typing in one field is one step
    await e.undo();
    expect(e.now()!.both!['page-bg']).toEqual(SKY);
    expect((inPicker('Kleurcode') as HTMLElement & { value: string }).value).toBe('#0b1d45');
    const role = [...e.moment('night').querySelectorAll<HTMLElement>('.role')].find((one) => words(one) === 'primair vlak')!;
    await e.click(role);
    expect(e.now()!.both!['page-bg']!.colours['night']).toBe('var(--c-primary-container)');
    expect(checkLiveValue('page-bg', 'var(--c-primary-container)')).toBe('var(--c-primary-container)');
    // and back to the fixed one
    await e.click(buttonIn(e.moment('night'), 'Terug: Nacht'));
    expect(e.now()!.both!['page-bg']!.colours).toEqual({ day: '#9fcbee' });
    expect(focused()).toBe('Wijzigen: Nacht');
  });

  test('of a colour role only a colour of its own', async () => {
    const e = await editor({ live: { both: { 'c-primary': SKY } } }, 'c-primary');
    await e.click(e.moment('night').querySelector('.change'));
    expect([e.moment('night').querySelector('.picker') !== null, e.moment('night').querySelector('.role')]).toEqual([true, null]);
  });

  test('one that does not read says so at once, too dark or too light, and in which of light and dark', async () => {
    const e = await editor({ live: { both: { 'page-bg': SKY } } });
    const said = () => e.moments().flatMap((one) => [...one.querySelectorAll('.poor')].map(words));
    expect(said()).toEqual([
      'Licht: Nacht is te donker voor de tekst; kies Licht of donker: met de zon, of een lichtere kleur.', 'Donker: Dag is te licht voor de tekst; kies een donkerder kleur.',
    ]);
    // of light alone there is nothing to tell apart
    await e.layer('light');
    expect(said()).toEqual(['Nacht is te donker voor de tekst; kies Licht of donker: met de zon, of een lichtere kleur.']);
    await e.layer('dark');
    expect(said()).toEqual(['Dag is te licht voor de tekst; kies een donkerder kleur.']);
    e.panel.house = { ...e.panel.house!, bySun: true };
    await e.layer('both');
    expect(said()).toEqual([]);
  });

  test('to go with the sun is only advised where that helps: for a night in light, and not for an evening, the weather, a season or a number', async () => {
    const said = async (value: LiveValue, props: Partial<MhAllValues> = {}, bySun = false) => {
      const e = await editor({ live: { light: { 'page-bg': value } }, bySun, props: { layer: 'light', ...props } });
      return e.moments().flatMap((one) => [...one.querySelectorAll('.poor')].map(words));
    };
    const [sun, lighter] = ['te donker voor de tekst; kies Licht of donker: met de zon, of een lichtere kleur.', 'te donker voor de tekst; kies een lichtere kleur.'];
    const dark = '#0b1d45';
    expect(await said({ source: 'sky', colours: { night: dark, evening: dark } })).toEqual([`Nacht is ${sun}`, `Avond is ${lighter}`]);
    expect(await said({ source: 'sky', colours: { night: dark, evening: dark } }, {}, true)).toEqual([`Avond is ${lighter}`]);
    expect(await said({ source: 'weather', colours: { rain: dark } })).toEqual([`Regen is ${lighter}`]);
    expect(await said({ source: 'season', colours: { winter: dark } })).toEqual([`Winter is ${lighter}`]);
    expect(await said({ source: 'value', colours: { low: dark }, prop: 'net', from: 0, to: 10 })).toEqual([`Laag is ${lighter}`]);
    expect(await said({ source: 'weather', colours: { rain: dark } }, { t: createTranslate('en') })).toEqual(['Rain is too dark for the text; choose a lighter colour.']);
  });

  test('what goes on now, and that alarm colours never go along', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 10, 12) });
    const note = (e: Awaited<ReturnType<typeof editor>>) => words(e.shadow().querySelector('mh-note'));
    const never = 'Alarmkleuren volgen nooit mee; wordt tekst slecht leesbaar, dan houdt het dashboard de vaste kleur.';
    const now = (moment: string) => `Nu: ${moment}. ‘Proef’ toont een moment zolang dit venster open is. ${never}`;
    const none = `Nu niets om te volgen: de vaste waarde geldt. ${never}`;
    const by = (value: LiveValue): LiveTheme => ({ both: { 'page-bg': value } });
    expect(note(await editor({ live: by(SKY) }))).toBe(now('nacht'));
    expect(note(await editor({ live: by(SKY), sky: { from: 'morning', to: 'day', share: 6 / 9 } }))).toBe(now('dag'));
    expect(note(await editor({ live: by(SKY), sky: null }))).toBe(none);
    expect(note(await editor({ live: by({ source: 'weather', colours: {} }) }))).toBe(none);
    const rain = { at: Date.now(), icon: 'rainy', known: true } as Weather;
    expect(note(await editor({ live: by({ source: 'weather', colours: {} }), weather: rain }))).toBe(now('regen'));
    expect(note(await editor({ live: by({ source: 'season', colours: {} }) }))).toBe(now('zomer'));
    expect(note(await editor({ live: by({ source: 'season', colours: {} }), south: true }))).toBe(now('winter'));
  });
});

describe('trying one moment', () => {
  test('it is shown on the dashboard for as long as it is pressed, and a screen reader hears it once', async () => {
    const e = await editor({ live: { both: { 'page-bg': SKY } } });
    const pressed = () => e.moments().map((one) => one.querySelector('.try')!.getAttribute('aria-pressed'));
    expect([pressed(), e.moment('night').querySelector('.try')!.getAttribute('aria-label')]).toEqual([['false', 'false', 'false', 'false'], 'Proef: Nacht']);
    await e.try('night');
    expect(e.previews.at(-1)).toMatchObject({ live: { both: { 'page-bg': SKY } }, trial: { layer: 'both', name: 'page-bg', moment: 'night' } });
    expect([pressed(), words(e.shadow().querySelector('p.unseen'))]).toEqual([['true', 'false', 'false', 'false'], 'Je ziet nu nacht.']);
    await e.try('day');
    expect([e.previews.at(-1)!.trial!.moment, pressed()]).toEqual(['day', ['false', 'false', 'true', 'false']]);
    await e.try('day');
    expect([e.previews.at(-1)!.trial, pressed(), words(e.shadow().querySelector('p.unseen'))]).toEqual([null, ['false', 'false', 'false', 'false'], '']);
  });

  test('it goes on while its colour changes, and ends with what it was of', async () => {
    const e = await editor({ live: { both: { 'page-bg': SKY } } });
    await e.try('night');
    await e.click(e.moment('night').querySelector('.change'));
    await e.type([...e.moment('night').querySelectorAll('mh-text-field')][0]!, '#101820');
    expect(e.previews.at(-1)).toMatchObject({ live: { both: { 'page-bg': { colours: { night: '#101820' } } } }, trial: { moment: 'night' } });
    await e.source('season');
    expect(e.previews.at(-1)!.trial).toBeNull();
    await e.source('sky');
    await e.try('night');
    await e.set('fixed');
    expect(e.previews.at(-1)!.trial).toBeNull();
  });

  test('where the value does not count now there is nothing to try, and it says so', async () => {
    const e = await editor({ live: { dark: { 'page-bg': SKY } } });
    await e.layer('dark');
    expect(e.moments().map((one) => one.querySelector('.try')!.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true', 'true']);
    expect(words(e.shadow().querySelector('.nowhere'))).toBe('Dit scherm staat nu op licht; daar geldt deze waarde niet, dus een proef is er niet te zien.');
    await e.try('night');
    expect(e.previews).toEqual([]);
  });

  test('on a device where nothing follows anything it says that, and there is nothing to try', async () => {
    const e = await editor({ live: { both: { 'page-bg': SKY } }, still: 'follow.off' });
    expect(words(e.shadow().querySelector('.nowhere'))).toBe('Levende kleuren staan op dit apparaat uit: hier geldt de vaste kleur.');
    await e.try('night');
    expect([e.previews, e.moment('night').querySelector('.try')!.getAttribute('aria-describedby')]).toEqual([[], 'nowhere']);
    // what it follows can still be changed, for the other devices
    await e.source('season');
    expect(e.now()!.both!['page-bg']!.source).toBe('season');
  });

  test('on the page: the one moment of all that goes by its source, all else fixed, and nothing after the window is closed', async () => {
    const live: LiveTheme = { both: { 'page-bg': { source: 'season', colours: { winter: '#dfe8f4' } }, 'tile-bg': { source: 'season', colours: { winter: '#fdf6e3' } }, 'section-bg': { source: 'weather', colours: { rain: '#e8eef6' } } } };
    const e = await editor({ live });
    const on = page('12:00', { house: {} });
    const facts = (preview: ValuesPreview | null) => livePlan({
      safe: false, contrast: false, off: false, night: false, pairing: false, changing: preview !== null, trying: preview !== null, calm: false, photos: [], dark: false, device: null, slots: {},
      chosen: { file: preview?.file ?? THEME, seedFrom: 'house', seedChosen: true } as never, live: undefined,
      style: styleOf(preview?.file ?? THEME), settings: { seed: GREEN, mode: 'light', density: 'comfortable' }, ...(preview ? { draft: preview.live } : {}),
    });
    const show = (preview: ValuesPreview | null) => { on.live.plan(facts(preview)); on.live.trial(preview?.trial ?? null); return on.live.shown()?.tokens; };
    await e.try('summer');
    expect(show(e.previews.at(-1)!)).toBeUndefined();
    await e.try('winter');
    const shown = show(e.previews.at(-1)!)!;
    expect([shown['--page-bg'], shown['--tile-bg'], shown['--section-bg']]).toEqual(['#dfe8f4', '#fdf6e3', expect.not.stringContaining('#e8eef6')]);
    expect(show(null)).toBeUndefined();
    on.live.stop();
  });

  test('keeping the theme says what it follows and its places; the try-out is not kept', async () => {
    const e = await editor({ live: { seed: SKY_FILLED, both: { 'page-bg': SKY } }, slots: { rail: { deviceId: 'out' } } });
    const saves = record<ValuesSave>(e.panel, 'look-save');
    await e.try('night');
    buttonIn(e.root, 'Bewaren als mijn thema').click();
    expect(saves[0]).toMatchObject({ live: { seed: SKY_FILLED, both: { 'page-bg': SKY } }, slots: { rail: { deviceId: 'out' } } });
    expect(Object.keys(saves[0]!)).not.toContain('trial');
    await e.set('fixed');
    buttonIn(e.root, 'Bewaren als mijn thema').click();
    expect(saves[1]!.live).toEqual({ seed: SKY_FILLED });
    // nothing at all is said as well, or the theme it began with would still count
    const none = await editor({ live: { both: { 'page-bg': SKY } } });
    const saved = record<ValuesSave>(none.panel, 'look-save');
    await none.set('fixed');
    buttonIn(none.root, 'Bewaren als mijn thema').click();
    expect(saved[0]!.live).toBeNull();
  });
});

describe('a light', () => {
  test('it is chosen from those with colours; its place has its name, and the light itself stays with the house', async () => {
    const e = await editor();
    await e.set('follows');
    await e.source('lamp');
    // nothing follows it until one is chosen
    expect([e.now()!.both!['page-bg']!.source, words(e.shadow().querySelector('.head')), e.shadow().querySelector('[data-source="lamp"]')!.getAttribute('aria-pressed')]).toEqual(['sky', 'Welke lamp', 'true']);
    expect(offered(e.shadow()).sort()).toEqual(['Ledstrip', 'Sfeerlamp']);
    await pickDevice(e.shadow(), 'mood', 'light_hue');
    await e.flush();
    expect(e.now()).toEqual({ both: { 'page-bg': { source: 'lamp', colours: {}, slot: 'sfeerlamp' } } });
    expect(JSON.stringify(e.previews.at(-1)!.file)).not.toContain('mood');
    expect(words(e.shadow().querySelector('.what .label'))).toBe('Sfeerlamp Nu oranje. Uit of wit licht: de vaste waarde.');
    expect([e.moments(), focused()]).toEqual([[], 'Sfeerlamp wijzigen']);
    expect(e.places()).toEqual({ sfeerlamp: { deviceId: 'mood' } });
  });

  test('the dashboard is told which light it is, and the swatch has the colour that a tile gets of it', async () => {
    const red = coloured('red', 'Rode lamp', 0);
    for (const [name, lamp] of [['tile-on-bg', red], ['tile-on-bg', MOOD], ['tile-on-bg', STRIP]] as const) for (const mode of ['light', 'dark'] as const) {
      const e = await editor({ devices: [lamp], props: { mode } }, name);
      await e.set('follows');
      await e.source('lamp');
      await pickDevice(e.shadow(), lamp.id, 'light_hue');
      await e.flush();
      const { live, slots } = e.previews.at(-1)!;
      expect(slots).toEqual({ [live!.both![name]!.slot!]: { deviceId: lamp.id } });
      const stand = lampStand(lamp) as LampStand;
      const look = { style: styleOf(THEME), settings: { seed: GREEN, mode, density: 'comfortable' }, dark: false } as const;
      const fixed = computeLook(look.style, look.settings, false);
      const { tokens } = liveStep({ ...look, live: { values: { [name]: lampValue(name, stand, fixed) } }, lamp: true })!;
      expect(colourOf(e.row(name)), `${lamp.name} ${mode}`).toBe(swatchOf(`var(--${name})`, tokens));
    }
  });

  test('two values with the same light share a place, and another one gets its own', async () => {
    const e = await editor();
    const lamp = async (name: string, id: string) => {
      await e.openRow(name);
      if (e.choice().value === 'fixed') await e.set('follows');
      if (e.shadow().querySelector('.what')) await e.click(e.shadow().querySelector('.what mh-button'));
      else await e.source('lamp');
      await pickDevice(e.shadow(), id, 'light_hue');
      await e.flush();
    };
    await e.openRow('page-bg');
    await lamp('page-bg', 'mood');
    await lamp('tile-bg', 'mood');
    expect(e.now()!.both!['tile-bg']!.slot).toBe('sfeerlamp');
    await lamp('tile-bg', 'strip');
    expect([e.now()!.both!['page-bg']!.slot, e.now()!.both!['tile-bg']!.slot]).toEqual(['sfeerlamp', 'ledstrip']);
    // a place that nothing goes by any more is gone
    await e.set('fixed');
    expect(e.places()).toEqual({ sfeerlamp: { deviceId: 'mood' } });
  });

  test('a place that waits gets its light; one without colours, one that is gone and one that is off say so', async () => {
    const live: LiveTheme = { both: { 'page-bg': { source: 'lamp', colours: {}, slot: 'ambient' }, 'tile-bg': { source: 'lamp', colours: {}, slot: 'ambient' } } };
    const said = async (deviceId: string | null) => {
      const e = await editor({ live, slots: deviceId === null ? {} : { ambient: { deviceId } }, devices: [MOOD, coloured('white', 'Bureaulamp', 0.1, { available: false })] });
      return words(e.shadow().querySelector('.what .label'));
    };
    expect(await said(null)).toBe('ambient Nog niet gekozen');
    expect(await said('lamp')).toBe('Leeslamp Deze lamp kan geen kleur geven.');
    expect(await said('white')).toBe('Bureaulamp Nu niets om te volgen: de vaste waarde geldt.');
    expect(await said('nowhere')).toContain('Nu niets om te volgen: de vaste waarde geldt.');
    const e = await editor({ live });
    await e.click(buttonIn(e.shadow(), 'Kiezen: ambient'));
    await pickDevice(e.shadow(), 'mood', 'light_hue');
    await e.flush();
    expect([e.now(), e.places()]).toEqual([live, { ambient: { deviceId: 'mood' } }]);
  });

  test('it goes along with the light', async () => {
    const e = await editor({ live: { both: { 'page-bg': { source: 'lamp', colours: {}, slot: 'ambient' } } }, slots: { ambient: { deviceId: 'mood' } } });
    const before = colourOf(e.row('page-bg'));
    e.change('mood', 'light_hue', 0.66);
    await e.flush();
    expect(words(e.shadow().querySelector('.what .label'))).toBe('Sfeerlamp Nu blauw. Uit of wit licht: de vaste waarde.');
    expect(colourOf(e.row('page-bg'))).not.toBe(before);
  });

  test('going back leaves what was followed, with the focus on what asked for it', async () => {
    const e = await editor({ live: { both: { 'page-bg': SKY } } });
    await e.source('lamp');
    const escape = key(e.shadow().querySelector('mh-lamp-picker')!, 'Escape');
    await e.flush();
    expect([escape.defaultPrevented, e.shadow().querySelector('mh-lamp-picker'), e.previews, e.moments().length]).toEqual([true, null, [], 4]);
    expect(focused()).toBe('Een lamp');
  });

  test('where nobody can keep which light that is, nothing asks for one', async () => {
    const bare = async (live?: LiveTheme) => {
      const e = await editor({ live }, null);
      e.panel.house = { ...e.panel.house!, slots: undefined };
      await e.openRow('page-bg');
      if (!live) await e.set('follows');
      return e;
    };
    const sources = (e: Awaited<ReturnType<typeof editor>>) => [...e.shadow().querySelectorAll<HTMLElement>('[data-source]')].map((one) => one.dataset['source']);
    expect(sources(await bare())).toEqual(['sky', 'weather', 'season']);
    const e = await bare({ both: { 'page-bg': { source: 'lamp', colours: {}, slot: 'ambient' } } });
    expect([sources(e), words(e.shadow().querySelector('.what'))]).toEqual([['sky', 'weather', 'season', 'lamp'], 'ambient Nog niet gekozen']);
  });

  test('with as many places as a theme may have, no other is taken, and it says so', async () => {
    const slots: Slots = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`place${i}`, { deviceId: `d${i}` }]));
    const e = await editor({ live: { both: { 'page-bg': SKY } }, slots });
    await e.source('lamp');
    await pickDevice(e.shadow(), 'mood', 'light_hue');
    await e.flush();
    expect([e.previews, words(e.shadow().querySelector('.full'))]).toEqual([[], 'Hooguit 8 apparaten tegelijk. Laat er eerst een los.']);
  });
});

describe('a number of the house', () => {
  const choose = async (e: Awaited<ReturnType<typeof editor>>, deviceId: string, capabilityId: string) => {
    if (e.choice().value === 'fixed') await e.set('follows');
    await e.source('value');
    await pickDevice(e.shadow(), deviceId, capabilityId);
    await e.flush();
  };

  test('the device and the value, with two limits in the unit of the hub and a colour at each', async () => {
    const e = await editor();
    await choose(e, 'out', 'measure_temperature');
    expect(e.now()!.both!['page-bg']).toEqual({ source: 'value', colours: {}, slot: 'buitensensor', prop: 'measure_temperature', from: 0, to: 20 });
    expect(words(e.shadow().querySelector('.what .label'))).toBe('Buitensensor · Temperatuur 11,4 °C');
    expect([e.field('Laag bij').label, e.field('Laag bij').value, e.field('Hoog bij').value]).toEqual(['Laag bij (°C)', '0', '20']);
    expect(e.moments().map((one) => words(one.querySelector('.name')))).toEqual(['Laag', 'Hoog']);
    await e.type(e.field('Laag bij'), '4,5');
    expect(e.now()!.both!['page-bg']).toMatchObject({ from: 4.5, to: 20 });
    // the same limits are no limits, and half a number is none yet
    await e.type(e.field('Hoog bij'), '4,5');
    expect([e.now()!.both!['page-bg']!.to, e.field('Hoog bij').state, e.field('Hoog bij').help]).toEqual([20, 'error', 'Laag en hoog moeten verschillen.']);
    await e.type(e.field('Hoog bij'), '-');
    expect([e.now()!.both!['page-bg']!.to, e.field('Hoog bij').state, e.field('Hoog bij').value]).toEqual([20, 'error', '-']);
    await e.type(e.field('Hoog bij'), '−3');
    expect([e.now()!.both!['page-bg'], e.field('Hoog bij').state]).toEqual([expect.objectContaining({ from: 4.5, to: -3 }), 'idle']);
  });

  test('a limit can be below nothing, so a phone shows a keyboard that has a minus', async () => {
    const e = await editor();
    await choose(e, 'out', 'measure_temperature');
    const keyboards = ['Laag bij', 'Hoog bij'].map((label) => e.field(label).shadowRoot!.querySelector('input')!.getAttribute('inputmode'));
    expect(keyboards).toEqual([null, null]);
  });

  test('a value the hub has from 0 to 1 goes in percent, as the page reads it', async () => {
    const e = await editor();
    await choose(e, 'lamp', 'dim');
    const value = e.now()!.both!['page-bg']!;
    expect([value.prop, value.from, value.to, e.field('Laag bij').label]).toEqual(['dim', 0, 100, 'Laag bij (%)']);
    const { store } = e;
    const facts = createHouseFacts(() => ({ snapshot: store.getSnapshot(), getDevice: (id) => store.getDevice(id), slots: { [value.slot!]: { deviceId: 'lamp' } }, t }));
    expect(facts.read(value.slot!, 'dim')).toBe(80);
  });

  test('only devices with a number are there; the net power only in a house that measures it, and it has no place', async () => {
    const meter = device({ id: 'sun', name: 'Zonnepanelen', deviceClass: 'solarpanel', caps: [cap('measure_power', { title: 'Vermogen', units: 'W', value: 1800 })] });
    const use = device({ id: 'use', name: 'Slimme meter', deviceClass: 'sensor', energy: { cumulative: true, homeBattery: false }, caps: [cap('measure_power', { title: 'Vermogen', units: 'W', value: 443 })] });
    const door = device({ id: 'door', name: 'Voordeur', deviceClass: 'sensor', caps: [cap('alarm_contact', { type: 'boolean', value: false })] });
    const without = await editor({ devices: [door] });
    await without.set('follows');
    await without.source('value');
    expect([offered(without.shadow()).includes('Voordeur'), offered(without.shadow()).includes('Buitensensor'), without.shadow().querySelector('.net')]).toEqual([false, true, null]);
    const e = await editor({ devices: [meter, use] });
    await e.set('follows');
    await e.source('value');
    await e.click(e.shadow().querySelector('.net mh-button'));
    expect(e.now()!.both!['page-bg']).toMatchObject({ source: 'value', prop: 'net', colours: {} });
    expect([Object.keys(e.now()!.both!['page-bg']!).includes('slot'), words(e.shadow().querySelector('.what .label')), e.field('Laag bij').label]).toEqual([false, expect.stringMatching(/^Netto vermogen van het huis .*W$/), 'Laag bij (W)']);
    await e.openRow('page-bg');
    expect(words(e.row('page-bg').querySelector('.value'))).toBe('volgt netto vermogen van het huis');
  });

  test('another value of the same kind keeps the colours', async () => {
    const e = await editor({ live: { both: { 'page-bg': { source: 'value', colours: { low: '#cfe3ff' }, slot: 'buiten', prop: 'measure_temperature', from: 5, to: 25 } } }, slots: { buiten: { deviceId: 'out' } } });
    await e.click(e.shadow().querySelector('.what mh-button'));
    await pickDevice(e.shadow(), 'out', 'measure_humidity');
    await e.flush();
    expect(e.now()!.both!['page-bg']).toEqual({ source: 'value', colours: { low: '#cfe3ff' }, slot: 'buiten', prop: 'measure_humidity', from: 0, to: 100 });
  });
});

describe('the list, and the steps', () => {
  test('the list says what a value follows, with all its colours side by side', async () => {
    const live: LiveTheme = { both: {
      'page-bg': SKY, 'tile-bg': { source: 'lamp', colours: {}, slot: 'mood' }, 'section-bg': { source: 'weather', colours: { rain: '#dfe4ea' } }, 'page-fg': { source: 'season', colours: {} },
      'tile-fg': { source: 'value', colours: {}, slot: 'out', prop: 'measure_temperature', from: 0, to: 20 }, 'tile-on-bg': { source: 'lamp', colours: {}, slot: 'ambient' },
    } };
    const e = await editor({ live, slots: { mood: { deviceId: 'mood' }, out: { deviceId: 'out' } } }, null);
    const said: string[] = [];
    for (const name of ['page-bg', 'section-bg', 'page-fg', 'tile-bg', 'tile-fg', 'tile-on-bg']) {
      await e.search(name);
      said.push(words(e.row(name).querySelector('.value')));
      expect(e.row(name).classList.contains('changed'), name).toBe(true);
    }
    expect(said).toEqual(['volgt de lucht', 'volgt het weer', 'volgt het seizoen', 'volgt Sfeerlamp', 'volgt Buitensensor · Temperatuur', 'volgt ambient']);
    await e.search('page-bg');
    const colours = colourOf(e.row('page-bg'));
    expect(colours).toMatch(/^linear-gradient\(90deg, rgb\(11 29 69 \/ 1\) 0% 25%, .* 25% 50%, rgb\(159 203 238 \/ 1\) 50% 75%, .* 75% 100%\)$/);
    expect(e.row('page-bg').querySelector<HTMLElement>('i')!.style.getPropertyValue('--swatch')).toBe(colours);
    expect(words(e.root.querySelector('.stack > .count'))).toBe('Veranderd: 6');
  });

  test('one choice is one step, back and forward', async () => {
    const e = await editor();
    await e.set('follows');
    await e.source('lamp');
    await pickDevice(e.shadow(), 'strip', 'light_hue');
    await e.flush();
    await e.undo();
    expect(e.now()).toEqual({ both: { 'page-bg': SKY_FILLED } });
    await e.undo();
    expect([e.now(), e.choice().value]).toEqual([undefined, 'fixed']);
    await e.redo();
    await e.redo();
    expect(e.now()!.both!['page-bg']).toEqual({ source: 'lamp', colours: {}, slot: 'ledstrip' });
    expect(e.places()).toEqual({ ledstrip: { deviceId: 'strip' } });
  });

  test('typing the same moment in another layer is a step of its own', async () => {
    const e = await editor({ live: { light: { 'page-bg': SKY }, dark: { 'page-bg': SKY } } });
    const type = async (layer: 'light' | 'dark', value: string) => {
      await e.layer(layer);
      if (!e.moment('night').querySelector('.picker')) await e.click(e.moment('night').querySelector('.change'));
      await e.type(e.moment('night').querySelector('mh-text-field')!, value);
    };
    await type('light', '#101820');
    await type('dark', '#050810');
    await e.undo();
    expect([e.now()!.light!['page-bg']!.colours['night'], e.now()!.dark!['page-bg']]).toEqual(['#101820', SKY]);
  });

  test('putting a value back makes it fixed, in one step', async () => {
    const e = await editor({ file: { ...THEME, values: { both: { 'page-bg': '#eef4ea' } } }, live: { both: { 'page-bg': SKY, 'tile-bg': SKY } } });
    await e.click(buttonIn(e.row('page-bg'), 'Terug: Pagina: achtergrond'));
    expect(e.previews.at(-1)).toMatchObject({ file: { values: {} }, live: { both: { 'tile-bg': SKY } } });
    await e.undo();
    expect(e.previews.at(-1)).toMatchObject({ file: { values: { both: { 'page-bg': '#eef4ea' } } }, live: { both: { 'page-bg': SKY } } });
    // also when it has no fixed value of its own
    await e.search('tile-bg');
    await e.click(buttonIn(e.row('tile-bg'), 'Terug: Tegel: achtergrond'));
    expect(e.now()).toEqual({ both: { 'page-bg': SKY } });
  });

  test('own CSS can read the colour of a light that a value follows from now on', async () => {
    const e = await editor({ live: { both: { 'page-bg': { source: 'lamp', colours: {}, slot: 'mood_light' } } }, props: { lamps: ['ambient'] } }, null);
    e.panel.step = 'css';
    await e.flush();
    expect(deepAll(e.root, 'code').map(words).filter((name) => name.startsWith('--live-lamp'))).toEqual(['--live-lamp-ambient', '--live-lamp-mood-light']);
  });

  test('in English', async () => {
    const e = await editor({ live: { both: { 'page-bg': SKY } }, props: { t: createTranslate('en') } }, null);
    e.panel.house = { ...e.panel.house!, ctx: { ...e.ctx, t: createTranslate('en') } };
    await e.search('page-bg');
    expect(words(e.row('page-bg').querySelector('.value'))).toBe('follows the sky');
  });
});
