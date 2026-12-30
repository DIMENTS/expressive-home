// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SeenFile } from '../../../src/files/types';
import { createTranslate } from '../../../src/i18n';
import { applyEdit } from '../../../src/layout/edit';
import { defaultHubLayout, OVERVIEW_ID, type Backdrop, type HubLayout, type RoomPhoto } from '../../../src/layout/types';
import type { BackdropChangeDetail, MhBackdropPanel, RoomPhotoChangeDetail } from '../../../src/ui/panels/backdrop-panel';
import '../../../src/ui/panels/backdrop-panel';
import type { PickFileDetail } from '../../../src/ui/panels/pick-file';
import { deepActiveElement, focusables } from '../../../src/ui/parts/focus-trap';
import type { MhPhotoFocus } from '../../../src/ui/parts/photo-focus';
import type { MhSheet } from '../../../src/ui/parts/sheet';
import type { MhSwitch } from '../../../src/ui/parts/switch';
import type { MhVeilSlider } from '../../../src/ui/parts/veil-slider';
import { deepAll, renderedText } from '../../helpers/deep';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inside, key, mount, record } from '../../helpers/mount';

// The window for the photo behind a dashboard or a section.

beforeEach(() => { vi.stubGlobal('requestAnimationFrame', (done: () => void) => { done(); return 0; }); });
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

const FILES: Partial<SeenFile>[] = [{ name: 'avondmeer', aliases: ['meer-oud'] }, { name: 'strand', width: 900, height: 1200 }];
const LAKE: Backdrop = { file: 'asset:avondmeer', focus: [50, 50], phone: true };
const BEACH: Backdrop = { file: 'asset:strand', focus: [20, 30], phone: false, veil: 60 };
const BOARD = { kind: 'board', name: 'Overzicht' } as const;
const SECTION = { kind: 'section', name: 'Verlichting' } as const;

async function open(props: Partial<MhBackdropPanel> = {}, { files = FILES, safe = false }: { files?: Partial<SeenFile>[]; safe?: boolean } = {}) {
  const source = fakeFiles(files);
  const panel = await mount<MhBackdropPanel>('mh-backdrop-panel', { subject: BOARD, files: filesContext(source, () => safe), measured: { light: 40, dark: 66 }, mode: 'dark', ...props });
  const settled = async () => { for (let turn = 0; turn < 8; turn += 1) { await Promise.resolve(); await panel.updateComplete; } };
  await settled();
  const asked: PickFileDetail[] = [];
  panel.addEventListener('pick-file', (event) => { event.preventDefault(); asked.push((event as CustomEvent<PickFileDetail>).detail); });
  const one = <E extends HTMLElement>(tag: string) => deepAll(panel, tag)[0] as E | undefined;
  const button = (label: string) => deepAll(panel, 'mh-button').find((b) => b.textContent!.trim() === label || (b as HTMLElement & { label?: string }).label === label);
  const press = async (label: string) => { button(label)!.click(); await settled(); };
  const say = async (element: Element, type: string, detail: unknown) => { element.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settled(); };
  return {
    panel, source, settled, asked, button, press, changes: record<BackdropChangeDetail>(panel, 'backdrop-change'), closes: record(panel, 'close'),
    sheet: () => one<MhSheet>('mh-sheet')!, veil: () => one<MhVeilSlider>('mh-veil-slider'), focus: () => one<MhPhotoFocus>('mh-photo-focus'), phone: () => one<MhSwitch>('mh-switch'),
    scope: () => one<HTMLElement & { value: string; options: { id: string; label: string }[] }>('mh-choice-group'),
    choose: async (ref: string | null) => { asked.at(-1)!.done(ref); await settled(); }, slide: (type: 'slide' | 'commit' | 'auto', value?: number) => say(one('mh-veil-slider')!, type, { value }),
    point: (type: 'slide' | 'commit', value: Backdrop['focus']) => say(one('mh-photo-focus')!, type, { value }), turn: (checked: boolean) => say(one('mh-switch')!, 'change', { checked }),
    to: (value: 'board' | 'all') => say(one('mh-choice-group')!, 'change', { value }), says: () => renderedText(panel).replace(/\s+/g, ' ').trim(),
    put: async (next: Partial<MhBackdropPanel>) => { Object.assign(panel, next); await settled(); },
  };
}

