// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { toSnapshot } from '../../../src/homey/map';
import { createTranslate } from '../../../src/i18n';
import { createFileLookup } from '../../../src/files/resolve';
import type { SeenFile } from '../../../src/files/types';
import type { RoomPhoto } from '../../../src/layout/types';
import { BUILT_IN } from '../../../src/theme/look';
import { cardVeil, lightMapOf, lightText, type LightMap } from '../../../src/theme/photo-light';
import { overPhoto, styleOf } from '../../../src/theme/styles';
import { coloursOn, veilUnder } from '../../../src/ui/model/backdrop-view';
import type { MhPhoto } from '../../../src/ui/parts/photo';
import { MhRoomCard, MhRoomHead } from '../../../src/ui/screens/room-card';
import { fakeFiles, filesContext } from '../../helpers/files';
import { drawn, eveningLake, whiteBeach, type Picture } from '../../helpers/light-photos';
import { roomPhoto } from '../../helpers/photos';
import { structure } from '../../helpers/structure';
import { ROOMS_ID, roomBoardId } from '../../../src/layout/types';
import { boardFromDashboard } from '../../../src/layout/board';
import { houseRaw } from '../../../src/mock/house';
import { roomDashboard, roomsOf } from '../../../src/rooms/rooms';
import '../../../src/ui/tiles/index';
import '../../../src/ui/screens/dashboard-screen';
import '../../../src/ui/screens/nav-bar';
import '../../../src/ui/screens/rail';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import type { MhNavBar } from '../../../src/ui/screens/nav-bar';
import type { MhRail } from '../../../src/ui/screens/rail';
import { MhRooms } from '../../../src/ui/screens/rooms-screen';
import { deep, deepAll } from '../../helpers/deep';
import { key, mount, record, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';
import { HOLD_MS } from '../../../src/smart/clock';

// The screen with the rooms, its cards, and a room.

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const nl = createTranslate('nl');
function context() {
  const house = toSnapshot(houseRaw('nl'));
  const fake = fakeContext(Object.values(house.devices));
  fake.store.apply({ type: 'structure', zones: house.zones, flows: [] });
  fake.flush();
  return { ...fake, house, rooms: roomsOf(house, nl) };
}
async function screen(props: Partial<MhRooms> = {}, files?: ReturnType<typeof fakeFiles>) {
  const c = context();
  const element = await mount<MhRooms>('mh-rooms', { ctx: { ...c.ctx, ...(files ? { files: filesContext(files) } : {}) }, rooms: c.rooms, ...props });
  const cards = () => deepAll(element, 'mh-room-card') as HTMLElement[];
  for (const card of cards()) await settle(card as never);
  const card = (name: string) => cards().find((el) => el.shadowRoot!.querySelector('b')!.textContent === name)!;
  return {
    ...c, element, cards, card, opened: record<{ id: string }>(element, 'open-room'),
    facts: (name: string) => [...card(name).shadowRoot!.querySelectorAll('.fact')].map((f) => f.textContent!.trim()),
    face: (name: string) => card(name).shadowRoot!.querySelector<HTMLElement>('[role="button"]')!,
    lamps: (name: string) => card(name).shadowRoot!.querySelector('mh-switch') as (HTMLElement & { checked: boolean; label: string }) | null,
    async set(deviceId: string, capabilityId: string, value: unknown) {
      c.store.apply({ type: 'capability', deviceId, capabilityId, value: value as never, at: null });
      c.flush();
      for (const el of cards()) await settle(el as never);
    },
  };
}

test('every room is a card with what there is', async () => {
  const s = await screen();
  expect(s.cards().map((el) => el.shadowRoot!.querySelector('b')!.textContent)).toEqual(['Woonkamer', 'Keuken', 'Hal', 'Slaapkamer', 'Werkkamer', 'Badkamer', 'Garage', 'Tuin']);
  expect(s.facts('Woonkamer')).toEqual(['2 aan', '20,8°', 'Speelt', '2 open']);
  expect(s.facts('Hal')).toEqual(['Op slot']);
  expect(s.facts('Garage')).toEqual(['Dicht']);
  expect([s.card('Woonkamer').hasAttribute('lit'), s.card('Hal').hasAttribute('lit')]).toEqual([true, false]);
  expect(s.face('Woonkamer').getAttribute('aria-label')).toBe('Woonkamer, 2 aan, 20,8°, Speelt, 2 open');
  // the name of the button says it already: not twice
  expect(s.card('Woonkamer').shadowRoot!.querySelector('.facts')!.getAttribute('aria-hidden')).toBe('true');
});

test('a card goes along with its room', async () => {
  const s = await screen();
  await s.set('hall-lock', 'locked', false);
  expect(s.facts('Hal')).toEqual(['1 van slot']);
  await s.set('kitchen-smoke', 'alarm_smoke', true);
  expect([s.facts('Keuken')[0], s.card('Keuken').shadowRoot!.querySelector('.fact.danger')!.textContent!.trim()]).toEqual(['Rookalarm', 'Rookalarm']);
});

test('a tap, Enter and the space bar open the room', async () => {
  const s = await screen();
  s.card('Keuken').shadowRoot!.querySelector<HTMLElement>('.card')!.click();
  key(s.face('Keuken'), 'Enter');
  expect(key(s.face('Hal'), ' ').defaultPrevented).toBe(true);
  expect(s.opened).toEqual([{ id: 'kitchen' }, { id: 'kitchen' }, { id: 'hall' }]);
});

test('the switch turns all lamps of the room on or off, and opens nothing', async () => {
  const s = await screen();
  expect([s.lamps('Woonkamer')!.checked, s.lamps('Woonkamer')!.label, s.lamps('Hal')!.checked]).toEqual([true, 'Lampen van Woonkamer', false]);
  const change = (name: string, checked: boolean) => s.lamps(name)!.dispatchEvent(new CustomEvent('change', { detail: { checked }, bubbles: true, composed: true }));
  change('Woonkamer', false);
  change('Hal', true);
  s.lamps('Hal')!.click();
  expect([s.actions.lamps.mock.calls, s.opened]).toEqual([[[['living-reading', 'living-ceiling', 'living-mood'].sort((a, b) => s.house.devices[a]!.name.localeCompare(s.house.devices[b]!.name)), false], [['hall-lamp'], true]], []]);
  // when nothing came of it the switch says how it is
  await settle(s.card('Woonkamer') as never);
  expect(s.lamps('Woonkamer')!.checked).toBe(true);
  // a room without lamps has none
  expect(s.lamps('Garage')).toBeNull();
});

test('a hub without rooms says so', async () => {
  const c = context();
  const element = await mount<MhRooms>('mh-rooms', { ctx: c.ctx, rooms: [] });
  expect(element.shadowRoot!.querySelectorAll('mh-room-card')).toHaveLength(0);
});

// ----- a photo on a card -----

const mapOf = (picture: Picture): LightMap => { const { pixels, width, height } = drawn(picture); return lightMapOf(pixels, width, height); };
const [LAKE, BEACH] = [mapOf(eveningLake), mapOf(whiteBeach)];
const LIGHT = { zithoek: lightText(LAKE), voordeur: lightText(BEACH) };
const PHOTOS: Record<string, RoomPhoto> = { living: roomPhoto('zithoek', { focus: [30, 70] }), hall: roomPhoto('voordeur', { page: false }) };
const [RUSTIG, , GLAS] = BUILT_IN.map(styleOf);
const SEED = '#3b6939';
const LOOK = { photos: PHOTOS, look: RUSTIG!, mode: 'dark', baseSeed: SEED } as const;

/** The rooms with a photo of the living room, and one of the hall, in a house that has them unless said otherwise. */
async function pictured(props: Partial<MhRooms> = {}, list: Partial<SeenFile>[] = [{ name: 'zithoek' }, { name: 'voordeur' }]) {
  const files = fakeFiles(list, {}, LIGHT);
  const s = await screen({ ...LOOK, ...props }, files);
  const at = (name: string) => s.card(name).shadowRoot!;
  const photo = (name: string) => at(name).querySelector('mh-photo') as MhPhoto | null;
  const settled = async (name: string) => { await new Promise((next) => setTimeout(next)); await settle(s.card(name) as never); };
  return {
    ...s, files, at, photo, settled,
    layer: (name: string) => at(name).querySelector<HTMLElement>('.photo'),
    /** How strong the veil is drawn, in percent. */
    veil: (name: string) => Math.round(Number(at(name).querySelector<HTMLElement>('.veil')!.style.getPropertyValue('--_veil')) * 100),
    /** What the photo itself says: that it is there, or cannot be. */
    async tells(name: string, what: 'photo-shown' | 'photo-failed') {
      const element = photo(name)!;
      element.dispatchEvent(new CustomEvent(what, { detail: { src: element.src } }));
      await settled(name);
    },
  };
}
const seen = (layer: Element | null): boolean => layer!.classList.contains('shown');
const address = (files: ReturnType<typeof fakeFiles>, name: string): string => createFileLookup(files)(`asset:${name}`, 'photo')!.address('small')!;
const cssOf = ({ styles }: { styles: typeof MhRooms.styles }) => styles.map((part) => part.cssText).join('\n').replace(/\s+/g, ' ');
const cssText = cssOf(MhRoomCard);

test('without a photo a card is drawn as it always was', async () => {
  const s = await screen();
  expect(structure(s.element)).toBe(`<div aria-label="Kamers" class="grid" role="list">${s.cards().map((card) => `<mh-room-card${card.hasAttribute('lit') ? ' lit=""' : ''} role="listitem"></mh-room-card>`).join('')}</div>`);
  expect(structure(s.card('Hal'))).toBe('<div class="card"><div class="top"><div aria-label="Hal, Op slot" class="face" role="button" tabindex="0"><span class="icon"><mh-icon aria-hidden="true" name="door_front"></mh-icon></span><b>Hal</b></div>'
    + '<mh-switch label="Lampen van Hal"></mh-switch></div><div aria-hidden="true" class="facts"><span class="fact"><mh-icon aria-hidden="true" name="lock"></mh-icon>Op slot</span></div></div>');
  const plain = Object.fromEntries(s.rooms.map(({ name }) => [name, structure(s.card(name))]));
  // the same where others have one, where the house does not have the photo, where it cannot be got at yet, and in the safe look
  const p = await pictured();
  for (const { name } of p.rooms) if (name !== 'Woonkamer' && name !== 'Hal') expect([name, structure(p.card(name))]).toEqual([name, plain[name]]);
  for (const list of [[], [{ name: 'zithoek', lost: 'missing' as const }], [{ name: 'zithoek', kind: 'icon' as const }]]) {
    const gone = await pictured({}, list);
    for (const { name } of gone.rooms) expect([name, structure(gone.card(name))]).toEqual([name, plain[name]]);
    expect(gone.files.light).not.toHaveBeenCalled();
  }
  const waits = fakeFiles([{ name: 'zithoek' }]);
  waits.address.mockReturnValue(null);
  expect(structure((await screen(LOOK, waits)).card('Woonkamer'))).toBe(plain['Woonkamer']);
});

test('a layout without photos of rooms has none to give: the plain cards', async () => {
  const plain = await screen({ look: LOOK.look, mode: LOOK.mode, baseSeed: SEED });
  const s = await screen({ ...LOOK, photos: undefined }, fakeFiles([{ name: 'zithoek' }], {}, LIGHT));
  expect(s.cards()).toHaveLength(8);
  expect(structure(s.element)).toBe(structure(plain.element));
  // and one that loses its last photo likewise
  const lost = await pictured();
  expect(lost.photo('Woonkamer')).not.toBeNull();
  lost.element.photos = undefined;
  await settle(lost.element);
  await settle(lost.card('Woonkamer') as never);
  expect([lost.cards().length, lost.photo('Woonkamer')]).toEqual([8, null]);
});

test('a photo lies on the card under everything of it: the small version, with a veil over it that nobody hears', async () => {
  const s = await pictured();
  const layer = s.layer('Woonkamer')!;
  expect([layer.parentElement!.className, layer.parentElement!.firstElementChild === layer, layer.getAttribute('aria-hidden')]).toEqual(['card pictured', true, 'true']);
  expect([...layer.children].map((child) => child.localName + (child.className && `.${child.className}`))).toEqual(['mh-photo', 'div.veil']);
  expect([s.photo('Woonkamer')!.src, s.photo('Hal')!.src]).toEqual([address(s.files, 'zithoek'), address(s.files, 'voordeur')]);
  expect(s.photo('Woonkamer')!.src).toContain('size=small');
  expect(s.photo('Woonkamer')!.focusPoint).toEqual([30, 70]);
  // cut off along the edge of the card by the layer itself: the ring of who gets there with keys lies outside it
  expect(cssText).toMatch(/ \.pictured \{ position: relative; isolation: isolate; \}/);
  expect(cssText).toMatch(/ \.photo \{ position: absolute; inset: 0; z-index: var\(--layer-page-backdrop\); border-radius: inherit; overflow: clip; /);
});

test('the veil is the colour of the card on that of the page, together as strong as was measured for that photo', async () => {
  const s = await pictured();
  await s.tells('Woonkamer', 'photo-shown');
  await s.tells('Hal', 'photo-shown');
  const tokens = coloursOn(RUSTIG!, SEED, 'dark');
  const [on, off] = [cardVeil(veilUnder(LAKE, tokens, 'card-lit')), cardVeil(veilUnder(BEACH, tokens, 'card'))];
  expect([s.veil('Woonkamer'), s.veil('Hal')]).toEqual([on, off]);
  expect(on).toBe(veilUnder(LAKE, tokens, 'card-lit')! + 3);
  // a lamp on or off is another colour, and asks for another veil
  await s.set('hall-lamp', 'onoff', true);
  expect(s.veil('Hal')).toBe(cardVeil(veilUnder(BEACH, tokens, 'card-lit')));
  expect(s.veil('Hal')).not.toBe(off);
  await s.set('hall-lamp', 'onoff', false);
  expect(s.veil('Hal')).toBe(off);
  // two grounds in one layer with one strength; the upper one goes along with the lamp as the card does
  expect(cssText).toMatch(/ \.veil \{ position: absolute; inset: 0; background: var\(--page-bg\); opacity: var\(--_veil\); transition: opacity var\(--motion-effects\); \}/);
  expect(cssText).toMatch(/ \.veil::after \{ content: ""; position: absolute; inset: 0; background: var\(--_bg\); transition: background-color var\(--motion-effects\); \}/);
  // where somebody points it is that upper ground that takes the tint
  expect(cssText).toMatch(/ \.card:hover, \.card:hover \.veil::after \{ background: color-mix\(in srgb, var\(--_fg\) var\(--state-hover\), var\(--_bg\)\); \}/);
});

test('another theme, or light and dark, gives another veil at once, on the photo and the map that are there', async () => {
  const s = await pictured();
  await s.tells('Hal', 'photo-shown');
  const element = s.photo('Hal')!;
  const before = s.veil('Hal');
  for (const next of [{ mode: 'light' }, { look: GLAS! }, { baseSeed: '#a6422a' }] as const) {
    Object.assign(s.element, next);
    await settle(s.element);
    await s.settled('Hal');
    const { look, mode, baseSeed } = s.element;
    expect(s.veil('Hal')).toBe(cardVeil(veilUnder(BEACH, coloursOn(look, baseSeed, mode), 'card')));
    expect([s.photo('Hal') === element, seen(s.layer('Hal'))]).toEqual([true, true]);
  }
  expect(s.veil('Hal')).not.toBe(before);
  expect(s.files.light).toHaveBeenCalledTimes(1);
});

test('nothing is seen of the photo before it is there and measured: until then it is the plain card', async () => {
  const s = await pictured();
  let give = (_text: string | null): void => {};
  s.files.light.mockImplementationOnce(() => new Promise((resolve) => { give = resolve; }));
  expect([seen(s.layer('Woonkamer')), s.files.light.mock.calls.length]).toEqual([false, 0]);
  await s.tells('Woonkamer', 'photo-shown');
  expect(seen(s.layer('Woonkamer'))).toBe(false);
  give(LIGHT.zithoek);
  await s.settled('Woonkamer');
  expect(seen(s.layer('Woonkamer'))).toBe(true);
  expect(cssText).toMatch(/ \.photo \{[^}]* opacity: 0; \}/);
  expect(cssText).toMatch(/ \.photo\.shown \{ opacity: 1; transition: opacity var\(--motion-effects\); \}/);
});

test('a photo that cannot be measured gets the strongest veil', async () => {
  const s = await pictured({}, [{ name: 'zithoek', light: false }, { name: 'voordeur' }]);
  await s.tells('Woonkamer', 'photo-shown');
  expect([seen(s.layer('Woonkamer')), s.veil('Woonkamer'), s.files.light.mock.calls.length]).toEqual([true, 90, 0]);
});

test('another photo of the room is waited for itself, with its own veil', async () => {
  const s = await pictured();
  await s.tells('Hal', 'photo-shown');
  const before = s.veil('Hal');
  s.element.photos = { ...PHOTOS, hall: roomPhoto('zithoek') };
  await settle(s.element);
  await s.settled('Hal');
  expect([s.photo('Hal')!.src, seen(s.layer('Hal'))]).toEqual([address(s.files, 'zithoek'), false]);
  await s.tells('Hal', 'photo-shown');
  expect([seen(s.layer('Hal')), s.veil('Hal') === before]).toEqual([true, false]);
  // and none is the plain card again
  s.element.photos = {};
  await settle(s.element);
  await s.settled('Hal');
  expect([s.layer('Hal'), s.at('Hal').querySelector('.card')!.className]).toEqual([null, 'card']);
});

test('one that did not come leaves the plain card, and is asked for again when the hub or the files are there anew', async () => {
  const s = await pictured();
  const first = s.photo('Woonkamer')!;
  await s.tells('Woonkamer', 'photo-failed');
  expect([seen(s.layer('Woonkamer')), s.photo('Woonkamer') === first]).toEqual([false, true]);
  // a value of a device says nothing of that
  await s.set('living-reading', 'onoff', false);
  expect(s.photo('Woonkamer')).toBe(first);
  s.store.load(s.house);
  s.flush();
  await s.settled('Woonkamer');
  const second = s.photo('Woonkamer')!;
  expect([second === first, second.src]).toEqual([false, first.src]);
  await s.tells('Woonkamer', 'photo-failed');
  s.element.ctx = { ...s.element.ctx };
  await settle(s.element);
  await s.settled('Woonkamer');
  const third = s.photo('Woonkamer')!;
  expect(third).not.toBe(second);
  await s.tells('Woonkamer', 'photo-shown');
  expect(seen(s.layer('Woonkamer'))).toBe(true);
  // what is there stays
  s.store.load(s.house);
  s.flush();
  await s.settled('Woonkamer');
  expect([s.photo('Woonkamer') === third, seen(s.layer('Woonkamer'))]).toEqual([true, true]);
});

test('a light map that did not come is asked for again likewise, and the veil follows', async () => {
  const s = await pictured();
  s.files.light.mockResolvedValueOnce(null);
  await s.tells('Woonkamer', 'photo-shown');
  expect([seen(s.layer('Woonkamer')), s.veil('Woonkamer')]).toEqual([true, 90]);
  s.store.load(s.house);
  s.flush();
  await s.settled('Woonkamer');
  await s.settled('Woonkamer');
  expect([seen(s.layer('Woonkamer')), s.veil('Woonkamer')]).toEqual([true, cardVeil(veilUnder(LAKE, coloursOn(RUSTIG!, SEED, 'dark'), 'card-lit'))]);
});

test('an alarm keeps its red label on a ground of its own, over the photo', async () => {
  const s = await pictured({ photos: { kitchen: roomPhoto('zithoek') } });
  await s.tells('Keuken', 'photo-shown');
  await s.set('kitchen-smoke', 'alarm_smoke', true);
  const danger = s.at('Keuken').querySelector('.fact.danger')!;
  expect([danger.textContent!.trim(), danger.closest('.photo'), seen(s.layer('Keuken'))]).toEqual(['Rookalarm', null, true]);
  expect(cssText).toMatch(/ \.fact\.danger \{ color: var\(--tile-alert-fg\); background: var\(--tile-alert-bg\);/);
});

test('with a photo a card is called the same, and opens and switches the same', async () => {
  const [plain, s] = [await screen(), await pictured()];
  await s.tells('Hal', 'photo-shown');
  const said = (at: ShadowRoot) => [...at.querySelectorAll('.card > :not(.photo)')].map((part) => part.outerHTML.replace(/<!--.*?-->/g, ''));
  expect(s.face('Hal').getAttribute('aria-label')).toBe('Hal, Op slot');
  expect(said(s.at('Hal'))).toEqual(said(plain.card('Hal').shadowRoot!));
  s.at('Hal').querySelector<HTMLElement>('.veil')!.click();
  key(s.face('Hal'), 'Enter');
  expect(s.opened).toEqual([{ id: 'hall' }, { id: 'hall' }]);
  s.lamps('Hal')!.dispatchEvent(new CustomEvent('change', { detail: { checked: true }, bubbles: true, composed: true }));
  expect([s.actions.lamps.mock.calls, s.opened.length]).toEqual([[[['hall-lamp'], true]], 2]);
});

test('of ten rooms with a photo only the small version is held, and only of those near the window', async () => {
  const near: { told: IntersectionObserverCallback; targets: Set<Element> }[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    readonly targets = new Set<Element>();
    constructor(told: IntersectionObserverCallback) { near.push({ told, targets: this.targets }); }
    observe(target: Element): void { this.targets.add(target); }
    unobserve(target: Element): void { this.targets.delete(target); }
    disconnect(): void { this.targets.clear(); }
  });
  const ids = Array.from({ length: 10 }, (_, at) => `z-${at}`);
  const files = fakeFiles(ids.map((name) => ({ name })));
  const s = await screen({ ...LOOK, rooms: ids.map((id) => ({ id, name: id, icon: 'category', deviceIds: [] })), photos: Object.fromEntries(ids.map((id) => [id, roomPhoto(id)])) }, files);
  const photos = s.cards().map((card) => card.shadowRoot!.querySelector('mh-photo') as MhPhoto);
  const held = () => photos.map((photo) => photo.shadowRoot!.querySelector('img')!.getAttribute('src'));
  const scrollTo = async (from: number, to: number) => {
    for (const { told, targets } of near) told(photos.filter((photo) => targets.has(photo)).map((target) => ({ target, isIntersecting: photos.indexOf(target) >= from && photos.indexOf(target) < to }) as unknown as IntersectionObserverEntry), null as never);
    for (const photo of photos) await settle(photo);
  };
  expect([held().every((src) => src === null), files.light.mock.calls.length]).toEqual([true, 0]);
  for (const [from, to] of [[0, 4], [3, 7], [6, 10]] as const) {
    await scrollTo(from, to);
    expect(held()).toEqual(ids.map((id, at) => (at >= from && at < to ? address(files, id) : null)));
  }
  expect(files.address.mock.calls.every(([, size]) => size === 'small')).toBe(true);
  // and what they are measured with is asked for once each came
  await vi.waitFor(() => expect(files.light).toHaveBeenCalledTimes(10));
});

test('a card can be brought into view by its room', async () => {
  const s = await screen();
  const moved: unknown[] = [];
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement, how) { moved.push([(this as MhRoomCard).room.id, how]); });
  s.element.showRoom('bathroom');
  s.element.showRoom('gone');
  s.element.showRoom('bathroom', 'start');
  const { id } = s.rooms.find(({ name }) => name === 'Badkamer')!;
  expect(moved).toEqual([[id, { block: 'nearest' }], [id, { block: 'start' }]]);
});