/** The window as the app has it: what it reports is done to a layout, and that is what it shows next. */
async function atWork(layout: HubLayout) {
  const s = await open();
  let now = layout;
  const show = () => {
    const own = now.dashboards[0]!.backdrop ?? null;
    return s.put({ backdrop: own ?? now.backdrop ?? null, scope: own || !now.backdrop ? 'board' : 'all', house: now.backdrop ?? null });
  };
  s.panel.addEventListener('backdrop-change', (event) => {
    const { backdrop, scope, house } = (event as CustomEvent<BackdropChangeDetail>).detail;
    now = applyEdit(now, scope === 'all'
      ? { type: 'set-backdrop', dashboardId: OVERVIEW_ID, backdrop: null, all: backdrop }
      : { type: 'set-backdrop', dashboardId: OVERVIEW_ID, backdrop, ...(house === undefined ? {} : { all: house }) });
    void show();
  });
  await show();
  return { ...s, stands: () => ({ own: now.dashboards[0]!.backdrop, house: now.backdrop }) };
}
const layoutWith = (own?: Backdrop, house?: Backdrop): HubLayout => {
  const layout = defaultHubLayout();
  return { ...layout, dashboards: [{ ...layout.dashboards[0]!, ...(own ? { backdrop: own } : {}) }], ...(house ? { backdrop: house } : {}) };
};

describe('the window', () => {
  test('it is closed without a subject, and says what it is about', async () => {
    const s = await open({ subject: null });
    expect(s.sheet().open).toBe(false);
    expect(focusables(s.sheet().shadowRoot!)).toEqual([]);
    await s.put({ subject: BOARD });
    expect([s.sheet().open, s.sheet().heading, s.sheet().subheading]).toEqual([true, 'Achtergrond', 'Dashboard Overzicht']);
    await s.put({ subject: SECTION });
    expect(s.sheet().subheading).toBe('Sectie Verlichting');
    await s.put({ t: createTranslate('en') });
    expect(s.sheet().subheading).toBe(createTranslate('en')('backdrop.ofSection', { name: 'Verlichting' }));
  });

  test('the dashboard beside it is not dimmed: there the veil can be judged', async () => {
    expect((await open()).sheet().beside).toBe(true);
  });

  test('it asks to be closed by the cross, by Escape and by the button at the end', async () => {
    const s = await open({ backdrop: LAKE });
    await s.press('Sluiten');
    key(inside(s.sheet(), '.panel'), 'Escape');
    await s.press('Klaar');
    expect(s.closes).toHaveLength(3);
  });
});

describe('the photo', () => {
  test('without one there is only the choice of one, and what is chosen starts plain: its middle in view, on a phone too, with the veil that is measured', async () => {
    const s = await open();
    expect([s.veil(), s.focus(), s.phone(), s.scope(), s.button('Foto weghalen'), s.button('Andere')]).toEqual(Array(6).fill(undefined));
    expect(s.says()).toContain('Nog geen foto');
    await s.press('Foto kiezen');
    expect(s.asked.map(({ kind }) => kind)).toEqual(['photo']);
    await s.choose('asset:avondmeer');
    expect(s.changes).toEqual([{ backdrop: { file: 'asset:avondmeer', focus: [50, 50], phone: true }, scope: 'board' }]);
    expect(s.changes[0]!.backdrop).not.toHaveProperty('veil');
  });

  test('its name is there, and everything that can be said of it', async () => {
    const s = await open({ backdrop: LAKE });
    expect(s.says()).toContain('avondmeer');
    expect([s.focus()!.value, s.focus()!.photo, s.focus()!.src]).toEqual([[50, 50], { width: 1600, height: 900 }, s.source.address(s.source.view().files[0]!.id, 'small')]);
    expect([s.phone()!.checked, s.phone()!.label, s.scope()!.value, !!s.button('Foto weghalen'), !!s.button('Andere')]).toEqual([true, 'Ook op de telefoon', 'board', true, true]);
    // under a name it had before it is still the same photo, by the name it has now
    await s.put({ backdrop: { ...LAKE, file: 'asset:meer-oud' } });
    expect(s.says()).toContain('avondmeer');
    expect(s.says()).not.toContain('meer-oud');
  });

  test('another one starts anew where the old one was, but does not come back on a phone where it was taken off', async () => {
    const s = await open({ backdrop: { ...LAKE, focus: [10, 90], veil: 80, phone: false }, scope: 'all', house: LAKE });
    await s.press('Andere');
    await s.choose('asset:strand');
    expect(s.changes).toEqual([{ backdrop: { file: 'asset:strand', focus: [50, 50], phone: false }, scope: 'all' }]);
  });

  test('choosing nothing, or the same one, changes nothing and gives the focus back', async () => {
    const s = await open({ backdrop: BEACH });
    for (const nothing of [null, 'asset:strand']) {
      await s.press('Andere');
      deepAll(document, 'mh-button')[0]!.focus();
      await s.choose(nothing);
      expect(s.changes).toEqual([]);
      expect((deepActiveElement(document)!.getRootNode() as ShadowRoot).host).toBe(s.button('Andere'));
    }
    const none = await open();
    await none.press('Foto kiezen');
    await none.choose(null);
    expect((deepActiveElement(document)!.getRootNode() as ShadowRoot).host).toBe(none.button('Foto kiezen'));
  });

  test('what is chosen for a window that is about something else by then, or closed, is not used', async () => {
    const s = await open();
    await s.press('Foto kiezen');
    await s.put({ subject: SECTION });
    await s.choose('asset:strand');
    await s.press('Foto kiezen');
    await s.put({ subject: null });
    await s.choose('asset:strand');
    expect(s.changes).toEqual([]);
  });

  test('it can be taken away, and the focus goes to choosing one again', async () => {
    const s = await atWork(layoutWith(LAKE));
    await s.press('Foto weghalen');
    expect(s.changes).toEqual([{ backdrop: null, scope: 'board' }]);
    expect(s.stands()).toEqual({ own: undefined, house: undefined });
    expect((deepActiveElement(document)!.getRootNode() as ShadowRoot).host).toBe(s.button('Foto kiezen'));
  });

  test('what was just taken away can be asked back with the keyboard, after which the focus is with that photo', async () => {
    const s = await atWork(layoutWith(LAKE));
    const undone = record(s.panel, 'undo');
    await s.press('Foto weghalen');
    expect(s.button('Ongedaan maken')).toBeUndefined();
    await s.put({ undoable: true });
    expect(focusables(s.sheet().shadowRoot!).map((one) => (one.getRootNode() as ShadowRoot).host).slice(-2)).toEqual([s.button('Foto kiezen'), s.button('Ongedaan maken')]);
    await s.press('Ongedaan maken');
    expect([undone.length, s.changes.length]).toEqual([1, 1]);
    await s.put({ undoable: false, backdrop: LAKE });
    expect([s.button('Ongedaan maken'), (deepActiveElement(document)!.getRootNode() as ShadowRoot).host]).toEqual([undefined, s.button('Andere')]);
  });
});