test('beside a window the cards leave it its room: a card never lies behind it', async () => {
  const s = await screen();
  expect(s.element.hasAttribute('beside')).toBe(false);
  s.element.beside = true;
  await settle(s.element);
  expect(s.element.hasAttribute('beside')).toBe(true);
  expect(cssOf(MhRooms)).toContain(':host([beside]) { padding-inline-end: clamp(0px, 100% - var(--room-card-min), var(--sheet-width) + var(--sheet-margin)); }');
  expect(cssOf(MhRooms)).toContain(':host([beside]) { padding: 0 0 var(--sheet-phone-height); }');
});

test('beside a window the cards are a little wider than they have to be, so that the name of a room stays whole; without one the rows are as they were', () => {
  expect(cssOf(MhRooms)).toContain(' .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--room-card-min)), 1fr));');
  expect(cssOf(MhRooms)).toContain(':host([beside]) .grid { min-width: calc(var(--room-card-min) + var(--space-40)); grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--room-card-min) + var(--space-40)), 1fr)); }');
  // where the window comes from below a card has the whole width, however little that is
  expect(cssOf(MhRooms)).toMatch(/@media \(width < \d+px\) \{ .*:host\(\[beside\]\) \.grid \{ min-width: 0; \}/);
});

// ----- in the dashboard -----

async function dashboard(boardId: string, props: Record<string, unknown> = {}) {
  const c = context();
  const room = c.rooms.find((r) => roomBoardId(r.id) === boardId) ?? null;
  const board = room ? boardFromDashboard(roomDashboard(room, c.house, 'nl'), boardId) : { id: boardId, left: [], right: [] };
  const element = await mount<MhDashboard>('mh-dashboard', { ctx: c.ctx, board, rooms: c.rooms, room, boards: [{ id: 'overview', name: 'Overzicht', icon: 'dashboard', badge: false }, { id: ROOMS_ID, name: 'Kamers', icon: 'meeting_room', badge: false }], phase: 'ready', density: 'comfortable', ...props });
  await settle(element);
  for (const el of [...deepAll(element, 'mh-rooms'), ...deepAll(element, 'mh-room-head')]) await settle(el as never);
  return { ...c, element, navigated: record<{ to: string }>(element, 'navigate') };
}

test('the rooms stand in place of the sections, and opening one goes there', async () => {
  const s = await dashboard(ROOMS_ID);
  expect([s.element.shadowRoot!.querySelector('.cols'), deepAll(s.element, 'mh-room-card').length]).toEqual([null, 8]);
  deep(s.element, 'mh-rooms').dispatchEvent(new CustomEvent('open-room', { detail: { id: 'hall' }, bubbles: true, composed: true }));
  expect(s.navigated).toEqual([{ to: `board:${roomBoardId('hall')}` }]);
  const rail = deep(s.element, 'mh-rail') as HTMLElement & { activeBoard: string; editBlocked: boolean };
  expect([rail.activeBoard, rail.editBlocked]).toEqual([ROOMS_ID, true]);
});

test('over a photo the way back, the name of a room and what there is each stand on a small ground, and the cards and sections are drawn for it', async () => {
  const files = filesContext(fakeFiles([{ name: 'avondmeer' }]));
  const glas = styleOf(BUILT_IN.find(({ id }) => id === 'glas')!);
  for (const [boardId, texts] of [[ROOMS_ID, ['mh-rail', 'mh-header']], [roomBoardId('living'), ['mh-rail', 'mh-header', 'mh-room-head', ...Array.from({ length: 7 }, () => 'mh-section')]]] as const) {
    const s = await dashboard(boardId, { look: glas, mode: 'dark' });
    const over = () => [...s.element.shadowRoot!.querySelectorAll('[over-photo]')].map(({ localName }) => localName);
    expect(over()).toEqual([]);
    Object.assign(s.element, { ctx: { ...s.ctx, files }, photo: { file: 'asset:avondmeer', focus: [50, 50], from: 'layout', veil: 30 } });
    await settle(s.element);
    expect(over()).toEqual(texts);
    if (boardId === ROOMS_ID) expect((deep(s.element, 'mh-rooms') as unknown as MhRooms).look).toBe(overPhoto(glas));
  }
  expect(cssOf(MhRoomHead)).toContain(':host([over-photo]) :is(.back, .name, .fact:not(.danger)) { background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); }');
});

test('a room has its name, what there is, its sections and a way back', async () => {
  const s = await dashboard(roomBoardId('living'));
  const head = deep(s.element, 'mh-room-head');
  expect([head.shadowRoot!.querySelector('h2')!.textContent, [...head.shadowRoot!.querySelectorAll('.fact')].map((f) => f.textContent!.trim())]).toEqual(['Woonkamer', ['2 aan', '20,8°', 'Speelt', '2 open']]);
  expect(head.shadowRoot!.querySelector('.facts')!.hasAttribute('aria-hidden')).toBe(false);
  expect(deepAll(s.element, 'mh-section').length).toBe(7);
  expect((deep(s.element, 'mh-rail') as HTMLElement & { activeBoard: string }).activeBoard).toBe(ROOMS_ID);
  const back = head.shadowRoot!.querySelector<HTMLElement>('.back')!;
  expect(back.getAttribute('label') ?? back.getAttribute('aria-label')).toBe('Terug naar Kamers');
  (back.shadowRoot?.querySelector('button') ?? back).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
  expect(s.navigated).toEqual([{ to: `board:${ROOMS_ID}` }]);
  // what can be operated is wide
  expect(deepAll(s.element, 'mh-climate-tile')[0]!.hasAttribute('wide')).toBe(true);
});

test('nothing in a room can be edited', async () => {
  const s = await dashboard(roomBoardId('living'));
  expect((deep(s.element, 'mh-rail') as HTMLElement & { editBlocked: boolean }).editBlocked).toBe(true);
  expect(deepAll(s.element, 'mh-edit-bar')).toEqual([]);
});

// ----- the bars -----

const boards = [{ id: 'overview', name: 'Overzicht', icon: 'dashboard', badge: false }, { id: ROOMS_ID, name: 'Kamers', icon: 'meeting_room', badge: false }] as const;

test('the rail has the rooms after the dashboards, and they do not count as one', async () => {
  const many = [...Array.from({ length: 19 }, (_, i) => ({ id: `d${i}`, name: `D${i}`, icon: 'home' as const, badge: false })), boards[1]];
  const rail = await mount<MhRail>('mh-rail', { boards: many, activeBoard: ROOMS_ID, editing: true });
  const names = [...rail.shadowRoot!.querySelectorAll('.boards .name')].map((n) => n.textContent);
  expect([names.at(-1), rail.shadowRoot!.querySelector('.new') !== null]).toEqual(['Kamers', true]);
  const gone = record<{ to: string }>(rail, 'navigate');
  [...rail.shadowRoot!.querySelectorAll<HTMLElement>('.boards button')].at(-1)!.click();
  expect(gone).toEqual([{ to: `board:${ROOMS_ID}` }]);
});

test('on a phone the rooms stand in the bar, or in the menu when there is no room', async () => {
  const bar = await mount<MhNavBar>('mh-nav-bar', { boards: [...boards], activeBoard: 'overview' });
  await settle(bar);
  const names = () => [...bar.shadowRoot!.querySelectorAll('.boards .name')].map((n) => n.textContent);
  expect(names()).toEqual(['Overzicht', 'Kamers']);
  // it does not fit any more
  const box = bar.shadowRoot!.querySelector<HTMLElement>('.boards')!;
  Object.defineProperty(box, 'scrollWidth', { value: 400, configurable: true });
  Object.defineProperty(box, 'clientWidth', { value: 300, configurable: true });
  bar.boards = [...boards].map((b) => ({ ...b }));
  await settle(bar);
  await settle(bar);
  expect(names()).toEqual(['Overzicht']);
  bar.shadowRoot!.querySelector<HTMLElement>('.more > button')!.click();
  await settle(bar);
  const gone = record<{ to: string }>(bar, 'navigate');
  const menu = bar.shadowRoot!.querySelector('mh-menu') as HTMLElement & { groups: { items: { id: string; label: string }[] }[] };
  expect(menu.groups[0]!.items.map((i) => i.label)).toEqual(['Kamers', 'Thema', 'Instellingen']);
  menu.dispatchEvent(new CustomEvent('select', { detail: { group: 'more', id: 'rooms' }, bubbles: true, composed: true }));
  expect(gone).toEqual([{ to: `board:${ROOMS_ID}` }]);
});

test('the bar shows where one is, also in the menu', async () => {
  const bar = await mount<MhNavBar>('mh-nav-bar', { boards: [boards[1]], activeBoard: ROOMS_ID });
  await settle(bar);
  expect(bar.shadowRoot!.querySelector('.boards .active .name')!.textContent).toBe('Kamers');
});

test('an alarm of a limit of a tile is told on the card of its room, and goes a minute after the value came back', async () => {
  vi.useFakeTimers();
  const s = await screen();
  s.smart.watch({ tiles: [{ spec: { kind: 'sensor', id: 't-limit', deviceId: 'bedroom-climate', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false, limits: { measure_temperature: { alarm: { below: 16 } } } }, sectionId: 'own:a' }], sections: [] });
  await s.set('bedroom-climate', 'measure_temperature', 15);
  expect(s.card('Slaapkamer').shadowRoot!.querySelector('.fact.danger')?.textContent!.trim()).toBe('Temperatuur onder 16 °C');
  expect(s.card('Woonkamer').shadowRoot!.querySelector('.fact.danger')).toBeNull();
  await s.set('bedroom-climate', 'measure_temperature', 17);
  expect(s.card('Slaapkamer').shadowRoot!.querySelector('.fact.danger')).not.toBeNull();
  vi.advanceTimersByTime(HOLD_MS);
  for (const el of s.cards()) await settle(el as never);
  expect(s.card('Slaapkamer').shadowRoot!.querySelector('.fact.danger')).toBeNull();
});