describe('the veil', () => {
  test('it goes from 0 to 90 and stands at what is drawn now: the number somebody chose, or a little more than was measured', async () => {
    const s = await open({ backdrop: LAKE });
    expect([s.veil()!.value, s.veil()!.least, s.veil()!.mode]).toEqual([null, { light: 40, dark: 66 }, 'dark']);
    expect(deepAll(s.panel, '[role="slider"]').map((slider) => slider.getAttribute('aria-valuetext'))).toContain('70%, goed leesbaar');
    await s.put({ backdrop: { ...LAKE, veil: 45 } });
    expect(s.veil()!.value).toBe(45);
  });

  test('sliding gives a number, at once and as one step', async () => {
    const s = await open({ backdrop: LAKE });
    await s.slide('slide', 71);
    await s.slide('commit', 72);
    expect(s.changes).toEqual([{ backdrop: { ...LAKE, veil: 71 }, scope: 'board', typing: 'veil' }, { backdrop: { ...LAKE, veil: 72 }, scope: 'board', typing: 'veil' }]);
  });

  test('below what was measured it says that it cannot be read, and what mends that only takes the number away', async () => {
    const s = await open({ backdrop: { ...BEACH, veil: 50 } });
    expect(s.says()).toContain('Slecht te lezen');
    await s.press('Leesbaar maken');
    const { veil: _veil, ...rest } = BEACH;
    expect(s.changes).toEqual([{ backdrop: rest, scope: 'board' }]);
    expect(s.changes[0]!.backdrop).not.toHaveProperty('veil');
  });

  test('it says so when it is too weak in the other mode, only for a look that can have it', async () => {
    const s = await open({ backdrop: { ...LAKE, veil: 50 }, mode: 'light' });
    expect(s.says()).toContain('In het donker is 66% nodig.');
    await s.put({ measured: { light: 40 } });
    expect(s.says()).not.toContain('nodig');
  });

  test('of a photo that is too busy for any veil it says to choose another', async () => {
    const s = await open({ backdrop: LAKE, measured: { dark: null } });
    expect(s.says()).toContain('Ook met 90% is tekst op deze foto niet overal te lezen: de kleuren van dit thema liggen te dicht bij elkaar. Kies andere kleuren of een andere foto.');
  });
});

describe('what stays in view', () => {
  test('pointing at it is one step, and it says what that is for', async () => {
    const s = await open({ backdrop: LAKE });
    expect(s.says()).toContain('Tik op wat in beeld moet blijven; op een smal scherm schuift de foto daarheen.');
    await s.point('slide', [60, 40]);
    await s.point('commit', [62, 41]);
    expect(s.changes).toEqual([{ backdrop: { ...LAKE, focus: [60, 40] }, scope: 'board', typing: 'focus' }, { backdrop: { ...LAKE, focus: [62, 41] }, scope: 'board', typing: 'focus' }]);
  });

  test('of a dashboard it shows what an upright phone sees; how large a section is there nobody knows', async () => {
    const s = await open({ backdrop: LAKE });
    expect(s.focus()!.frame!.height).toBeGreaterThan(s.focus()!.frame!.width);
    await s.put({ subject: SECTION });
    expect(s.focus()!.frame).toBeNull();
  });

  test('on a phone too, or not', async () => {
    const s = await open({ backdrop: LAKE });
    await s.turn(false);
    expect(s.changes).toEqual([{ backdrop: { ...LAKE, phone: false }, scope: 'board' }]);
  });
});

describe('what it is for', () => {
  test('a dashboard: this one or all of them; a section has no such choice', async () => {
    const s = await open({ backdrop: LAKE });
    expect(s.scope()!.options.map(({ id, label }) => [id, label])).toEqual([['board', 'Dit dashboard'], ['all', 'Alle dashboards']]);
    expect(s.says()).not.toContain('Elk dashboard zonder eigen foto, en Kamers.');
    await s.put({ scope: 'all' });
    expect([s.scope()!.value, s.says().includes('Elk dashboard zonder eigen foto, en Kamers.')]).toEqual(['all', true]);
    await s.put({ subject: SECTION, scope: 'board' });
    expect([s.scope(), s.says().includes('Geldt voor')]).toEqual([undefined, false]);
  });

  test('for all of them it goes from this one to the house; back again in the same window the house has what it had', async () => {
    const s = await atWork(layoutWith(LAKE, BEACH));
    await s.to('all');
    expect(s.stands()).toEqual({ own: undefined, house: LAKE });
    // what is changed meanwhile goes along
    await s.point('commit', [10, 20]);
    expect(s.stands()).toEqual({ own: undefined, house: { ...LAKE, focus: [10, 20] } });
    await s.to('board');
    expect(s.stands()).toEqual({ own: { ...LAKE, focus: [10, 20] }, house: BEACH });
    expect(s.scope()!.value).toBe('board');
  });

  test('where the house had none it has none again', async () => {
    const s = await atWork(layoutWith(LAKE));
    await s.to('all');
    await s.to('board');
    expect(s.stands()).toEqual({ own: LAKE, house: undefined });
    // and what this window does after that is about this dashboard alone
    await s.turn(false);
    expect(s.changes.at(-1)).toEqual({ backdrop: { ...LAKE, phone: false }, scope: 'board' });
  });

  test('one that was for all of them when it opened stays there, and this dashboard gets a copy', async () => {
    const s = await atWork(layoutWith(undefined, BEACH));
    expect(s.scope()!.value).toBe('all');
    await s.to('board');
    expect(s.changes).toEqual([{ backdrop: BEACH, scope: 'board' }]);
    expect(s.stands()).toEqual({ own: BEACH, house: BEACH });
  });

  test('what the house had is only known for as long as the window is open', async () => {
    const s = await atWork(layoutWith(LAKE, BEACH));
    await s.to('all');
    await s.put({ subject: null });
    await s.put({ subject: BOARD });
    await s.to('board');
    expect(s.stands()).toEqual({ own: LAKE, house: LAKE });
  });

  test('what was taken away for all of them does not come back with the next one', async () => {
    const s = await atWork(layoutWith(LAKE, BEACH));
    await s.to('all');
    await s.press('Foto weghalen');
    await s.press('Foto kiezen');
    await s.choose('asset:avondmeer');
    await s.to('all');
    await s.to('board');
    expect(s.stands()).toEqual({ own: LAKE, house: undefined });
  });
});

describe('a photo that is not to be seen', () => {
  test('one that is gone: it says so, and another can be chosen', async () => {
    const s = await open({ backdrop: { ...LAKE, file: 'asset:weg' } });
    expect(s.says()).toContain('Deze foto staat niet meer in Bestanden.');
    expect([s.veil(), s.focus(), !!s.button('Andere'), !!s.button('Foto weghalen')]).toEqual([undefined, undefined, true, true]);
    // while nothing is known of the files nothing is said of them
    s.source.say({ why: 'wait' });
    await s.put({ files: filesContext(s.source) });
    expect(s.says()).not.toContain('niet meer in Bestanden');
  });

  test('one of which the contents are lost says what to do', async () => {
    const s = await open({ backdrop: LAKE }, { files: [{ name: 'avondmeer', lost: 'missing' }] });
    expect(s.says()).toContain('De inhoud van dit bestand is weg van de Homey. Voeg het opnieuw toe; de naam blijft.');
    expect([s.veil(), s.focus()]).toEqual([undefined, undefined]);
  });

  test('in the safe look one line says why, and the choice stays', async () => {
    const s = await open({ backdrop: LAKE }, { safe: true });
    expect(s.says()).toContain('In de veilige stand zijn foto’s niet te zien.');
    expect([s.veil(), s.focus(), s.says().includes('avondmeer'), !!s.button('Andere'), !!s.phone()]).toEqual([undefined, undefined, true, true, true]);
  });
});

test('everything can be reached with the keyboard, in the order it is on the page', async () => {
  const s = await open({ backdrop: { ...LAKE, veil: 50 }, measured: { dark: 66 } });
  const names = focusables(s.sheet().shadowRoot!).map((element) => element.getAttribute('aria-label') ?? ((element.getRootNode() as ShadowRoot).host.textContent!.trim() || element.textContent!.trim()));
  expect(names).toEqual(['Sluiten', 'Wat in beeld blijft', 'Andere', 'Sluier', 'Leesbaar maken', 'Dit dashboard', 'Ook op de telefoon', 'Foto weghalen', 'Klaar']);
});

describe('the photo of a room', () => {
  const CARD = { width: 360, height: 150 };
  const ROOM = { kind: 'room', name: 'Woonkamer', icon: 'chair', popup: false, card: CARD } as const;
  const TABLE: RoomPhoto = { file: 'asset:avondmeer', focus: [40, 60] };
  const room = async (props: Partial<MhBackdropPanel> = {}) => {
    const s = await open({ subject: ROOM, photo: TABLE, ...props });
    return { ...s, rooms: record<RoomPhotoChangeDetail>(s.panel, 'room-photo-change') };
  };

  test('it says which room it is of and that it is for the whole house, with the part of the photo that is on the card', async () => {
    const s = await room();
    expect([s.sheet().heading, s.sheet().subheading, s.sheet().icon]).toEqual(['Foto van Woonkamer', 'Voor dit huis, op elk scherm', 'chair']);
    expect([s.focus()!.frame, s.focus()!.value]).toEqual([CARD, [40, 60]]);
    // the card can change its size
    await s.put({ subject: { ...ROOM, card: null } });
    expect(s.focus()!.frame).toBeNull();
  });

  test('its veil is measured, without a slider, and the photo is for nothing else', async () => {
    const s = await room({ measured: { light: 73, dark: 40 }, mode: 'light' });
    expect([s.veil(), s.scope(), s.says().includes('Ook op de telefoon')]).toEqual([undefined, undefined, false]);
    expect(s.says()).toContain('Vanzelf: 76%, gemeten aan deze foto');
    await s.put({ mode: 'dark' });
    expect(s.says()).toContain('Vanzelf: 43%, gemeten aan deze foto');
    // where no veil is enough the card has the most there is
    await s.put({ measured: { dark: null } });
    expect(s.says()).toContain('Vanzelf: 90%, gemeten aan deze foto');
    await s.put({ measured: {} });
    expect([s.says().includes('Vanzelf'), s.says().includes('De foto wordt gemeten…')]).toEqual([false, true]);
  });

  test('it is behind the page of the room as well, until somebody switches that off', async () => {
    const s = await room();
    expect([s.says().includes('Ook achter de pagina van de kamer'), s.phone()!.checked]).toEqual([true, true]);
    await s.turn(false);
    await s.put({ photo: { ...TABLE, page: false } });
    expect(s.phone()!.checked).toBe(false);
    await s.turn(true);
    expect([s.rooms, s.changes]).toEqual([[{ photo: { ...TABLE, page: false } }, { photo: TABLE }], []]);
  });

  test('where a room opens as a pop-up it says that there is no photo in that, and the switch still works', async () => {
    const POPUP = 'Een kamer opent nu als pop-up. Daarin staat geen foto, op haar pagina wel.';
    const s = await room();
    expect(s.says()).not.toContain(POPUP);
    await s.put({ subject: { ...ROOM, popup: true } });
    expect(s.says()).toContain(POPUP);
    await s.turn(false);
    expect(s.rooms).toEqual([{ photo: { ...TABLE, page: false } }]);
  });

  test('another photo starts in the middle and stays behind the page or not; what stays in view is one step while it is moved', async () => {
    const s = await room({ photo: { ...TABLE, page: false } });
    await s.press('Andere foto');
    expect(s.asked.at(-1)!.kind).toBe('photo');
    await s.choose('asset:strand');
    await s.point('slide', [10, 20]);
    expect(s.rooms).toEqual([{ photo: { file: 'asset:strand', focus: [50, 50], page: false } }, { photo: { ...TABLE, focus: [10, 20], page: false }, typing: 'focus' }]);
  });

  test('Weghalen takes it away, and from then on one can be chosen', async () => {
    const s = await room();
    await s.press('Weghalen');
    expect(s.rooms).toEqual([{ photo: null }]);
    await s.put({ photo: null });
    expect([s.says().includes('Geen foto'), s.focus(), s.phone(), s.button('Weghalen')]).toEqual([true, undefined, undefined, undefined]);
    expect(deepActiveElement()!.getRootNode()).toBe(s.button('Foto kiezen')!.shadowRoot);
    await s.press('Foto kiezen');
    await s.choose('asset:strand');
    expect(s.rooms.at(-1)).toEqual({ photo: { file: 'asset:strand', focus: [50, 50] } });
  });

  test('of a photo that is not to be seen it says why, and it can still be taken away', async () => {
    const s = await room({ photo: { file: 'asset:weg', focus: [50, 50] } });
    expect([s.says().includes('Deze foto staat niet meer in Bestanden.'), s.says().includes('Vanzelf'), s.focus()]).toEqual([true, false, undefined]);
    await s.press('Weghalen');
    expect(s.rooms).toEqual([{ photo: null }]);
  });
});
