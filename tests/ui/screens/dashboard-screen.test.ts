// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import '../../../src/ui/screens/dashboard-screen';
import { DIM_CLOSE_MS, MhDashboard, SWIPE_BACK_MS, SWIPE_SETTLE_MS } from '../../../src/ui/screens/dashboard-screen';
import type { DashboardStatus, UiContext } from '../../../src/ui/app/context';
import { NOTHING_FREE, type FreePlaces } from '../../../src/theme/css/free-places';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { BACKDROP_PARTS } from '../../../src/ui/part-names';
import type { HeroSpec } from '../../../src/dashboard/types';
import { boardFromDashboard, boardFromLayout, type BoardView } from '../../../src/layout/board';
import { ROOMS_ID, roomBoardId, type DashboardLayout, type SectionLayout, type TileLayout } from '../../../src/layout/types';
import type { PlanSpot } from '../../../src/plan/types';
import { board, flowTile, heroSection, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { deepText } from '../../helpers/deep';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhMenu } from '../../../src/ui/parts/menu';
import type { MhBoardSketch } from '../../../src/ui/screens/board-sketch';
import type { MhPlanSection } from '../../../src/ui/screens/plan-section';
import type { RailBoard } from '../../../src/ui/screens/rail';
import type { MhSection } from '../../../src/ui/screens/section';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { inside, mount, record, settle } from '../../helpers/mount';
import { planRoom, settled } from '../../helpers/plan-section';
import { aFloor, aSpot } from '../../helpers/plans';
import type { LayoutEdit } from '../../../src/layout/edit';
import { parseWidgetFile } from '../../../src/widgets/widget-file';
import { createSmartClock } from '../../../src/smart/clock';
import type { ScreenKind } from '../../../src/smart/screens';
import { camper } from '../../helpers/camper';
import { createFileLookup } from '../../../src/files/resolve';
import type { SeenFile } from '../../../src/files/types';
import { BUILT_IN } from '../../../src/theme/look';
import { lightMapOf, lightText, shownVeil, type LightMap } from '../../../src/theme/photo-light';
import { overPhoto, overPhotoTokens, styleOf } from '../../../src/theme/styles';
import type { MhBackdrop } from '../../../src/ui/backdrop';
import { coloursOn, veilUnder } from '../../../src/ui/model/backdrop-view';
import { fakeFiles, filesContext } from '../../helpers/files';
import { drawn, eveningLake, whiteBeach, type Picture } from '../../helpers/light-photos';
import { backdrop } from '../../helpers/photos';
import { structure } from '../../helpers/structure';
import '../../helpers/shadow-focus';

afterEach(() => { document.body.replaceChildren(); });

async function setup(props: Record<string, unknown> = {}, status: Partial<DashboardStatus> = {}) {
  const fake = camper(status);
  const element = await mount<MhDashboard>('mh-dashboard', { ctx: fake.ctx, board: boardFromDashboard(fake.dashboard, 'overview'), phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', connecting: false, activePanel: 'none', ...props });
  return { ...fake, element };
}
const text = (element: Element) => element.shadowRoot!.textContent ?? '';
const all = (element: Element, selector: string) => [...element.shadowRoot!.querySelectorAll(selector)];

test('the ready dashboard shows the hero and every section', async () => {
  const { element } = await setup();
  expect(all(element, 'mh-hero')).toHaveLength(1);
  expect(all(element, 'mh-section')).toHaveLength(7);
  const left = all(element, '.col')[0]!;
  expect([...left.querySelectorAll('mh-section')].map((s) => (s as HTMLElement & { section: { kind: string } }).section.kind)).toEqual(['lights', 'switches']);
});

test('the hero is told how close together everything stands, as every section is', async () => {
  const { element } = await setup({ density: 'compact' });
  const densities = () => new Set(all(element, 'mh-hero, mh-section').map((block) => `${block.localName} ${(block as HTMLElement & { density: string }).density}`));
  expect(densities()).toEqual(new Set(['mh-hero compact', 'mh-section compact']));
  element.density = 'phone';
  await settle(element);
  expect(densities()).toEqual(new Set(['mh-hero phone', 'mh-section phone']));
});

test('while loading there is a skeleton and the chip says Verbinden…', async () => {
  const { element } = await setup({ phase: 'loading', connecting: true, board: null });
  expect(all(element, 'mh-skeleton')).toHaveLength(1);
  expect(all(element, 'mh-section')).toHaveLength(0);
  const header = inside(element, 'mh-header');
  expect(header.shadowRoot!.textContent).toContain('Verbinden…');
});

test('an unreachable start shows the empty state with both actions', async () => {
  const { element } = await setup({ phase: 'unreachable', board: null }, { route: null });
  expect(inside(element, 'mh-empty-state').getAttribute('heading')).toBe('Geen verbinding met je Homey');
  const retries = record(element, 'retry');
  const changes = record(element, 'change-connection');
  const buttons = all(element, 'mh-empty-state mh-button') as HTMLElement[];
  buttons[0]!.shadowRoot!.querySelector('button')!.click();
  buttons[1]!.shadowRoot!.querySelector('button')!.click();
  expect(retries).toHaveLength(1);
  expect(changes).toHaveLength(1);
});

test('a hub without devices and a key without the right each have their own empty state', async () => {
  const empty = await setup({ emptyReason: 'no-devices' });
  expect(inside(empty.element, 'mh-empty-state').getAttribute('heading')).toBe('Nog geen apparaten');
  document.body.replaceChildren();
  const noRight = await setup({ emptyReason: 'no-right' });
  expect(inside(noRight.element, 'mh-empty-state').getAttribute('heading')).toBe('Geen apparaten te zien');
  expect(text(noRight.element) + inside(noRight.element, 'mh-empty-state').textContent).toContain('Deze sleutel mag geen apparaten bekijken');
});

test('the offline banner is an alert with a retry button', async () => {
  const { element } = await setup({ banner: 'offline' }, { route: null });
  const banner = inside(element, 'mh-banner');
  expect(banner.shadowRoot!.querySelector('[role="alert"]')).not.toBeNull();
  expect(banner.getAttribute('tone')).toBe('error');
  const retries = record(element, 'retry');
  (banner.querySelector('mh-button') as HTMLElement).shadowRoot!.querySelector('button')!.click();
  expect(retries).toHaveLength(1);
});

test('the restored banner says Weer verbonden', async () => {
  const { element } = await setup({ banner: 'restored' });
  const banner = inside(element, 'mh-banner');
  expect(banner.getAttribute('tone')).toBe('ok');
  expect(banner.getAttribute('heading')).toBe('Weer verbonden');
});

test('the flows section explains itself when flows cannot be started', async () => {
  const { element } = await setup({}, { canStartFlows: false });
  const flows = all(element, 'mh-section').find((s) => (s as HTMLElement & { section: { kind: string } }).section.kind === 'flows') as HTMLElement & { note: string };
  expect(flows.note).toBe('Deze sleutel mag geen flows starten.');
});

test('a page of the app on the hub says what to do with flows that cannot be started', async () => {
  const { element } = await setup({}, { canStartFlows: false, served: true });
  const flows = all(element, 'mh-section').find((s) => (s as HTMLElement & { section: { kind: string } }).section.kind === 'flows') as HTMLElement & { note: string };
  expect(flows.note).toBe('De grijze flows kunnen hier niet starten. Geef ze een knop met de flowkaart van Expressive Home, of voeg een sleutel toe in de instellingen van de app op je Homey.');
});

test('a section with only buttons has nothing to explain, unless a flow is off', async () => {
  const buttons = boardFromLayout(board('d-1', [ownSection('own:a', [flowTile('t-1', 'button:film'), flowTile('t-2', 'button:nacht')])]), camper().snapshot, 'nl');
  const note = async (off: boolean, more: ReturnType<typeof flowTile>[] = []) => {
    const flows = [{ id: 'button:film', name: 'Film', kind: 'flow' as const, startable: true }, { id: 'button:nacht', name: 'Nacht', kind: 'flow' as const, startable: !off }, { id: 'f1', name: 'Uit', kind: 'flow' as const, startable: true }];
    const fake = await setup({}, { canStartFlows: false, served: true });
    fake.ctx.store.load({ ...camper().snapshot, flows });
    const view = boardFromLayout(board('d-1', [ownSection('own:a', [flowTile('t-1', 'button:film'), flowTile('t-2', 'button:nacht'), ...more])]), { ...camper().snapshot, flows }, 'nl');
    Object.assign(fake.element, { board: view });
    await settle(fake.element);
    return (all(fake.element, 'mh-section')[0] as HTMLElement & { note: string }).note;
  };
  expect(buttons.left).toBeDefined();
  const refused = await setup({}, { canStartFlows: false, served: true });
  refused.ctx.store.load({ ...camper().snapshot, flowAccess: 'refused' });
  Object.assign(refused.element, { density: 'compact' });
  await settle(refused.element);
  const section = all(refused.element, 'mh-section').find((s) => (s as HTMLElement & { section: { kind: string } }).section.kind === 'flows') as HTMLElement & { note: string };
  expect(section.note).toBe('De Homey accepteert de sleutel voor flows niet meer. Maak een nieuwe: zie in de Homey-app de instellingen van Expressive Home.');
  expect(await note(false)).toBe('');
  expect(await note(true)).toBe('Een grijze knop hoort bij een flow die in Homey uitstaat.');
  expect(await note(true, [flowTile('t-3', 'f1')])).toMatch(/^De grijze flows .* Een grijze knop hoort bij een flow die in Homey uitstaat\.$/);
});

test('the rail marks the open panel', async () => {
  const { element } = await setup({ activePanel: 'theme' });
  const rail = inside(element, 'mh-rail');
  const current = rail.shadowRoot!.querySelector('[aria-current="page"]');
  expect(current?.textContent).toContain('Thema');
  const moves = record<{ to: string }>(element, 'navigate');
  ([...rail.shadowRoot!.querySelectorAll('button')].at(-1) as HTMLElement).click();
  expect(moves).toEqual([{ to: 'settings' }]);
});

test('kiosk mode: the bars know it, the labels at the top open nothing, another connection cannot be chosen, and text cannot be selected', async () => {
  const kiosk = { kiosk: true, canArrange: false, canControl: false } as const;
  const { element } = await setup({}, kiosk);
  const rail = inside(element, 'mh-rail') as HTMLElement & { kiosk: boolean };
  const header = inside(element, 'mh-header') as HTMLElement & { kiosk: boolean };
  expect([rail.kiosk, header.kiosk, element.shadowRoot!.querySelector('.app')!.classList.contains('kiosk')]).toEqual([true, true, true]);
  const chip = (root: Element, name: string) => [...root.shadowRoot!.querySelectorAll('mh-chip')].find((c) => c.textContent?.includes(name))!;
  expect(chip(header, 'Alleen bekijken').hasAttribute('interactive')).toBe(false);
  document.body.replaceChildren();
  const phone = await setup({ density: 'phone' }, kiosk);
  expect((inside(phone.element, 'mh-nav-bar') as HTMLElement & { kiosk: boolean }).kiosk).toBe(true);
  document.body.replaceChildren();
  const unreachable = await setup({ phase: 'unreachable', board: null }, { ...kiosk, route: null });
  expect(all(unreachable.element, 'mh-empty-state mh-button').map((b) => b.textContent?.trim())).toEqual(['Nu proberen']);
  document.body.replaceChildren();
  // without it, all as it was
  const plain = await setup();
  const plainRail = inside(plain.element, 'mh-rail') as HTMLElement & { kiosk: boolean };
  expect([plainRail.kiosk, (inside(plain.element, 'mh-header') as HTMLElement & { kiosk: boolean }).kiosk, plain.element.shadowRoot!.querySelector('.app')!.classList.contains('kiosk')]).toEqual([false, false, false]);
  document.body.replaceChildren();
  const useOnly = await setup({}, { canControl: false });
  expect(chip(inside(useOnly.element, 'mh-header'), 'Alleen bekijken').hasAttribute('interactive')).toBe(true);
  document.body.replaceChildren();
  const demo = await setup({}, { ...kiosk, canControl: true, demo: true });
  expect(chip(inside(demo.element, 'mh-header'), 'Voorbeeld').hasAttribute('interactive')).toBe(false);
});

test('the header greets and shows the route', async () => {
  const { element } = await setup();
  const header = inside(element, 'mh-header');
  expect(header.shadowRoot!.querySelector('h1')!.textContent).toMatch(/^Goede(morgen|middag|navond|nacht)$/);
  expect(header.shadowRoot!.textContent).toContain('Lokaal verbonden');
});

// ----- boards and the edit mode -----

type SectionEl = HTMLElement & { section: { id: string; kind: string; name?: string | null }; note: string; editing: boolean };
const column = (element: Element, index: number) => [...all(element, '.col')[index]!.children].map((child) =>
  (child.tagName === 'MH-HERO' ? (child as HTMLElement & { sectionId: string }).sectionId : child.tagName === 'MH-SECTION' ? (child as SectionEl).section.id : child.className));
const view = (layout: DashboardLayout): BoardView => boardFromLayout(layout, camper().snapshot, 'nl');
const ownBoard = () => board('d-1', [
  ownSection('own:a', [sensorTile('t-1', 'device-13')], { name: 'Binnen' }), heroSection('hero:d-1', null, 'right'), ownSection('own:b', [flowTile('t-2', 'flow-1')], { column: 'right' }),
]);

test('the automatic camper looks as in round 1C', async () => {
  const { element } = await setup();
  expect(column(element, 0)).toEqual(['hero:main', 'type:lights', 'type:switches']);
  expect(column(element, 1)).toEqual(['type:climate', 'type:water', 'type:security', 'type:other', 'type:flows']);
  expect(all(element, 'mh-edit-bar')).toHaveLength(0);
  expect(all(element, '.add-slot')).toHaveLength(0);
});

test('an own board draws its columns and order, with the hero in the right column', async () => {
  const { element } = await setup({ board: view(ownBoard()) });
  expect(column(element, 0)).toEqual(['own:a']);
  expect(column(element, 1)).toEqual(['hero:d-1', 'own:b']);
  expect(deepText(all(element, 'mh-section')[0]!)).toContain('Binnen');
});

test('a section with a flow shows the missing right', async () => {
  const { element } = await setup({ board: view(ownBoard()) }, { canStartFlows: false });
  const notes = (all(element, 'mh-section') as SectionEl[]).map((section) => [section.section.id, section.note]);
  expect(notes).toEqual([['own:a', ''], ['own:b', 'Deze sleutel mag geen flows starten.']]);
});

test('of flows that are not on this screen nothing is said; where the dashboard is arranged they are, and so is why they cannot be started', async () => {
  let screen: ScreenKind = 'laptop';
  const { element, ctx } = await setup({ board: view(board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13'), { ...flowTile('t-2', 'flow-1'), screens: ['phone'] }])])) }, { canStartFlows: false });
  const [section] = all(element, 'mh-section') as MhSection[];
  const smart = createSmartClock({ store: ctx.store, t: () => ctx.t, screen: () => screen });
  onTestFinished(() => { smart.dispose(); });
  smart.watch({ tiles: section!.section.tiles.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [{ id: 'own:a', tileIds: ['t-1', 't-2'] }] });
  const note = async (props: Partial<MhDashboard> = {}) => {
    Object.assign(element, props);
    await settle(element);
    return section!.note;
  };
  const why = 'Deze sleutel mag geen flows starten.';
  expect(await note({ ctx: { ...ctx, smart } })).toBe('');
  expect(await note({ editing: true })).toBe(why);
  expect(await note({ editing: false, density: 'phone', sizing: true })).toBe(why);
  expect(await note({ sizing: false })).toBe('');
  // and it follows what the screen is
  screen = 'phone';
  smart.refresh();
  expect(await note()).toBe(why);
});

test('while editing there is an edit bar, and every column ends with Sectie toevoegen', async () => {
  const { element } = await setup({ board: view(ownBoard()), editing: true, canUndo: true, firstTime: false, boardName: 'Buiten' });
  const bar = inside(element, 'mh-edit-bar') as HTMLElement & { boardName: string; canUndo: boolean };
  expect([bar.boardName, bar.canUndo]).toEqual(['Buiten', true]);
  expect(column(element, 0)).toEqual(['own:a', 'add-slot']);
  expect(column(element, 1)).toEqual(['hero:d-1', 'own:b', 'add-slot']);
  const opens = record(element, 'open-section-dialog');
  const slots = all(element, '.add-slot') as HTMLElement[];
  expect(slots[0]!.textContent!.trim()).toBe('Sectie toevoegen');
  slots[0]!.click();
  slots[1]!.click();
  expect(opens).toEqual([{ sectionId: null, column: 'left' }, { sectionId: null, column: 'right' }]);
  expect((all(element, 'mh-section') as SectionEl[]).every((section) => section.editing)).toBe(true);
});

test('with one column everything stands left, but while editing both columns are there', async () => {
  const layout = board('d-1', [ownSection('own:a', [], { column: 'right' })]);
  const { element } = await setup({ board: view(layout) });
  expect(column(element, 0)).toEqual(['own:a']);
  expect(column(element, 1)).toEqual([]);
  element.editing = true;
  await settle(element);
  expect(column(element, 0)).toEqual(['add-slot']);
  expect(column(element, 1)).toEqual(['own:a', 'add-slot']);
});

test('a hero with nothing to show appears only while editing', async () => {
  const empty = { id: 'd-1', left: [{ type: 'hero', id: 'hero:d-1', hero: null as HeroSpec | null }], right: [] } as BoardView;
  const { element } = await setup({ board: empty });
  expect(all(element, 'mh-hero')).toHaveLength(0);
  element.editing = true;
  await settle(element);
  const hero = inside(element, 'mh-hero');
  expect(deepText(hero)).toContain('Blikvanger');
  expect(deepText(hero)).toContain('Deze Homey heeft niets voor een automatische blikvanger.');
});

test('sections keep their element when they move to the other column, and tiles when they move to another section', async () => {
  const layout = ownBoard();
  const { element } = await setup({ board: view(layout) });
  const sectionA = (all(element, 'mh-section') as SectionEl[]).find((el) => el.section.id === 'own:a')!;
  const tile = sectionA.shadowRoot!.querySelector('mh-sensor-tile');
  expect(tile).not.toBeNull();
  const moved = board('d-1', [{ ...layout.sections![0]!, column: 'right' }, ...layout.sections!.slice(1)]);
  element.board = view(moved);
  await settle(element);
  expect((all(element, 'mh-section') as SectionEl[]).find((el) => el.section.id === 'own:a')).toBe(sectionA);
  expect(sectionA.shadowRoot!.querySelector('mh-sensor-tile')).toBe(tile);
  // and the tile to the other section
  const [a, hero, b] = layout.sections!;
  element.board = view(board('d-1', [{ ...a!, tiles: [] }, hero!, { ...b!, tiles: [...a!.tiles, ...b!.tiles] }]));
  await settle(element);
  const sectionB = (all(element, 'mh-section') as SectionEl[]).find((el) => el.section.id === 'own:b')!;
  await settle(sectionB as unknown as { updateComplete: Promise<unknown> });
  expect(sectionB.shadowRoot!.querySelector('mh-sensor-tile')).toBe(tile);
});

test('a tile that changed kind gets another element', async () => {
  const { element } = await setup({ board: view(ownBoard()) });
  const changed = view(ownBoard());
  const first = changed.left[0]!;
  if (first.type === 'section') first.section.tiles = [{ kind: 'generic', id: 't-1', deviceId: 'device-13', size: 'single', capabilityId: null }];
  element.board = changed;
  await settle(element);
  const sectionA = all(element, 'mh-section')[0]!;
  expect([sectionA.shadowRoot!.querySelectorAll('mh-sensor-tile').length, sectionA.shadowRoot!.querySelectorAll('mh-generic-tile').length]).toEqual([0, 1]);
});

test('the rail gets the dashboards and the edit mode', async () => {
  const boards = [{ id: 'overview', name: 'Overzicht', icon: 'dashboard', badge: false }, { id: 'd-1', name: 'Buiten', icon: 'deck', badge: false }];
  const { element } = await setup({ boards, editing: true, board: view(ownBoard()) });
  const rail = inside(element, 'mh-rail') as HTMLElement & { boards: unknown; activeBoard: string; editing: boolean };
  expect([rail.boards, rail.activeBoard, rail.editing]).toEqual([boards, 'd-1', true]);
});

test('the hero of a board has the colour of its own section', async () => {
  const { element } = await setup({ board: view(overview([heroSection('hero:main')])), sectionSeeds: { 'hero:main': '#a6422a', 'hero:d-1': '#3a5ba9' } });
  expect((inside(element, 'mh-hero') as HTMLElement & { seed: string }).seed).toBe('#a6422a');
  element.board = view(ownBoard());
  await settle(element);
  expect((inside(element, 'mh-hero') as HTMLElement & { seed: string }).seed).toBe('#3a5ba9');
});

// ----- the menu of a tile and of a section -----

const multi = tileLayout({ kind: 'multi', id: 't-m', deviceId: 'device-3', size: 'wide', capabilityIds: ['measure_starlink_download', 'measure_starlink_upload', 'measure_starlink_latency'] });
const lamp = tileLayout({ kind: 'light', id: 't-l', deviceId: 'device-1', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' });
const menuBoard = () => board('d-1', [
  ownSection('own:a', [sensorTile('t-1', 'device-13', 'measure_temperature', { label: 'Binnen' }), lamp, multi], { name: 'Kamer', icon: 'weekend' }),
  heroSection('hero:d-1', null, 'right'), ownSection('own:b', [flowTile('t-2', 'flow-1')], { name: 'Buiten', column: 'right' }), ownSection('own:c', [], { name: 'Leeg', column: 'right' }),
]);

async function editing(layout = menuBoard()) {
  const s = await setup({ board: view(layout), editing: true });
  const edits = record<{ edit: LayoutEdit }>(s.element, 'layout-edit');
  const tile = (id: string) => (all(s.element, 'mh-section') as HTMLElement[]).flatMap((section) => [...section.shadowRoot!.querySelectorAll<HTMLElement & { spec: { id: string } }>('.tiles > *')]).find((el) => el.spec?.id === id)!;
  const openMenu = async (id: string) => {
    tile(id).dispatchEvent(new CustomEvent('tile-menu', { detail: { tileId: id }, bubbles: true, composed: true }));
    await settle(s.element);
  };
  const menu = () => s.element.shadowRoot!.querySelector<MhMenu>('mh-menu.tile-menu')!;
  const shown = () => menu().groups.map((g) => [g.title, ...(g.kind === 'items' ? g.items.map((i) => `${i.label}${i.disabled ? ' (uit)' : ''}${i.checked ? ' ✓' : ''}`) : [])]);
  const choose = async (group: string, id: string) => {
    menu().dispatchEvent(new CustomEvent('select', { detail: { group, id }, bubbles: true, composed: true }));
    await settle(s.element);
  };
  return { ...s, edits, tile, openMenu, menu, shown, choose };
}

test('the tile menu has settings, size, forward, back, move to and remove', async () => {
  const e = await editing();
  expect(e.menu().open).toBe(false);
  await e.openMenu('t-l');
  expect(e.menu().open).toBe(true);
  expect(e.menu().label).toBe('Menu van Badkamer'.replace('Badkamer', e.snapshot.devices['device-1']!.name));
  expect(e.shown()).toEqual([
    [e.snapshot.devices['device-1']!.name, 'Tegel instellen…'], ['Formaat', 'Enkel, zonder schuif', 'Breed, met schuif ✓', '3 kolommen', 'Volle breedte (4)'],
    ['', 'Naar voren', 'Naar achteren', 'Verplaatsen naar…'], ['', 'Weghalen'],
  ]);
  // a second tap on the tile closes it again
  await e.openMenu('t-l');
  expect(e.menu().open).toBe(false);
});

test('the menu carries the own name of the tile, and its settings can be opened', async () => {
  const e = await editing();
  const opens = record(e.element, 'open-tile');
  await e.openMenu('t-1');
  expect(e.shown()[0]).toEqual(['Binnen', 'Tegel instellen…']);
  expect(e.shown()[1]).toEqual(['Formaat', 'Enkel ✓', 'Breed', '3 kolommen', 'Volle breedte (4)']);
  await e.choose('tile', 'settings');
  expect(opens).toEqual([{ tileId: 't-1' }]);
  expect(e.menu().open).toBe(false);
});

test('a flow has no settings and has width options; a multi-value tile cannot be single', async () => {
  const e = await editing();
  await e.openMenu('t-2');
  expect(e.shown()).toEqual([
    ['Flow 1', 'Tonen als…'], ['Breedte', 'Standaard ✓', 'Smal (1)', 'Breed (2)', '3 kolommen', 'Volle breedte (4)'],
    ['', 'Naar voren (uit)', 'Naar achteren (uit)', 'Verplaatsen naar…'], ['', 'Weghalen'],
  ]);
  await e.openMenu('t-m');
  expect(e.shown()[1]).toEqual(['Formaat', 'Enkel (uit)', 'Breed ✓', '3 kolommen', 'Volle breedte (4)']);
});

test('choosing a size sets it', async () => {
  const e = await editing();
  await e.openMenu('t-l');
  await e.choose('size', 'single');
  expect(e.edits).toEqual([{ edit: { type: 'set-tile', dashboardId: 'd-1', tileId: 't-l', patch: { size: 'single' } } }]);
});

test('forward is disabled for the first tile and back for the last', async () => {
  const e = await editing();
  await e.openMenu('t-1');
  expect(e.shown()[2]).toEqual(['', 'Naar voren (uit)', 'Naar achteren', 'Verplaatsen naar…']);
  await e.choose('move', 'back');
  await e.openMenu('t-m');
  expect(e.shown()[2]).toEqual(['', 'Naar voren', 'Naar achteren (uit)', 'Verplaatsen naar…']);
  await e.choose('move', 'forward');
  expect(e.edits).toEqual([
    { edit: { type: 'move-tile', dashboardId: 'd-1', tileId: 't-1', toSectionId: 'own:a', index: 1 } },
    { edit: { type: 'move-tile', dashboardId: 'd-1', tileId: 't-m', toSectionId: 'own:a', index: 1 } },
  ]);
});

test('move to lists the sections and moves the tile to the end of the chosen one', async () => {
  const e = await editing();
  await e.openMenu('t-1');
  await e.choose('move', 'to');
  expect(e.menu().open).toBe(true);
  expect(e.shown()).toEqual([['', 'Terug'], ['Binnen verplaatsen naar', 'Kamer ✓', 'Buiten', 'Leeg']]);
  expect(e.menu().groups[1]).toMatchObject({ items: [{ icon: 'weekend' }, { icon: 'view_agenda' }, { icon: 'view_agenda' }] });
  await e.choose('back', 'back');
  expect(e.shown()[0]).toEqual(['Binnen', 'Tegel instellen…']);
  await e.choose('move', 'to');
  await e.choose('section', 'own:b');
  expect(e.edits).toEqual([{ edit: { type: 'move-tile', dashboardId: 'd-1', tileId: 't-1', toSectionId: 'own:b', index: 1 } }]);
  expect(e.menu().open).toBe(false);
});

test('a keyboard move is announced and keeps the focus on the tile', async () => {
  const e = await editing();
  await e.openMenu('t-1');
  await e.choose('move', 'to');
  await e.choose('section', 'own:b');
  const [a, hero, b, c] = menuBoard().sections!;
  e.element.board = view(board('d-1', [{ ...a!, tiles: a!.tiles.slice(1) }, hero!, { ...b!, tiles: [...b!.tiles, a!.tiles[0]!] }, c!]));
  await settle(e.element);
  for (const section of all(e.element, 'mh-section')) await settle(section as unknown as { updateComplete: Promise<unknown> });
  await settle(e.element);
  expect(inside(e.element, '[aria-live="polite"]').textContent).toBe('Binnen staat nu op plek 2 van 2 in Buiten.');
  const focused = (): Element | null => { let active = document.activeElement; while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement; return active; };
  expect(focused()?.getRootNode()).toBe(e.tile('t-1').shadowRoot);
});

test('removing a tile from its menu', async () => {
  const e = await editing();
  await e.openMenu('t-2');
  await e.choose('remove', 'remove');
  expect(e.edits).toEqual([{ edit: { type: 'remove-tile', dashboardId: 'd-1', tileId: 't-2' } }]);
});

test('Escape closes the menu and puts the focus back on the tile', async () => {
  const e = await editing();
  await e.openMenu('t-1');
  e.menu().dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  await settle(e.element);
  await settle(e.element);
  expect(e.menu().open).toBe(false);
  expect(e.tile('t-1').shadowRoot!.activeElement).not.toBeNull();
});

test('the menu closes when its tile disappears or the edit mode ends', async () => {
  const e = await editing();
  await e.openMenu('t-1');
  const [a, ...rest] = menuBoard().sections!;
  e.element.board = view(board('d-1', [{ ...a!, tiles: a!.tiles.slice(1) }, ...rest]));
  await settle(e.element);
  await settle(e.element);
  expect(e.menu().open).toBe(false);
  await e.openMenu('t-l');
  e.element.editing = false;
  await settle(e.element);
  await settle(e.element);
  expect(e.element.shadowRoot!.querySelector<MhMenu>('mh-menu.tile-menu')?.open ?? false).toBe(false);
});

describe('a tile on a floor plan, while arranging', () => {
  beforeEach(() => { planRoom({ w: 1000, h: 400 }); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const onPlan = (tile: TileLayout, ...at: PlanSpot[]): TileLayout => ({ ...tile, at });
  const temperature = (id: string, label: string) => sensorTile(id, 'device-13', 'measure_temperature', { label });
  /** Two that lie so close together that no zoom takes them apart, one with two places, one on another floor and one beneath the plan. */
  const planBoard = (tiles: TileLayout[] = [
    onPlan(temperature('t-1', 'Binnen'), aSpot({ x: 100 }), aSpot({ x: 900 })), onPlan(temperature('t-2', 'Buiten'), aSpot({ x: 500 })), onPlan(temperature('t-3', 'Zolder'), aSpot({ x: 503 })), sensorTile('t-4', 'device-13', 'measure_temperature', { label: 'Los' }),
    onPlan(temperature('t-5', 'Boven'), aSpot({ floor: 'f-up' })),
  ]) => board('d-1', [ownSection('own:a', tiles, { plan: { floors: [aFloor(), aFloor('f-up')] }, name: 'Huis' }), ownSection('own:b', [flowTile('t-9', 'flow-1')], { name: 'Buiten', column: 'right' })]);

  async function arranging() {
    const e = await editing(planBoard());
    const section = () => all(e.element, 'mh-section')[0] as MhSection;
    const plan = () => section().shadowRoot!.querySelector<MhPlanSection>('mh-plan-section')!;
    const quiet = async () => { await settle(e.element); await settled(section()); if (plan()) await settled(plan()); await settle(e.element); };
    const inPlan = (selector: string) => [...plan().shadowRoot!.querySelectorAll<HTMLElement>(selector)];
    const button = (id: string) => inPlan('mh-plan-point').find(({ dataset }) => dataset['id'] === id)!.shadowRoot!.querySelector<HTMLElement>('.touch')!;
    const tap = async (on: HTMLElement) => { on.focus(); on.click(); await quiet(); };
    const close = async () => { e.menu().dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })); await quiet(); };
    const pick = async (group: string, id: string) => { await e.choose(group, id); await quiet(); };
    const redraw = async (tiles: TileLayout[]) => { e.element.board = view(planBoard(tiles)); await quiet(); };
    await quiet();
    return { ...e, section, plan, inPlan, button, tap, close, pick, redraw, quiet };
  }

  test('has the menu of a tile at its point, and the point has the focus again after it', async () => {
    const e = await arranging();
    await e.tap(e.button('t-1@0'));
    expect([e.menu().open, e.menu().label, e.menu().anchor]).toEqual([true, 'Menu van Binnen', e.button('t-1@0')]);
    expect(e.shown().map(([title]) => title)).toEqual(['Binnen', 'Formaat', '', '']);
    e.button('t-1@0').blur();
    await e.close();
    expect([e.menu().open, deepActiveElement()]).toEqual([false, e.button('t-1@0')]);
    // a second tap closes it as well, and of a tile with two places it is at the one that was tapped
    await e.tap(e.button('t-1@1'));
    expect([e.menu().open, e.menu().anchor]).toEqual([true, e.button('t-1@1')]);
    await e.tap(e.button('t-1@1'));
    expect(e.menu().open).toBe(false);
    // beneath the plan nothing is different
    await e.openMenu('t-4');
    expect([e.menu().open, e.menu().anchor]).toEqual([true, e.tile('t-4')]);
  });

  test('stands right under what was tapped', async () => {
    const e = await arranging();
    vi.spyOn(e.button('t-1@0'), 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 100, y: 200, width: 48, height: 48 }));
    vi.spyOn(e.element.shadowRoot!.querySelector('main')!, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 80, y: 0, width: 1000, height: 900 }));
    await e.tap(e.button('t-1@0'));
    const { style } = e.element.shadowRoot!.querySelector<HTMLElement>('.menu-anchor')!;
    expect([style.getPropertyValue('--_top'), style.getPropertyValue('--_right')]).toEqual(['248px', '932px']);
  });

  test('can be set, moved and taken away from there', async () => {
    const e = await arranging();
    const opens = record(e.element, 'open-tile');
    await e.tap(e.button('t-1@0'));
    await e.pick('tile', 'settings');
    // the window gives the focus back to what had it as it opened
    expect([opens, deepActiveElement()]).toEqual([[{ tileId: 't-1' }], e.button('t-1@0')]);
    await e.tap(e.button('t-1@0'));
    await e.pick('move', 'back');
    await e.tap(e.button('t-1@0'));
    await e.pick('remove', 'remove');
    expect(e.edits.map(({ edit }) => edit)).toEqual([{ type: 'move-tile', dashboardId: 'd-1', tileId: 't-1', toSectionId: 'own:a', index: 1 }, { type: 'remove-tile', dashboardId: 'd-1', tileId: 't-1' }]);
  });

  test('has the focus after it was moved, and so has what stands there after one was taken away', async () => {
    const e = await arranging();
    const tiles = planBoard().sections![0]!.tiles;
    await e.tap(e.button('t-1@0'));
    await e.pick('move', 'back');
    (deepActiveElement() as HTMLElement | null)?.blur();
    await e.redraw([tiles[1]!, tiles[0]!, ...tiles.slice(2)]);
    expect([inside(e.element, '[aria-live="polite"]').textContent, deepActiveElement()]).toEqual(['Binnen staat nu op plek 2 van 5 in Huis.', e.button('t-1@0')]);
    (deepActiveElement() as HTMLElement).blur();
    await e.redraw(tiles.slice(1));
    await e.element.focusTileAt('own:a', 0);
    // one that lies in a bundle is seen as that
    expect(deepActiveElement()).toBe(e.inPlan('.bundle')[0]);
    // of one on a floor that is not shown there is nothing to see: the place to add a tile has it
    (deepActiveElement() as HTMLElement).blur();
    await e.element.focusTileAt('own:a', 3);
    expect(deepActiveElement()).toBe(e.section().shadowRoot!.querySelector('.add-slot'));
  });

  test('that was chosen from a bundle gives the focus back to that', async () => {
    const e = await arranging();
    const [bundle] = e.inPlan('.bundle');
    await e.tap(bundle!);
    e.inPlan('mh-menu')[0]!.dispatchEvent(new CustomEvent('select', { detail: { group: 'bundle', id: 't-3@0' } }));
    await e.quiet();
    expect([e.menu().open, e.menu().label]).toEqual([true, 'Menu van Zolder']);
    (deepActiveElement() as HTMLElement | null)?.blur();
    await e.close();
    expect(deepActiveElement()).toBe(bundle);
    // who came to the point itself, by what is read out, comes back there
    await e.tap(e.button('t-3@0'));
    (deepActiveElement() as HTMLElement | null)?.blur();
    await e.close();
    expect(deepActiveElement()).toBe(e.button('t-3@0'));
  });
});

const sectionGroups = (element: HTMLElement) => (element.shadowRoot!.querySelector('mh-section-menu') as HTMLElement & { groups: MhMenu['groups'] }).groups;
const labels = (group: MhMenu['groups'][number]) => (group.kind === 'items' ? group.items.map((i) => `${i.label}${i.disabled ? ' (uit)' : ''}`) : []);
const chooseIn = async (element: Element, e: { element: MhDashboard }, group: string, id: string) => {
  element.shadowRoot!.querySelector('mh-section-menu')!.dispatchEvent(new CustomEvent('select', { detail: { group, id }, bubbles: true, composed: true }));
  await settle(e.element);
};

test('the section menu has the layout group only while editing', async () => {
  const e = await editing();
  const [a, b] = all(e.element, 'mh-section') as HTMLElement[];
  expect(sectionGroups(a!)[0]).toMatchObject({ id: 'layout', title: 'Indeling' });
  expect(labels(sectionGroups(a!)[0]!)).toEqual(['Naam en icoon…', 'Tonen als…', 'Omhoog (uit)', 'Omlaag (uit)', 'Naar de andere kolom', 'Sectie weghalen']);
  expect(labels(sectionGroups(b!)[0]!)).toEqual(['Naam en icoon…', 'Tonen als…', 'Omhoog', 'Omlaag', 'Naar de andere kolom', 'Sectie weghalen']);
  expect(sectionGroups(a!).map((g) => g.id)).toEqual(['layout', 'display', 'colour', 'seed']);
  e.element.editing = false;
  await settle(e.element);
  await settle(a as unknown as { updateComplete: Promise<unknown> });
  expect(sectionGroups(a!).map((g) => g.id)).toEqual(['colour', 'seed']);
});

test('up and down move a section within its column; other column moves it across', async () => {
  const e = await editing();
  const [a, b] = all(e.element, 'mh-section') as HTMLElement[];
  await chooseIn(b!, e, 'layout', 'up');
  await chooseIn(b!, e, 'layout', 'down');
  await chooseIn(a!, e, 'layout', 'other');
  expect(e.edits.map((x) => x.edit)).toEqual([
    { type: 'move-section', dashboardId: 'd-1', sectionId: 'own:b', column: 'right', index: 0 },
    { type: 'move-section', dashboardId: 'd-1', sectionId: 'own:b', column: 'right', index: 2 },
    { type: 'move-section', dashboardId: 'd-1', sectionId: 'own:a', column: 'right', index: 0 },
  ]);
});

test('a flow button and a section say when they are shown from their menu', async () => {
  const e = await editing();
  const opens = record(e.element, 'open-show');
  await e.openMenu('t-2');
  await e.choose('tile', 'show');
  const [, b] = all(e.element, 'mh-section') as HTMLElement[];
  expect(labels(sectionGroups(b!)[0]!).slice(0, 2)).toEqual(['Naam en icoon…', 'Tonen als…']);
  await chooseIn(b!, e, 'layout', 'show');
  expect(opens).toEqual([{ kind: 'tile', id: 't-2' }, { kind: 'section', id: 'own:b' }]);
  expect(labels(sectionGroups(inside(e.element, 'mh-hero'))[0]!)).not.toContain('Tonen als…');
});

test('a section asks for the window of the photo behind it from its menu, and knows how many others have one', async () => {
  const e = await editing();
  const [a, b] = all(e.element, 'mh-section') as HTMLElement[];
  const choice = (section: HTMLElement) => {
    const group = sectionGroups(section)[0]!;
    return group.kind === 'items' ? group.items.find((item) => item.id === 'backdrop') : undefined;
  };
  // there is nothing to choose from on a page without files
  expect([choice(a!), choice(b!)]).toEqual([undefined, undefined]);
  e.element.ctx = { ...e.element.ctx, files: filesContext(fakeFiles([{ name: 'tuin' }])) };
  await settle(e.element);
  const opens = record(e.element, 'open-backdrop');
  await chooseIn(b!, e, 'layout', 'backdrop');
  expect(opens).toEqual([{ kind: 'section', sectionId: 'own:b' }]);

  e.element.board = view(board('d-1', ['s1', 's2', 's3', 's4', 's5'].map((id, i) => ownSection(id, [], i === 4 ? {} : { backdrop: backdrop('tuin') }))));
  await settle(e.element);
  expect((all(e.element, 'mh-section') as HTMLElement[]).map((section) => choice(section)?.disabled === true)).toEqual([false, false, false, false, true]);
});

test('a section can be renamed and removed from its menu', async () => {
  const e = await editing();
  const dialogs = record(e.element, 'open-section-dialog');
  const removals = record(e.element, 'remove-section');
  const [, b] = all(e.element, 'mh-section') as HTMLElement[];
  await chooseIn(b!, e, 'layout', 'rename');
  await chooseIn(b!, e, 'layout', 'remove');
  expect(dialogs).toEqual([{ sectionId: 'own:b', column: 'right' }]);
  expect(removals).toEqual([{ sectionId: 'own:b' }]);
});

test('the hero menu opens the hero settings, moves and removes the hero', async () => {
  const e = await editing();
  const opens = record(e.element, 'open-hero');
  const removals = record(e.element, 'remove-section');
  const hero = inside(e.element, 'mh-hero');
  expect(labels(sectionGroups(hero)[0]!)).toEqual(['Blikvanger instellen…', 'Omhoog (uit)', 'Omlaag', 'Naar de andere kolom', 'Blikvanger weghalen']);
  await chooseIn(hero, e, 'layout', 'settings');
  await chooseIn(hero, e, 'layout', 'down');
  await chooseIn(hero, e, 'layout', 'remove');
  expect(opens).toEqual([{ sectionId: 'hero:d-1' }]);
  expect(e.edits).toEqual([{ edit: { type: 'move-section', dashboardId: 'd-1', sectionId: 'hero:d-1', column: 'right', index: 1 } }]);
  expect(removals).toEqual([{ sectionId: 'hero:d-1' }]);
});

test('moving a section is announced', async () => {
  const e = await editing();
  const [a] = all(e.element, 'mh-section') as HTMLElement[];
  await chooseIn(a!, e, 'layout', 'other');
  const [first, ...rest] = menuBoard().sections!;
  e.element.board = view(board('d-1', [{ ...first!, column: 'right' }, ...rest]));
  await settle(e.element);
  await settle(e.element);
  expect(inside(e.element, '[aria-live="polite"]').textContent).toBe('Kamer staat nu op plek 1 van 4 in de rechterkolom.');
});

// ----- dragging -----

/** Gives everything on the page a place: two columns of 400, sections of 200 high, tiles of 100 by 80 in a row. */
function layOut(element: MhDashboard) {
  const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) });
  all(element, '.col').forEach((col, c) => {
    col.getBoundingClientRect = () => rect(c * 420, 0, 400, 1000);
    [...col.children].forEach((child, i) => {
      child.getBoundingClientRect = () => rect(c * 420, i * 210, 400, 200);
      [...(child.shadowRoot?.querySelectorAll<HTMLElement & { spec?: unknown }>('.tiles > *') ?? [])].filter((tile) => tile.spec).forEach((tile, t) => {
        tile.getBoundingClientRect = () => rect(c * 420 + t * 110, i * 210 + 50, 100, 80);
      });
    });
  });
}
function pointer(target: EventTarget, type: string, x: number, y: number) {
  target.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true }));
}
async function dragging() {
  const e = await editing();
  layOut(e.element);
  const sectionOf = (id: string) => (all(e.element, 'mh-section') as (SectionEl & { dropAt: unknown; dragged: unknown; updateComplete: Promise<unknown> })[]).find((el) => el.section.id === id)!;
  return { ...e, sectionOf };
}

test('dragging a tile shows a copy and an empty place, and reports the edit at release', async () => {
  const e = await dragging();
  pointer(e.tile('t-1').shadowRoot!.querySelector('.face')!, 'pointerdown', 50, 80);
  pointer(window, 'pointermove', 60, 80);
  await settle(e.element);
  const copy = inside(e.element, '.lifted');
  expect(copy.querySelector('mh-sensor-tile')).not.toBeNull();
  expect(e.element.hasAttribute('dragging')).toBe(true);
  pointer(window, 'pointermove', 430, 300);
  await settle(e.element);
  expect(e.sectionOf('own:b').dropAt).toMatchObject({ index: 0, wide: false, height: 80 });
  expect(e.sectionOf('own:a').dragged).toBe('t-1');
  expect(e.sectionOf('own:a').dropAt).toBeNull();
  pointer(window, 'pointerup', 800, 300);
  await settle(e.element);
  expect(e.edits).toEqual([{ edit: { type: 'move-tile', dashboardId: 'd-1', tileId: 't-1', toSectionId: 'own:b', index: 1 } }]);
  expect(e.element.shadowRoot!.querySelector('.lifted')).toBeNull();
  expect(e.element.hasAttribute('dragging')).toBe(false);
  expect(e.sectionOf('own:b').dropAt).toBeNull();
});

test('a tile cannot be dropped on the hero', async () => {
  const e = await dragging();
  pointer(e.tile('t-1'), 'pointerdown', 50, 80);
  pointer(window, 'pointermove', 500, 100);
  pointer(window, 'pointerup', 500, 100);
  expect(e.edits).toEqual([]);
});

test('dragging a section by its grip to the other column', async () => {
  const e = await dragging();
  pointer(e.sectionOf('own:a').shadowRoot!.querySelector('.head .grip')!, 'pointerdown', 20, 20);
  pointer(window, 'pointermove', 500, 250);
  await settle(e.element);
  expect(inside(e.element, '.lifted').textContent).toContain('Kamer');
  expect(all(e.element, '.col > .placeholder')).toHaveLength(1);
  expect(e.sectionOf('own:a').hasAttribute('data-dragged')).toBe(true);
  pointer(window, 'pointerup', 500, 250);
  await settle(e.element);
  expect(e.edits).toEqual([{ edit: { type: 'move-section', dashboardId: 'd-1', sectionId: 'own:a', column: 'right', index: 1 } }]);
  expect(all(e.element, '.placeholder')).toHaveLength(0);
});

test('outside the edit mode nothing can be dragged', async () => {
  const e = await dragging();
  e.element.editing = false;
  await settle(e.element);
  pointer(e.tile('t-1'), 'pointerdown', 50, 80);
  pointer(window, 'pointermove', 430, 300);
  await settle(e.element);
  expect(e.element.shadowRoot!.querySelector('.lifted')).toBeNull();
  pointer(window, 'pointerup', 430, 300);
  expect(e.edits).toEqual([]);
});

test('a dragged tile whose device disappears ends the drag without an error', async () => {
  const e = await dragging();
  pointer(e.tile('t-1'), 'pointerdown', 50, 80);
  pointer(window, 'pointermove', 430, 300);
  await settle(e.element);
  const [a, ...rest] = menuBoard().sections!;
  e.element.board = view(board('d-1', [{ ...a!, tiles: a!.tiles.slice(1) }, ...rest]));
  await settle(e.element);
  expect(() => pointer(window, 'pointermove', 440, 300)).not.toThrow();
  await settle(e.element);
  expect(e.element.shadowRoot!.querySelector('.lifted')).toBeNull();
  pointer(window, 'pointerup', 440, 300);
  expect(e.edits).toEqual([]);
});

test('ending the edit mode while dragging ends the drag', async () => {
  const e = await dragging();
  pointer(e.tile('t-1'), 'pointerdown', 50, 80);
  pointer(window, 'pointermove', 430, 300);
  e.element.editing = false;
  await settle(e.element);
  await settle(e.element);
  expect(e.element.shadowRoot!.querySelector('.lifted')).toBeNull();
  pointer(window, 'pointerup', 430, 300);
  expect(e.edits).toEqual([]);
});

test('a drop is announced, without moving the focus', async () => {
  const e = await dragging();
  pointer(e.tile('t-1'), 'pointerdown', 50, 80);
  pointer(window, 'pointermove', 800, 300);
  pointer(window, 'pointerup', 800, 300);
  const [a, hero, b, c] = menuBoard().sections!;
  e.element.board = view(board('d-1', [{ ...a!, tiles: a!.tiles.slice(1) }, hero!, { ...b!, tiles: [...b!.tiles, a!.tiles[0]!] }, c!]));
  const focus = vi.spyOn(e.tile('t-1'), 'focus');
  await settle(e.element);
  await settle(e.element);
  expect(inside(e.element, '[aria-live="polite"]').textContent).toBe('Binnen staat nu op plek 2 van 2 in Buiten.');
  expect(focus).not.toHaveBeenCalled();
});

test('a new tile lights up for a moment', async () => {
  const e = await editing();
  const [a, ...rest] = menuBoard().sections!;
  e.element.board = view(board('d-1', [{ ...a!, tiles: [...a!.tiles, sensorTile('t-9', 'device-13')] }, ...rest]));
  e.element.freshTiles = ['t-9'];
  await settle(e.element);
  const sectionA = all(e.element, 'mh-section')[0] as HTMLElement & { updateComplete: Promise<unknown> };
  await settle(sectionA);
  expect(e.tile('t-9').hasAttribute('data-fresh')).toBe(true);
  expect(e.tile('t-1').hasAttribute('data-fresh')).toBe(false);
});

// ----- an empty dashboard -----

/** A drag swallows the click that follows it; the next test waits until that is over. */
const afterDrags = () => new Promise((done) => { setTimeout(done, 0); });

const emptyState = (element: Element) => element.shadowRoot!.querySelector('mh-empty-state') as HTMLElement & { heading: string; icon: string } | null;

test('the empty dashboard offers a section and the hero while editing', async () => {
  await afterDrags();
  const { element } = await setup({ board: view(board('d-1', [])), editing: true, boardName: 'Buiten', boardIcon: 'deck' });
  expect(emptyState(element)).toMatchObject({ heading: 'Buiten is nog leeg', icon: 'deck' });
  expect(emptyState(element)!.textContent).toContain('Begin met een sectie, en zet er tegels in. Je kiest uit al je apparaten en flows.');
  const sections = record(element, 'open-section-dialog');
  const heroes = record(element, 'add-hero');
  const buttons = [...emptyState(element)!.querySelectorAll('mh-button')];
  expect(buttons.map((b) => b.textContent!.trim())).toEqual(['Sectie toevoegen', 'Blikvanger toevoegen']);
  buttons[0]!.click();
  buttons[1]!.click();
  expect([sections, heroes]).toEqual([[{ sectionId: null, column: 'left' }], [null]]);
  expect(all(element, '.add-slot')).toHaveLength(0);
});

test('outside the edit mode an empty dashboard offers Bewerken', async () => {
  await afterDrags();
  const { element } = await setup({ board: view(board('d-1', [])), boardName: 'Buiten', boardIcon: 'deck' });
  const toggles = record(element, 'toggle-edit');
  const buttons = [...emptyState(element)!.querySelectorAll('mh-button')];
  expect(buttons.map((b) => b.textContent!.trim())).toEqual(['Bewerken']);
  buttons[0]!.click();
  expect(toggles).toHaveLength(1);
});

test('a dashboard with only a hero that has nothing to show is empty outside the edit mode', async () => {
  const empty = { id: 'd-1', left: [{ type: 'hero', id: 'hero:d-1', hero: null as HeroSpec | null }], right: [] } as BoardView;
  const { element } = await setup({ board: empty, boardName: 'Buiten' });
  expect(emptyState(element)!.heading).toBe('Buiten is nog leeg');
  element.editing = true;
  await settle(element);
  expect(emptyState(element)).toBeNull();
  expect(all(element, 'mh-hero')).toHaveLength(1);
});

test('while editing no text is selected by a drag that starts beside a tile', () => {
  const css = MhDashboard.styles.map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
  expect(css).toMatch(/:host\(\[editing\]\) \.cols[^{]*\{[^}]*user-select:\s*none/);
});

test('in one column an empty second column has no "Sectie toevoegen" of its own, except while dragging', async () => {
  const { element } = await setup({ board: view(board('d-1', [ownSection('own:a', [], { column: 'left' })])), editing: true });
  expect(all(element, '.col').map((col) => [(col as HTMLElement).dataset['column'], col.classList.contains('empty')])).toEqual([['left', false], ['right', true]]);
  const css = MhDashboard.styles.map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
  expect(css).toMatch(/@media \(width < \d+px\)[^@]*:host\(:not\(\[dragging\]\)\) \.col\.empty\s*\{\s*display:\s*none/);
});

const deepFocus = (): Element | null => { let active = document.activeElement; while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement; return active; };

test('after Klaar the focus goes to Bewerken, not to nowhere', async () => {
  const { element } = await setup({ board: view(board('d-1', [ownSection('own:a', [sensorTile('t-1', 'a')])])), editing: true });
  const bar = inside(element, 'mh-edit-bar');
  ([...bar.shadowRoot!.querySelectorAll('mh-button')].at(-1) as HTMLElement).focus();
  element.editing = false;
  await settle(element);
  await settle(inside(element, 'mh-rail') as never);
  expect(deepFocus()?.textContent).toContain('Bewerken');
  expect(deepFocus()?.getRootNode()).toBe(inside(element, 'mh-rail').shadowRoot);
});

test('the app can say something for screen readers, also twice the same', async () => {
  const { element } = await setup({});
  const live = () => inside(element, '[aria-live]').textContent!;
  element.announce('Ongedaan gemaakt.');
  await settle(element);
  const first = live();
  expect(first).toBe('Ongedaan gemaakt.');
  element.announce('Ongedaan gemaakt.');
  await settle(element);
  expect(live().trim()).toBe('Ongedaan gemaakt.');
  expect(live()).not.toBe(first);
});

const lastOf = (element: { board: BoardView | null }, id: string) => [...element.board!.left, ...element.board!.right].flatMap((b) => (b.type === 'section' && b.section.id === id ? [b.section.tiles.at(-1)!.id] : []))[0]!;

test('a move that changes nothing is no edit, and the focus goes back to the tile at once', async () => {
  await afterDrags();
  const e = await editing();
  const last = lastOf(e.element, 'own:a');
  await e.openMenu(last);
  await e.choose('move', 'to');
  await e.choose('section', 'own:a');
  expect(e.edits).toEqual([]);
  expect(deepFocus()?.getRootNode()).toBe(e.tile(last).shadowRoot);
  // something else changes: nothing is announced and the focus stays where it is
  e.element.board = { ...e.element.board! };
  await settle(e.element);
  expect(inside(e.element, '[aria-live]').textContent).toBe('');
});

test('dropping on the same place is no edit either', async () => {
  const e = await editing();
  const drop = (result: unknown) => (e.element as unknown as { onDrop(r: unknown): void }).onDrop(result);
  drop({ kind: 'tile', tileId: lastOf(e.element, 'own:a'), toSectionId: 'own:a', index: 2 });
  drop({ kind: 'section', sectionId: 'own:b', column: 'right', index: 1 });
  expect(e.edits).toEqual([]);
  e.element.board = { ...e.element.board! };
  await settle(e.element);
  expect(inside(e.element, '[aria-live]').textContent).toBe('');
  // one place further is
  drop({ kind: 'section', sectionId: 'own:b', column: 'right', index: 0 });
  expect(e.edits).toHaveLength(1);
});

test('while loading or unreachable the rail does not offer the edit mode', async () => {
  const blocked = (element: Element) => (inside(element, 'mh-rail') as HTMLElement & { editBlocked: boolean }).editBlocked;
  expect(blocked((await setup({ phase: 'loading', board: null })).element)).toBe(true);
  expect(blocked((await setup({ phase: 'unreachable', board: null })).element)).toBe(true);
  expect(blocked((await setup({})).element)).toBe(false);
});

// ----- a phone -----

const NEWS = [{ ref: 'new-1', kind: 'device', name: 'Nieuwe lamp', zoneName: null, suggest: 'lights' }];
const BOARDS = [{ id: 'overview', name: 'Overzicht', icon: 'dashboard', badge: true }];

test('on a phone the bar is at the bottom and there is nothing to arrange with', async () => {
  const { element } = await setup({ density: 'phone', boards: BOARDS, news: NEWS });
  expect([all(element, 'mh-rail').length, all(element, 'mh-nav-bar').length, all(element, 'mh-news-card').length]).toEqual([0, 1, 0]);
  expect(all(element, 'mh-section')).toHaveLength(7);
  const wide = await setup({ density: 'comfortable', boards: BOARDS, news: NEWS });
  expect([all(wide.element, 'mh-rail').length, all(wide.element, 'mh-nav-bar').length, all(wide.element, 'mh-news-card').length]).toEqual([1, 0, 1]);
});

test('an own dashboard without anything does not ask a phone to arrange it', async () => {
  const empty = boardFromLayout(board('d-1', []), camper().ctx.store.getSnapshot()!, 'nl');
  const { element } = await setup({ density: 'phone', board: empty, boards: BOARDS, boardName: 'Buiten' });
  expect(inside(element, 'mh-empty-state').querySelector('mh-button')).toBeNull();
});

test('on a phone the connection is an icon, until there is something to say', async () => {
  const chips = (element: Element) => [...inside(element, 'mh-header').shadowRoot!.querySelectorAll('mh-chip')] as (HTMLElement & { iconOnly: boolean; label: string })[];
  const { element } = await setup({ density: 'phone', boards: BOARDS });
  expect(chips(element).map((c) => [c.iconOnly, c.label, c.textContent!.trim()])).toEqual([[true, 'Lokaal verbonden', '']]);
  const cloud = await setup({ density: 'phone', boards: BOARDS }, { route: 'cloud' });
  expect(chips(cloud.element).map((c) => [c.iconOnly, c.label])).toEqual([[true, 'Via de cloud verbonden']]);
  const gone = await setup({ density: 'phone', boards: BOARDS }, { route: null });
  expect(chips(gone.element).map((c) => [c.iconOnly, c.textContent!.trim()])).toEqual([[false, 'Geen verbinding']]);
  const demo = await setup({ density: 'phone', boards: BOARDS }, { demo: true });
  expect(chips(demo.element).map((c) => [c.iconOnly, c.textContent!.trim()])).toEqual([[true, ''], [false, 'Voorbeeld']]);
  // the icon stands beside the title, what there is to say under it
  expect(chips(demo.element).map((c) => c.closest('.chips') !== null)).toEqual([false, true]);
  const wide = await setup({ density: 'comfortable', boards: BOARDS });
  expect(chips(wide.element).map((c) => [c.iconOnly, c.textContent!.trim()])).toEqual([[false, 'Lokaal verbonden']]);
});

test('a bar that becomes a rail again takes the open menu with it', async () => {
  const { element } = await setup({ density: 'phone', boards: BOARDS });
  (inside(element, 'mh-nav-bar').shadowRoot!.querySelector('[aria-haspopup]') as HTMLElement).click();
  await settle(element);
  element.density = 'comfortable';
  await settle(element);
  expect([all(element, 'mh-nav-bar').length, all(element, 'mh-rail').length]).toEqual([0, 1]);
});

const DIM = { box: { left: 16, top: 300, width: 168, height: 236, startLevel: 0.5, startY: 418 }, from: { left: 20, top: 400, width: 160, height: 60 }, name: 'Keuken', icon: 'lightbulb', percent: 50 };
const lampTile = (element: MhDashboard) => all(element, 'mh-section').flatMap((s) => [...(s as Element).shadowRoot!.querySelectorAll('mh-light-tile')])[0] as HTMLElement & { spec: { id: string } };
const dim = (element: MhDashboard, phase: string, level: number) => {
  const tile = lampTile(element);
  tile.dispatchEvent(new CustomEvent('dim', { detail: { ...DIM, phase, level, tileId: tile.spec.id }, bubbles: true, composed: true }));
};
const dimmers = (element: MhDashboard) => all(element, 'mh-dimmer') as (HTMLElement & { level: number; seed: string | null; closing: boolean })[];

test('a lamp that is dimmed grows over the rest, outside the sections, in the colour of its section', async () => {
  const { element } = await setup({ density: 'phone', sectionSeeds: { 'type:lights': '#3a5ba9' } });
  dim(element, 'start', 0.5);
  await settle(element);
  expect(dimmers(element).map((d) => [d.level, d.seed, d.closing, d.closest('mh-section')])).toEqual([[0.5, '#3a5ba9', false, null]]);
  dim(element, 'move', 0.7);
  await settle(element);
  expect(dimmers(element).map((d) => d.level)).toEqual([0.7]);
  vi.useFakeTimers();
  dim(element, 'end', 0.7);
  await settle(element);
  expect(dimmers(element).map((d) => d.closing)).toEqual([true]);
  vi.advanceTimersByTime(DIM_CLOSE_MS);
  await settle(element);
  expect(dimmers(element)).toEqual([]);
  vi.useRealTimers();
});

test('the dimmer goes with its tile: gone, another dashboard, another form of the window', async () => {
  const { element, ctx } = await setup({ density: 'phone' });
  dim(element, 'start', 0.5);
  await settle(element);
  element.density = 'comfortable';
  await settle(element);
  expect(dimmers(element)).toEqual([]);
  // what the finger still reports does not bring it back
  dim(element, 'move', 0.6);
  dim(element, 'end', 0.6);
  await settle(element);
  expect(dimmers(element)).toEqual([]);
  element.density = 'phone';
  await settle(element);
  dim(element, 'start', 0.5);
  await settle(element);
  element.board = boardFromLayout(board('d-1', []), ctx.store.getSnapshot()!, 'nl');
  await settle(element);
  expect(dimmers(element)).toEqual([]);
});

test('an alarm of a limit of a tile is a chip in the header, as an alarm of a device is', async () => {
  const s = await setup();
  const sensor = Object.values(s.snapshot.devices).find((d) => typeof d.capabilities['measure_temperature']?.value === 'number')!;
  const now = sensor.capabilities['measure_temperature']!.value as number;
  s.ctx.smart!.watch({ tiles: [{ spec: { kind: 'sensor', id: 't-limit', deviceId: sensor.id, size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false, limits: { measure_temperature: { alarm: { above: Math.floor(now) - 1 } } } }, sectionId: 'own:a' }], sections: [] });
  await settle(s.element);
  const labels = [...inside(s.element, 'mh-header').shadowRoot!.querySelectorAll('mh-chip')].map((c) => c.textContent!.trim());
  expect(labels).toContain(`${sensor.name} · boven ${Math.floor(now) - 1} °C`);
});

test('the greeting of the dashboard goes to its header', async () => {
  const { element } = await setup({ greeting: { text: 'Hallo {{huis}}' } });
  expect(inside(inside(element, 'mh-header'), 'h1').textContent).toBe('Hallo {huis}');
  element.greeting = null;
  await settle(element);
  await settle(inside(element, 'mh-header') as MhDashboard);
  expect(inside(inside(element, 'mh-header'), 'h1').textContent).toMatch(/^Goede(morgen|middag|navond|nacht)$/);
});

// ----- a collapsed section -----

/** A dashboard with a collapsed section before a whole one, in columns or in a grid. */
async function folding(props: Record<string, unknown> = {}, grid = false, partial: Partial<SectionLayout> = { folded: true }) {
  const fake = camper();
  const open = vi.fn<NonNullable<UiContext['popups']>['open']>();
  const layout = board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13')], { name: 'Binnen', ...partial }), ownSection('own:b', [sensorTile('t-2', 'device-13')])], grid ? { arrangement: { kind: 'grid', columns: 2 } } : {});
  const element = await mount<MhDashboard>('mh-dashboard', {
    ctx: { ...fake.ctx, popups: { name: () => null, open } }, board: boardFromLayout(layout, fake.snapshot, 'nl'), phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', ...props,
  });
  const sections = () => all(element, 'mh-section') as MhSection[];
  await calm(element, sections());
  return { ...fake, element, open, sections, first: () => sections()[0]!, calm: () => calm(element, sections()) };
}
async function calm(...elements: (MhDashboard | MhSection | MhSection[])[]) {
  for (let round = 0; round < 3; round += 1) for (const element of elements.flat()) await settle(element);
}
const tilesOf = (section: MhSection) => [...section.shadowRoot!.querySelectorAll('[data-tile-id]')];

test('a tap on a collapsed section opens it in a window over the page', async () => {
  for (const grid of [false, true]) {
    const s = await folding({}, grid);
    const beyond = record(document.body, 'open-section');
    expect(s.sections().map((section) => [section.folded, tilesOf(section).length])).toEqual([[true, 0], [false, 1]]);
    inside<HTMLButtonElement>(s.first(), 'button.row').click();
    expect(s.open.mock.calls).toEqual([[{ boardId: 'd-1', sectionId: 'own:a' }]]);
    expect(beyond).toEqual([]);
    document.body.replaceChildren();
  }
});

test('while arranging, and while tiles are made wider or narrower on a phone, a collapsed section stands whole', async () => {
  const label = (section: MhSection) => [...section.shadowRoot!.querySelectorAll('.head .count')].map((el) => el.textContent);
  const s = await folding({ editing: true });
  expect([s.first().folded, s.first().hasAttribute('unfolded'), label(s.first()), tilesOf(s.first()).length]).toEqual([false, true, ['Ingeklapt'], 1]);
  s.element.editing = false;
  await s.calm();
  expect([s.first().folded, s.first().hasAttribute('unfolded'), tilesOf(s.first()).length]).toEqual([true, false, 0]);
  s.element.density = 'phone';
  s.element.sizing = true;
  await s.calm();
  expect([s.first().folded, s.first().hasAttribute('unfolded'), label(s.first()), tilesOf(s.first()).length]).toEqual([false, true, ['Ingeklapt'], 1]);
});

test('where nothing can open over the page a section is never one row', async () => {
  const s = await folding();
  s.element.ctx = { ...s.ctx };
  await s.calm();
  expect([s.first().folded, tilesOf(s.first()).length]).toEqual([false, 1]);
});

test('a section that does not belong on this screen is not on the page; where the dashboard is arranged it is there', async () => {
  for (const grid of [false, true]) {
    const s = await folding({}, grid, { screens: ['phone'] });
    let screen: ScreenKind = 'laptop';
    const smart = createSmartClock({ store: s.store, t: () => s.ctx.t, screen: () => screen });
    onTestFinished(() => { smart.dispose(); });
    const sections = s.sections().map(({ section }) => section);
    smart.watch({
      tiles: sections.flatMap(({ id, tiles }) => tiles.map((spec) => ({ spec, sectionId: id }))),
      sections: sections.map(({ id, tiles, screens }) => ({ id, tileIds: tiles.map((spec) => spec.id), ...(screens ? { screens } : {}) })),
    });
    const hidden = async (props: Record<string, unknown>) => {
      Object.assign(s.element, props);
      await s.calm();
      return s.sections().map((section) => section.hidden);
    };
    expect(await hidden({ ctx: { ...s.element.ctx, smart } })).toEqual([true, false]);
    expect(await hidden({ density: 'phone', sizing: true })).toEqual([false, false]);
    expect(await hidden({ density: 'comfortable', sizing: false, editing: true })).toEqual([false, false]);
    expect(await hidden({ editing: false })).toEqual([true, false]);
    screen = 'phone';
    smart.refresh();
    expect(await hidden({})).toEqual([false, false]);
    document.body.replaceChildren();
  }
});

test('the menu of a section collapses it and opens it out again', async () => {
  const s = await folding({ editing: true }, false, {});
  const edits = record(s.element, 'layout-edit');
  const choose = () => chooseIn(s.first(), s, 'display', 'toggle-folded');
  await choose();
  expect(edits).toEqual([{ edit: { type: 'set-section-display', dashboardId: 'd-1', sectionId: 'own:a', folded: true } }]);
  document.body.replaceChildren();
  const folded = await folding({ editing: true });
  const back = record(folded.element, 'layout-edit');
  await chooseIn(folded.first(), folded, 'display', 'toggle-folded');
  expect(back).toEqual([{ edit: { type: 'set-section-display', dashboardId: 'd-1', sectionId: 'own:a', folded: false } }]);
});

// ----- swiping to another dashboard -----

describe('what own CSS draws under the page', () => {
  const free = (ctx: UiContext, more: Partial<FreePlaces>): UiContext => ({ ...ctx, box: { ...PLAIN_BOX, version: 2, free: { ...NOTHING_FREE, ...more } } });

  test('is there once, under all of it, only where that draws it', async () => {
    const { ctx, element } = await setup();
    const there = () => all(element, 'mh-backdrop').map((own) => [own.parentElement, own.getAttribute('aria-hidden'), own.getAttribute('exportparts'), own.closest('main')]);
    expect(there()).toEqual([]);
    // of what is on the page nothing says that the page itself is drawn
    element.ctx = free(ctx, { tile: 'all', section: true, hero: true, rest: true, popup: true });
    await settle(element);
    expect(there()).toEqual([]);
    element.ctx = free(ctx, { page: true });
    await settle(element);
    expect(there()).toEqual([[inside(element, '.app'), 'true', BACKDROP_PARTS, null]]);
    expect(inside(element, 'mh-backdrop').nextElementSibling).toBe(inside(element, 'main'));
    // also while there is nothing on the page yet, and on a phone
    for (const props of [{ phase: 'loading', board: null }, { phase: 'ready', density: 'phone' }]) {
      Object.assign(element, props);
      await settle(element);
      expect(there(), JSON.stringify(props)).toHaveLength(1);
    }
    element.ctx = ctx;
    await settle(element);
    expect(there()).toEqual([]);
  });
});

describe('a photo behind the page', () => {
  const mapOf = (picture: Picture): LightMap => { const { pixels, width, height } = drawn(picture); return lightMapOf(pixels, width, height); };
  const [LAKE, BEACH] = [mapOf(eveningLake), mapOf(whiteBeach)];
  const LIGHT = { avondmeer: lightText(LAKE), strand: lightText(BEACH) };
  const [RUSTIG, , GLAS] = BUILT_IN.map(styleOf);
  const SEED = '#3b6939';
  const PHOTO: NonNullable<MhDashboard['photo']> = { file: 'asset:avondmeer', focus: [50, 50], from: 'theme' };
  const under = (element: Element) => (element.shadowRoot!.querySelector('mh-backdrop') as MhBackdrop | null);
  /** What came in meanwhile is heard, and drawn. */
  const settled = async (element: MhDashboard) => { await new Promise((next) => setTimeout(next)); await settle(element); };
  const shown = (map: LightMap | null, { look, baseSeed, mode }: MhDashboard): number => shownVeil(undefined, map && veilUnder(map, coloursOn(overPhoto(look), baseSeed, mode), 'page'));

  async function pictured(props: Partial<MhDashboard> = {}, list: Partial<SeenFile>[] = [{ name: 'avondmeer' }, { name: 'strand' }], more: Partial<UiContext> = {}) {
    const files = fakeFiles(list, {}, LIGHT);
    const s = await setup({ photo: PHOTO, look: RUSTIG, mode: 'dark', baseSeed: SEED, ...props });
    const { element } = s;
    element.ctx = { ...s.ctx, files: filesContext(files), ...more };
    await settled(element);
    return { ...s, files, address: (name: string) => createFileLookup(files)(`asset:${name}`, 'photo')!.address() };
  }

  test('lies under all of the page where there is one, also when own CSS does not draw the page', async () => {
    const { element, address } = await pictured();
    expect(all(element, 'mh-backdrop').map((own) => [own.parentElement, own.nextElementSibling, own.getAttribute('exportparts')])).toEqual([[inside(element, '.app'), inside(element, 'main'), BACKDROP_PARTS]]);
    expect([under(element)!.free, under(element)!.photo]).toEqual([false, { src: address('avondmeer'), focus: [50, 50], from: 'theme' }]);
    // the whole photo and not its small version
    expect(address('avondmeer')).not.toContain('small');
    element.ctx = { ...element.ctx, box: { ...PLAIN_BOX, version: 2, free: { ...NOTHING_FREE, page: true } } };
    await settle(element);
    expect([under(element)!.free, under(element)!.photo?.src]).toEqual([true, address('avondmeer')]);
    element.photo = null;
    await settle(element);
    expect([under(element)!.free, under(element)!.photo]).toEqual([true, null]);
  });

  test('one that the house does not have, that is no photo or that may not be shown now changes nothing of the page', async () => {
    const plain = structure((await pictured({ photo: null })).element);
    expect(plain).not.toContain('mh-backdrop');
    for (const list of [[], [{ name: 'avondmeer', lost: 'missing' as const }], [{ name: 'avondmeer', kind: 'font' as const }]]) expect(structure((await pictured({}, list)).element)).toBe(plain);
    // the safe look finds no file at all, and some pages have none
    expect(structure((await pictured({}, undefined, { files: filesContext(fakeFiles([{ name: 'avondmeer' }]), () => true) })).element)).toBe(plain);
    expect(structure((await pictured({}, undefined, { files: undefined })).element)).toBe(plain);
  });

  test('its veil is as strong as was measured for that photo, and the photo waits for that', async () => {
    let give = (_text: string | null): void => {};
    const files = fakeFiles([{ name: 'avondmeer' }], {}, LIGHT);
    files.light.mockImplementationOnce(() => new Promise((resolve) => { give = resolve; }));
    const { element } = await pictured({}, undefined, { files: filesContext(files) });
    expect(under(element)!.photo).toEqual({ src: null, focus: [50, 50], from: 'theme' });
    give(LIGHT.avondmeer);
    await settled(element);
    expect([under(element)!.photo!.src, under(element)!.veil]).toEqual([files.address(files.view().files[0]!.id), shown(LAKE, element)]);
    expect(under(element)!.veil).toBe(veilUnder(LAKE, coloursOn(RUSTIG!, SEED, 'dark'), 'page')! + 4);
  });

  test('another theme, another colour, and light or dark each ask for a veil of their own, without reading the photo again', async () => {
    const { element, files } = await pictured({ photo: { ...PHOTO, file: 'asset:strand' } });
    const veils = [under(element)!.veil];
    // glass as a choice within another theme is drawn as it is without a photo, and then no veil is enough by night
    const seeThrough = styleOf({ ...BUILT_IN[0]!, knobs: { surfaces: 'see-through', background: 'gradient' } });
    for (const next of [{ mode: 'light' }, { look: GLAS! }, { baseSeed: '#a6422a' }, { mode: 'dark' }, { look: seeThrough }] as const) {
      Object.assign(element, next);
      await settle(element);
      expect(under(element)!.veil).toBe(shown(BEACH, element));
      expect(under(element)!.photo!.src).not.toBeNull();
      veils.push(under(element)!.veil);
    }
    expect(new Set(veils).size).toBeGreaterThan(2);
    expect(files.light).toHaveBeenCalledTimes(1);
    // never past the strongest there is
    expect(Math.max(...veils)).toBe(90);
  });

  /** What is drawn in another way over a photo: the values on the page itself, and who puts a ground under its own texts. */
  const drawnOver = (element: MhDashboard) => ({
    values: Object.fromEntries(Array.from(element.style).map((name) => [name, element.style.getPropertyValue(name)])),
    texts: all(element, '[over-photo]').map(({ localName }) => localName),
    looks: [...new Set(all(element, 'mh-section, mh-hero').map((own) => (own as MhSection).look))],
  });

  test('Glass over a photo is drawn as glass there, with a small ground under what would lie straight on the photo, and the photo is seen', async () => {
    const { element } = await pictured({ look: GLAS! });
    const over = overPhoto(GLAS!);
    expect(drawnOver(element)).toEqual({ values: overPhotoTokens(over, 'dark'), texts: ['mh-rail', 'mh-header', ...all(element, 'mh-section').map(() => 'mh-section')], looks: [over] });
    expect(all(element, 'mh-section').length).toBeGreaterThan(0);
    expect(under(element)!.veil).toBe(shown(LAKE, element));
    expect(under(element)!.veil).toBeLessThan(50);
    // by day as well
    element.mode = 'light';
    await settle(element);
    expect(drawnOver(element).values).toEqual(overPhotoTokens(over, 'light'));
    expect(under(element)!.veil).toBeLessThan(50);
    // and as it was once the photo is gone
    element.photo = null;
    await settle(element);
    expect(drawnOver(element)).toEqual({ values: {}, texts: [], looks: [GLAS] });
  });

  test('the ground of the greeting keeps off a bar or a banner above it', async () => {
    const { element } = await pictured({ look: GLAS!, editing: true });
    const css = MhDashboard.styles.flat(9).map((sheet) => String((sheet as { cssText?: string }).cssText ?? '')).join('\n').replace(/\s+/g, ' ');
    const rule = ':is(mh-banner, mh-edit-bar, mh-sizing-bar) + mh-header[over-photo]';
    expect(css).toContain(`{ ${rule} { padding-top: var(--space-2); } }`);
    expect(all(element, rule)).toHaveLength(1);
    element.editing = false;
    await settle(element);
    expect([all(element, 'mh-header').length, all(element, rule).length]).toEqual([1, 0]);
  });

  test('Glass without a photo that the house has, and every other look with one, stay as they are', async () => {
    const plain = structure((await pictured({ look: GLAS!, photo: null })).element);
    const missing = await pictured({ look: GLAS!, photo: { ...PHOTO, file: 'asset:weg' } });
    expect([structure(missing.element), drawnOver(missing.element)]).toEqual([plain, { values: {}, texts: [], looks: [GLAS] }]);
    for (const look of BUILT_IN.map(styleOf).filter(({ base }) => base !== 'glas')) {
      const { element } = await pictured({ look });
      expect([look.base, drawnOver(element)]).toEqual([look.base, { values: {}, texts: [], looks: [look] }]);
    }
  });

  test('every button over what fills a panel has a ground of its own on a photo, for a tile and for a floor plan', async () => {
    const plan = ownSection('own:plan', [], { plan: { floors: [aFloor('f-in')] } });
    for (const [kind, section, count] of [['a tile', ownSection('own:panel:d-p', [sensorTile('t-1', 'device-13')]), 3], ['a floor plan', plan, 2]] as const) {
      const panel = view(board('d-p', [section], { arrangement: { kind: 'panel' } }));
      for (const look of BUILT_IN.map(styleOf)) {
        const { element } = await pictured({ look, board: panel, editing: true });
        const variants = (): string[] => all(element, '.panel-bar mh-button').map((button) => button.getAttribute('variant')!);
        expect([kind, look.base, variants()]).toEqual([kind, look.base, Array(count).fill('tonal')]);
        // on the page itself the last one is as quiet as it was
        element.photo = null;
        await settle(element);
        expect([kind, look.base, variants()]).toEqual([kind, look.base, [...Array(count - 1).fill('tonal'), 'text']]);
      }
    }
  });

  test('a veil that somebody chose is drawn as it is, and waits for nothing', async () => {
    const files = fakeFiles([{ name: 'avondmeer' }], {}, LIGHT);
    files.light.mockImplementation(() => new Promise(() => {}));
    const { element } = await pictured({ photo: { ...PHOTO, veil: 12 } }, undefined, { files: filesContext(files) });
    expect([under(element)!.photo!.src === null, under(element)!.veil]).toEqual([false, 12]);
    element.photo = { ...PHOTO, veil: 0 };
    await settle(element);
    expect(under(element)!.veil).toBe(0);
  });

  test('a photo nobody can measure gets the strongest veil, and the right one once its light is known after all', async () => {
    const { element, address, files } = await pictured({}, [{ name: 'avondmeer', light: false }]);
    expect([under(element)!.photo!.src, under(element)!.veil, files.light.mock.calls.length]).toEqual([address('avondmeer'), 90, 0]);
    const late = fakeFiles([{ name: 'avondmeer' }], {}, LIGHT);
    late.light.mockResolvedValueOnce(null);
    const s = await pictured({}, undefined, { files: filesContext(late) });
    expect(under(s.element)!.veil).toBe(90);
    s.element.ctx = { ...s.element.ctx, files: { ...s.element.ctx.files! } };
    await settle(s.element);
    // until then the photo stays as it is
    expect([under(s.element)!.photo!.src === null, under(s.element)!.veil]).toEqual([false, 90]);
    await settled(s.element);
    expect(under(s.element)!.veil).toBe(shown(LAKE, s.element));
  });

  test('another dashboard with another theme has its own photo, and other files behind the same name another address', async () => {
    const { element, address, files } = await pictured();
    const before = under(element)!;
    Object.assign(element, { photo: { ...PHOTO, file: 'asset:strand' }, look: GLAS });
    await settled(element);
    expect([under(element) === before, before.photo!.src, before.veil]).toEqual([true, address('strand'), shown(BEACH, element)]);
    files.put([{ name: 'strand', id: 'f'.repeat(32) }]);
    element.ctx = { ...element.ctx, files: { ...element.ctx.files! } };
    await settled(element);
    expect([before.photo!.src, address('strand')]).toEqual([`/api/file/${'f'.repeat(32)}`, before.photo!.src]);
    files.put([]);
    element.ctx = { ...element.ctx, files: { ...element.ctx.files! } };
    await settle(element);
    expect(under(element)).toBeNull();
  });

  test('is let go of while the rest screen lies over the page, and is there again after that', async () => {
    const { element } = await pictured();
    expect(under(element)!.away).toBe(false);
    for (const resting of [true, false]) {
      element.toggleAttribute('resting', resting);
      await settle(element);
      expect(under(element)!.away).toBe(resting);
    }
  });

  test('one that did not come is asked for again once the hub is there anew or has other files, and for nothing else', async () => {
    const s = await pictured();
    const own = under(s.element)!;
    const again = vi.spyOn(own, 'askAgain');
    s.element.greeting = null;
    s.element.boardName = 'Overzicht';
    await settle(s.element);
    s.element.ctx = { ...s.element.ctx, box: PLAIN_BOX };
    await settle(s.element);
    expect(again).not.toHaveBeenCalled();
    s.element.ctx = { ...s.element.ctx, files: { ...s.element.ctx.files! } };
    await settle(s.element);
    expect(again).toHaveBeenCalledTimes(1);
    s.store.load(s.snapshot);
    s.flush();
    await settle(s.element);
    expect(again).toHaveBeenCalledTimes(2);
  });

  test('it says of the photo what measuring the texts on it asks: which one it is, and how light once that is known', async () => {
    const { element, files } = await pictured({ photo: { ...PHOTO, veil: 40 } });
    const number = (name: string) => files.view().files.find((file) => file.name === name)!.id;
    expect(under(element)!.known).toEqual({ id: number('avondmeer'), light: LAKE });
    element.photo = { ...PHOTO, file: 'asset:nacht', veil: 40 };
    files.put([{ name: 'avondmeer' }, { name: 'nacht' }]);
    await settled(element);
    expect(under(element)!.known).toEqual({ id: number('nacht'), light: null });
  });

  describe('that somebody chose for the dashboard', () => {
    const CHOSEN: typeof PHOTO = { ...PHOTO, from: 'layout' };
    /** Own CSS that draws the page itself, and its background. */
    const FREED = { box: { ...PLAIN_BOX, version: 2, free: { ...NOTHING_FREE, page: true } } } as const;
    const rules = (): string => MhDashboard.styles.flat().map((own) => (own as { cssText?: string }).cssText ?? '').join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
    /** What the rules for exactly this selector say. */
    const rule = (selector: string): string => [...rules().matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((found) => found[1]!.trim() === selector).map((found) => found[2]!.trim()).join('\n');
    const covered = (element: Element): boolean => inside(element, '.app').classList.contains('pictured');

    test('is not covered by a background that own CSS gives the page; one of the theme is, as the same theme says both', async () => {
      const { element } = await pictured({ photo: CHOSEN }, undefined, FREED);
      expect([covered(element), inside(element, '.app').getAttribute('part'), under(element)!.photo?.from]).toEqual([true, 'page', 'layout']);
      // from inside, where it wins from ::part(page) whatever that says
      expect(rule('.app.pictured')).toBe('background: none !important;');
      element.photo = PHOTO;
      await settled(element);
      expect(covered(element)).toBe(false);
      element.photo = null;
      await settled(element);
      expect(covered(element)).toBe(false);
    });

    test('changes nothing of the page where the house does not have it, or where it may not be shown', async () => {
      const plain = structure((await pictured({ photo: null })).element);
      expect(structure((await pictured({ photo: CHOSEN }, [])).element)).toBe(plain);
      expect(structure((await pictured({ photo: CHOSEN }, undefined, { files: filesContext(fakeFiles([{ name: 'avondmeer' }]), () => true) })).element)).toBe(plain);
    });

    test('has the veil that somebody set, and else the one that is measured for all that lies on the page', async () => {
      const { element } = await pictured({ photo: CHOSEN, mode: 'light' });
      const measured = veilUnder(LAKE, coloursOn(RUSTIG!, SEED, 'light'), 'page')!;
      expect(under(element)!.veil).toBe(Math.min(90, measured + 4));
      for (const veil of [0, 35, 90]) {
        element.photo = { ...CHOSEN, veil };
        await settle(element);
        expect(under(element)!.veil).toBe(veil);
      }
      element.photo = CHOSEN;
      await settle(element);
      expect(under(element)!.veil).toBe(Math.min(90, measured + 4));
    });

    test('lies behind the screen with the rooms, behind a room and behind a panel just as well, and there is never more than one', async () => {
      const { element, address, dashboard, snapshot } = await pictured({ photo: CHOSEN });
      const panel = boardFromLayout(board('d-1', [], { arrangement: { kind: 'panel' } }), snapshot, 'nl');
      const plain = boardFromDashboard(dashboard, 'overview');
      for (const [name, open] of [['rooms', { ...plain, id: ROOMS_ID }], ['room', { ...plain, id: roomBoardId('living') }], ['panel', panel], ['dashboard', plain]] as const) {
        element.board = open;
        await settled(element);
        expect([name, all(element, 'mh-backdrop').length, under(element)!.photo, covered(element)]).toEqual([name, 1, { src: address('avondmeer'), focus: [50, 50], from: 'layout' }, true]);
      }
    });

    test('is let go of at once when another dashboard opens: with a photo of its own that comes in its place, and without there is none', async () => {
      const { element, address, files } = await pictured({ photo: CHOSEN });
      const photo = () => under(element)!.shadowRoot!.querySelector('mh-photo')!;
      const seen = (): (string | null)[] => [...photo().shadowRoot!.querySelectorAll('img')].map((img) => img.getAttribute('src'));
      const first = photo().shadowRoot!.querySelector('img')!;
      expect(seen()).toEqual([address('avondmeer')]);
      // how light the next one is still has to come in
      let give = (_text: string | null): void => {};
      files.light.mockImplementationOnce(() => new Promise((resolve) => { give = resolve; }));
      element.photo = { ...CHOSEN, file: 'asset:strand' };
      await settle(element);
      await settle(under(element)!);
      await settle(photo());
      expect([seen(), first.isConnected, first.getAttribute('src')]).toEqual([[null], false, null]);
      give(LIGHT.strand);
      await settled(element);
      await settle(under(element)!);
      await settle(photo());
      expect(seen()).toEqual([address('strand')]);
      element.photo = null;
      await settle(element);
      expect([under(element), covered(element)]).toEqual([null, false]);
    });
  });
});

describe('swiping to another dashboard', () => {
  const WIDTH = 390;
  const OVERVIEW: RailBoard = { id: 'overview', name: 'Overzicht', icon: 'dashboard', badge: false };
  const DESK: RailBoard = { id: 'd-1', name: 'Werkplek', icon: 'weekend', badge: false };
  const ROOMS: RailBoard = { id: ROOMS_ID, name: 'Kamers', icon: 'meeting_room', badge: false };

  // the moment of the last scroll is shared by the whole page: every test is later than the one before
  let clock = 1_000_000;
  beforeEach(() => {
    vi.useFakeTimers({ now: (clock += 60_000) });
    vi.stubGlobal('innerWidth', WIDTH);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const lessMotion = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} }));

  /** A phone with the middle one of three dashboards open; the app does what it is told once `answer` is called. */
  async function phone(props: Record<string, unknown> = {}) {
    const asked: string[] = [];
    const s = await setup({
      density: 'phone', swipe: true, boards: [OVERVIEW, DESK, ROOMS], board: view(menuBoard()),
      sketchOf: (id: string) => { asked.push(id); return { name: `Schets van ${id}`, heads: [] }; }, ...props,
    });
    const { element } = s;
    const told: string[] = [];
    element.addEventListener('swiped', () => told.push('swiped'));
    element.addEventListener('navigate', (event) => told.push((event as CustomEvent<{ to: string }>).detail.to));
    const app = inside(element, '.app');
    const main = inside(element, 'main');
    const sketches = () => all(element, 'mh-board-sketch') as MhBoardSketch[];
    const point = (type: string, x: number, y = 300, target: EventTarget = main) => {
      const event = new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, bubbles: true, composed: true, cancelable: true });
      Object.defineProperty(event, 'timeStamp', { value: Date.now() });
      target.dispatchEvent(event);
    };
    /** A finger that goes this part of the width across, too slowly to be thrown, and is not lifted. */
    const drag = async (part: number, ms = 400, target?: EventTarget) => {
      const from = part < 0 ? 350 : 40;
      point('pointerdown', from, 300, target);
      for (let passed = 10; passed <= ms; passed += 10) {
        vi.advanceTimersByTime(10);
        point('pointermove', from + (WIDTH * part * passed) / ms, 300, target);
      }
      await settle(element);
    };
    const lift = async (part: number) => {
      point('pointerup', (part < 0 ? 350 : 40) + WIDTH * part);
      await settle(element);
    };
    const later = async (ms: number) => {
      vi.advanceTimersByTime(ms);
      await settle(element);
    };
    return {
      ...s, asked, told, app, main, sketches, point, drag, lift, later,
      swipe: async (part: number, ms?: number) => { await drag(part, ms); await lift(part); },
      /** How far the page is moved; its sketch always as far. */
      offset: () => {
        const moved = /^translateX\((.*)\)$/.exec(main.style.getPropertyValue('transform'))?.[1] ?? '';
        expect(sketches().map((sketch) => sketch.style.getPropertyValue('--_swipe'))).toEqual(sketches().map(() => moved));
        return moved;
      },
      moving: () => app.classList.contains('swiping'),
      sketched: () => sketches().map((sketch) => [sketch.side, sketch.label, sketch.ready]),
      said: () => inside(element, '[aria-live="polite"]').textContent,
      answer: async (layout: DashboardLayout) => { element.board = view(layout); await settle(element); },
    };
  }
  type Phone = Awaited<ReturnType<typeof phone>>;
  /** As at rest: nothing of a swipe is left. */
  const atRest = (s: Phone) => [s.moving(), s.offset(), s.sketched()];
  const REST = [false, '', []];

  test('on a page with a photo behind it that is seen well the sketch has a ground under its name as well', async () => {
    const files = filesContext(fakeFiles([{ name: 'avondmeer' }]));
    for (const [id, over] of [['glas', true], ['rustig', false]] as const) {
      const s = await phone({ photo: { file: 'asset:avondmeer', focus: [50, 50], from: 'theme' }, look: styleOf(BUILT_IN.find((file) => file.id === id)!) });
      s.element.ctx = { ...s.element.ctx, files };
      await settle(s.element);
      await s.drag(-0.2);
      expect([id, s.sketches().map((sketch) => sketch.hasAttribute('over-photo'))]).toEqual([id, [over]]);
    }
  });

  test('to the left is the next one: the page goes along with its sketch beside it, and lifted far enough it opens', async () => {
    const s = await phone();
    expect(atRest(s)).toEqual(REST);
    await s.drag(-0.2);
    expect([s.moving(), s.offset(), s.sketched()]).toEqual([true, '-78px', [['next', 'Kamers', false]]]);
    expect(s.sketches().map((sketch) => [sketch.sketch.name, sketch.parentElement, sketch.previousElementSibling])).toEqual([[`Schets van ${ROOMS_ID}`, s.app, s.main]]);
    // a custom property here would be worked out again for every tile, at every step of the finger
    expect([s.app.getAttribute('style'), s.main.getAttribute('style')]).toEqual([null, 'transform: translateX(-78px);']);
    s.point('pointermove', 350 - WIDTH * 0.4);
    await settle(s.element);
    expect([s.offset(), s.sketched()]).toEqual(['-156px', [['next', 'Kamers', true]]]);
    await s.lift(-0.4);
    // it goes on by itself until the page is gone; only then the dashboard opens
    expect([s.moving(), s.offset(), s.sketched(), s.told]).toEqual([true, '-100%', [['next', 'Kamers', true]], []]);
    await s.later(SWIPE_SETTLE_MS - 1);
    expect([s.moving(), s.told]).toEqual([true, []]);
    vi.advanceTimersByTime(1);
    expect(s.told).toEqual(['swiped', `board:${ROOMS_ID}`]);
    // the sketch stands there until the dashboard does
    expect([s.moving(), s.sketched().length]).toEqual([true, 1]);
    await s.answer(board('d-9', [ownSection('own:z')]));
    expect([atRest(s), all(s.element, 'mh-section').length]).toEqual([REST, 1]);
    await s.later(5000);
    expect([atRest(s), s.told.length]).toEqual([REST, 2]);
  });

  test('what own CSS draws under the page stays where it is while the page goes', async () => {
    const s = await phone();
    s.element.ctx = { ...s.ctx, box: { ...PLAIN_BOX, version: 2, free: { ...NOTHING_FREE, page: true } } };
    await settle(s.element);
    const under = inside(s.element, 'mh-backdrop');
    await s.drag(-0.4);
    expect([s.offset(), under.getAttribute('style'), under.isConnected]).toEqual(['-156px', null, true]);
    await s.lift(-0.4);
    expect([s.offset(), under.getAttribute('style'), inside(s.element, 'mh-backdrop') === under]).toEqual(['-100%', null, true]);
  });

  test('a photo behind the page stays where it is as well, and stays the same one', async () => {
    const files = filesContext(fakeFiles([{ name: 'avondmeer' }]));
    const s = await phone({ photo: { file: 'asset:avondmeer', focus: [50, 50], veil: 70, from: 'theme' } });
    s.element.ctx = { ...s.ctx, files };
    await settle(s.element);
    const under = inside<MhBackdrop>(s.element, 'mh-backdrop');
    const { photo } = under;
    await s.drag(-0.4);
    await s.lift(-0.4);
    expect([s.offset(), under.getAttribute('style'), inside(s.element, 'mh-backdrop') === under, under.photo, photo?.src === null]).toEqual(['-100%', null, true, photo, false]);
  });

  const ground = (s: Phone) => all(s.element, '.ground') as HTMLElement[];

  test('where the page is empty a finger does the same: something lies under it there, only where it is used', async () => {
    const s = await phone();
    const [under] = ground(s);
    expect([under!.nextElementSibling, under!.childNodes.length, under!.getAttribute('part')]).toEqual([s.app, 0, null]);
    await s.drag(-0.4, 400, under);
    expect([s.offset(), s.sketched()]).toEqual(['-156px', [['next', 'Kamers', true]]]);
    const event = new Event('touchmove', { bubbles: true, composed: true, cancelable: true });
    under!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await s.lift(-0.4);
    await s.later(SWIPE_SETTLE_MS);
    expect(s.told).toEqual(['swiped', `board:${ROOMS_ID}`]);
    for (const props of [{ swipe: false }, { swipe: true, density: 'comfortable' }]) {
      Object.assign(s.element, props);
      await settle(s.element);
      expect([props, ground(s)]).toEqual([props, []]);
    }
  });

  test('a finger that comes down while the page goes taps nothing on the one that comes', async () => {
    const s = await phone();
    const tap = () => {
      const event = new Event('click', { bubbles: true, composed: true, cancelable: true });
      Object.defineProperty(event, 'timeStamp', { value: Date.now() });
      s.main.dispatchEvent(event);
      return !event.defaultPrevented;
    };
    await s.swipe(-0.4);
    await s.later(100);
    s.point('pointerdown', 200, 300, ground(s)[0]);
    await s.later(SWIPE_SETTLE_MS);
    await s.answer(board('d-9', [ownSection('own:z')]));
    await s.later(50);
    s.point('pointerup', 200, 300, ground(s)[0]);
    expect(tap()).toBe(false);
    s.point('pointerdown', 200);
    s.point('pointerup', 200);
    expect(tap()).toBe(true);
  });

  test('to the right is the previous one', async () => {
    const s = await phone();
    await s.drag(0.4);
    expect([s.offset(), s.sketched()]).toEqual(['156px', [['previous', 'Overzicht', true]]]);
    await s.lift(0.4);
    expect(s.offset()).toBe('100%');
    await s.later(SWIPE_SETTLE_MS);
    expect(s.told).toEqual(['swiped', 'board:overview']);
  });

  test('thrown over a shorter way it opens too', async () => {
    const s = await phone();
    await s.drag(-0.2, 100);
    expect(s.sketched()).toEqual([['next', 'Kamers', false]]);
    await s.lift(-0.2);
    // the label says where it goes from now on
    expect(s.sketched()).toEqual([['next', 'Kamers', true]]);
    await s.later(SWIPE_SETTLE_MS);
    expect(s.told).toEqual(['swiped', `board:${ROOMS_ID}`]);
  });

  test('not far enough it comes back, and nothing of it is left', async () => {
    const s = await phone();
    await s.swipe(-0.2);
    expect([s.moving(), s.offset(), s.sketched()]).toEqual([true, '0px', [['next', 'Kamers', false]]]);
    await s.later(SWIPE_BACK_MS);
    expect([atRest(s), s.told]).toEqual([REST, []]);
  });

  test('when nobody opens it, it comes back too', async () => {
    const s = await phone();
    await s.swipe(-0.4);
    await s.later(SWIPE_SETTLE_MS);
    expect(s.told).toHaveLength(2);
    await s.later(1);
    expect(atRest(s)).toEqual(REST);
  });

  test('at the end there is no going round: the page gives way a little, without a sketch', async () => {
    const s = await phone({ boards: [OVERVIEW, DESK] });
    await s.drag(-0.4);
    expect([s.moving(), s.offset(), s.sketched()]).toEqual([true, '-31.2px', []]);
    s.point('pointermove', 5);
    expect(s.offset()).toBe('-48px');
    s.point('pointerup', 5);
    await settle(s.element);
    expect(s.offset()).toBe('0px');
    await s.later(SWIPE_BACK_MS);
    expect([atRest(s), s.told, s.asked]).toEqual([REST, [], []]);
    const first = await phone({ boards: [DESK, ROOMS] });
    await first.swipe(0.5);
    await first.later(SWIPE_BACK_MS);
    expect([atRest(first), first.told]).toEqual([REST, []]);
  });

  test('a finger that turns round shows the other one; each is sketched once', async () => {
    const s = await phone();
    await s.drag(-0.1);
    s.point('pointermove', 370);
    await settle(s.element);
    expect([s.offset(), s.sketched()]).toEqual(['20px', [['previous', 'Overzicht', false]]]);
    s.point('pointermove', 300);
    await settle(s.element);
    expect([s.offset(), s.sketched(), s.asked]).toEqual(['-50px', [['next', 'Kamers', false]], [ROOMS_ID, 'overview']]);
    // it is sketched as it is then: the next swipe asks again
    s.point('pointerup', 300);
    await s.later(SWIPE_BACK_MS);
    await s.drag(-0.1);
    expect(s.asked).toEqual([ROOMS_ID, 'overview', ROOMS_ID]);
  });

  test('nothing is drawn again while the page only goes along', async () => {
    const s = await phone();
    await s.drag(-0.1);
    s.point('pointermove', 290);
    expect([s.offset(), s.element.isUpdatePending]).toEqual(['-60px', false]);
    s.point('pointermove', 350 - WIDTH * 0.4);
    expect(s.element.isUpdatePending).toBe(true);
  });

  test('a dashboard nobody can sketch shows its name', async () => {
    const s = await phone({ sketchOf: () => null });
    await s.drag(-0.2);
    expect(s.sketches().map((sketch) => [sketch.sketch, sketch.label])).toEqual([[{ name: 'Kamers', heads: [] }, 'Kamers']]);
  });

  const hidden: RailBoard = { ...DESK, hidden: true };
  test.each<[string, Record<string, unknown>, ((s: Phone) => unknown)?]>([
    ['it is switched off', { swipe: false }],
    ['the screen is wider than a phone', { density: 'comfortable' }],
    ['something lies over the dashboard', { overlaid: true }],
    ['the dashboard is being edited', { editing: true }],
    ['tiles are made wider or narrower', { sizing: true }],
    ['the dashboard is loading', { phase: 'loading' }],
    ['the Homey cannot be reached', { phase: 'unreachable' }],
    ['the rest screen lies over it', {}, (s) => s.element.toggleAttribute('resting', true)],
    ['a room is open', { room: { id: 'z', name: 'Zolder', icon: 'weekend', deviceIds: [] } }],
    ['a menu is open', {}, async (s) => {
      inside(inside(s.element, 'mh-nav-bar'), '[aria-haspopup]').click();
      await settle(inside(s.element, 'mh-nav-bar') as never);
      await settle(inside(inside(s.element, 'mh-nav-bar'), 'mh-menu') as never);
    }],
    ['a lamp is being dimmed', {}, async (s) => { dim(s.element, 'start', 0.5); await settle(s.element); }],
    ['the open dashboard does not stand in the bar', { boards: [OVERVIEW, ROOMS] }],
    ['the open dashboard stands in the bar only because it is open', { boards: [OVERVIEW, hidden, ROOMS] }],
    ['there is nothing else to go to', { boards: [DESK] }],
  ])('not while %s', async (_name, props, before) => {
    const s = await phone(props);
    for (const part of [-0.5, 0.5]) {
      // each time anew: a menu closes by the finger that comes down
      await before?.(s);
      await s.drag(part);
      expect(atRest(s)).toEqual(REST);
      await s.lift(part);
      await s.later(5000);
    }
    expect([atRest(s), s.told, s.asked]).toEqual([REST, [], []]);
  });

  test('one that is not in the bar is passed over', async () => {
    const s = await phone({ boards: [OVERVIEW, DESK, { ...DESK, id: 'd-2', name: 'Verborgen', hidden: true }, ROOMS] });
    await s.drag(-0.2);
    expect(s.sketched()).toEqual([['next', 'Kamers', false]]);
  });

  test('whoever asked for less movement sees only the label, and the dashboard is there at once', async () => {
    lessMotion();
    const s = await phone();
    await s.drag(-0.4);
    expect([s.offset(), s.sketched()]).toEqual(['', [['next', 'Kamers', true]]]);
    await s.lift(-0.4);
    expect([s.offset(), s.told]).toEqual(['', ['swiped', `board:${ROOMS_ID}`]]);
    await s.answer(board('d-9', []));
    expect(atRest(s)).toEqual(REST);
    const back = await phone();
    await back.swipe(-0.2);
    expect([atRest(back), back.told]).toEqual([REST, []]);
    const end = await phone({ boards: [OVERVIEW, DESK] });
    await end.drag(-0.4);
    expect([end.offset(), end.sketched()]).toEqual(['', []]);
  });

  test('a screen reader hears where it is now; a tap in the bar says nothing more than before', async () => {
    const s = await phone();
    await s.swipe(-0.4);
    expect(s.said()).toBe('');
    await s.later(SWIPE_SETTLE_MS);
    await s.answer(board('d-9', []));
    expect(s.said()).toBe('Kamers');
    const tapped = await phone();
    inside(inside(tapped.element, 'mh-nav-bar'), '.boards button').click();
    await tapped.answer(board('d-9', []));
    expect([tapped.told, tapped.said()]).toEqual([['board:overview'], '']);
  });

  test('the focus stays in the content, or where it was in the bar', async () => {
    const s = await phone();
    const [section] = all(s.element, 'mh-section') as MhSection[];
    inside(section!.shadowRoot!.querySelector('mh-sensor-tile')!, '.face').focus();
    expect(s.main.contains(s.element.shadowRoot!.activeElement)).toBe(true);
    await s.swipe(-0.4);
    await s.later(SWIPE_SETTLE_MS);
    await s.answer(board('d-9', []));
    expect(deepFocus()).toBe(s.main);
    s.element.remove();
    const bar = await phone();
    const button = inside(inside(bar.element, 'mh-nav-bar'), '.boards button');
    button.focus();
    await bar.swipe(-0.4);
    await bar.later(SWIPE_SETTLE_MS);
    await bar.answer(board('d-9', []));
    expect(deepFocus()).toBe(button);
    bar.element.remove();
    // nothing had it: a finger alone gives nothing the focus
    const none = await phone();
    await none.swipe(-0.4);
    await none.later(SWIPE_SETTLE_MS);
    await none.answer(board('d-9', []));
    expect(deepFocus()).toBe(document.body);
  });

  // ----- told once -----

  const tips = (s: Phone) => all(s.element, 'mh-swipe-tip') as HTMLElement[];
  const okOf = (tip: HTMLElement) => inside(tip, 'mh-button').shadowRoot!.querySelector('button')!;

  test('the tip lies outside the page, after the bar, and the bar keeps room for it', async () => {
    const s = await phone({ swipeTip: true });
    expect([...s.app.children].map((part) => part.localName)).toEqual(['mh-nav-bar', 'mh-swipe-tip', 'main']);
    const bar = inside<HTMLElement & { above: number }>(s.element, 'mh-nav-bar');
    const [tip] = tips(s);
    tip!.dispatchEvent(new CustomEvent('swipe-tip-height', { detail: { height: 70 }, bubbles: true, composed: true }));
    await settle(s.element);
    expect(bar.above).toBe(70);
    s.element.swipeTip = false;
    await settle(s.element);
    expect([tips(s).length, bar.above]).toEqual([0, 0]);
  });

  test('its room stays while something lies over the page, so that the page does not become shorter under it', async () => {
    const s = await phone({ swipeTip: true });
    const room = () => (all(s.element, '.tip-room') as HTMLElement[]).map((part) => [part.parentElement, part.style.height, part.childNodes.length]);
    expect(room()).toEqual([]);
    tips(s)[0]!.dispatchEvent(new CustomEvent('swipe-tip-height', { detail: { height: 68 }, bubbles: true, composed: true }));
    s.element.overlaid = true;
    await settle(s.element);
    expect([tips(s), room()]).toEqual([[], [[s.app, '68px', 0]]]);
    // the tip that comes back has it from the start, and not only once it is measured
    s.element.overlaid = false;
    s.element.requestUpdate();
    let height = '';
    void s.element.updateComplete.then(() => { height = tips(s)[0]!.style.height; });
    await settle(s.element);
    expect([height, room()]).toEqual(['68px', []]);
    // told meanwhile, or nowhere to go: no room either
    s.element.overlaid = true;
    s.element.swipeTip = false;
    await settle(s.element);
    expect(room()).toEqual([]);
    Object.assign(s.element, { swipeTip: true, boards: [DESK] });
    await settle(s.element);
    expect(room()).toEqual([]);
  });

  test('without it there is nothing of it', async () => {
    const s = await phone();
    expect([...s.app.children].map((part) => part.localName)).toEqual(['mh-nav-bar', 'main']);
    expect(inside<HTMLElement & { above: number }>(s.element, 'mh-nav-bar').above).toBe(0);
  });

  test.each<[string, Record<string, unknown>]>([
    ['it is switched off', { swipe: false }],
    ['the screen is wider than a phone', { density: 'comfortable' }],
    ['something lies over the dashboard', { overlaid: true }],
    ['the dashboard is being edited', { editing: true }],
    ['tiles are made wider or narrower', { sizing: true }],
    ['the dashboard is loading', { phase: 'loading' }],
    ['the Homey cannot be reached', { phase: 'unreachable' }],
    ['a room is open', { room: { id: 'z', name: 'Zolder', icon: 'weekend', deviceIds: [] } }],
    ['the open dashboard stands in the bar only because it is open', { boards: [OVERVIEW, hidden, ROOMS] }],
    ['there is nothing else to go to', { boards: [DESK] }],
  ])('no tip while %s; it comes back after that', async (_name, props) => {
    const s = await phone({ swipeTip: true, ...props });
    expect(tips(s)).toEqual([]);
    Object.assign(s.element, { swipe: true, density: 'phone', overlaid: false, editing: false, sizing: false, phase: 'ready', room: null, boards: [OVERVIEW, DESK, ROOMS] });
    await settle(s.element);
    expect(tips(s)).toHaveLength(1);
  });

  test('it stays while a lamp is dimmed, and while a finger takes the page along and lets it go', async () => {
    const s = await phone({ swipeTip: true });
    const [tip] = tips(s);
    dim(s.element, 'start', 0.5);
    await settle(s.element);
    expect(tips(s)).toEqual([tip]);
    dim(s.element, 'end', 0.5);
    await s.later(DIM_CLOSE_MS);
    await s.drag(-0.2);
    expect([s.moving(), tips(s)]).toEqual([true, [tip]]);
    await s.lift(-0.2);
    await s.later(SWIPE_BACK_MS);
    expect([atRest(s), tips(s)]).toEqual([REST, [tip]]);
  });

  test('a menu does not lie under it: the tip makes way for that of the bar, of a section and of the hero', async () => {
    const css = [MhDashboard.styles].flat(9).map((sheet) => String((sheet as { cssText?: string }).cssText ?? '')).join('\n');
    const [, owners] = /\.app:has\(([^)]*)\) > mh-swipe-tip \{ visibility: hidden; \}/.exec(css)!;
    expect(owners!.split(', ')).toEqual(['> mh-nav-bar[menu-open]', 'mh-section[menu-open]', 'mh-hero[menu-open]']);
    // each of them says so itself
    const s = await phone({ swipeTip: true });
    inside(inside(s.element, 'mh-nav-bar'), '[aria-haspopup]').click();
    await settle(inside(s.element, 'mh-nav-bar') as never);
    expect(inside(s.element, 'mh-nav-bar').matches(owners!.split(', ')[0]!.slice(2))).toBe(true);
    const section = inside<MhSection>(s.element, 'mh-section');
    section.menuOpen = true;
    await settle(section);
    expect(section.matches('mh-section[menu-open]')).toBe(true);
  });

  test('"Begrepen" puts the focus in the page, with a finger too, and the next Tab is for what stands there', async () => {
    for (const focused of [true, false]) {
      const s = await phone({ swipeTip: true });
      const done = record(s.element, 'swipe-tip-ok');
      s.element.addEventListener('swipe-tip-ok', () => { s.element.swipeTip = false; });
      const ok = okOf(tips(s)[0]!);
      if (focused) ok.focus();
      ok.click();
      await settle(s.element);
      expect([done.length, tips(s).length, deepFocus()]).toEqual([1, 0, s.main]);
      s.element.remove();
    }
  });

  test('when it goes by itself the focus is not lost', async () => {
    const s = await phone({ swipeTip: true });
    okOf(tips(s)[0]!).focus();
    s.element.swipeTip = false;
    await settle(s.element);
    expect([tips(s).length, deepFocus()]).toEqual([0, s.main]);
    // where the focus was somewhere else it stays there
    s.element.swipeTip = true;
    await settle(s.element);
    const button = inside(inside(s.element, 'mh-nav-bar'), '.boards button');
    button.focus();
    s.element.swipeTip = false;
    await settle(s.element);
    expect(deepFocus()).toBe(button);
  });

  test('nobody listens where it is not used, nor once it is switched off or gone', async () => {
    const s = await phone({ swipe: false });
    // that of scrolling is shared with the tiles, which are there all the time
    const heard: string[] = [];
    for (const target of [window, document, s.main]) {
      const name = (type: string) => `${target === s.main ? 'main' : target === window ? 'window' : 'document'} ${type}`;
      const [add, remove] = [target.addEventListener.bind(target), target.removeEventListener.bind(target)] as ((...all: unknown[]) => void)[];
      vi.spyOn(target, 'addEventListener').mockImplementation((...all: unknown[]) => { if (all[0] !== 'scroll') heard.push(name(String(all[0]))); add!(...all); });
      vi.spyOn(target, 'removeEventListener').mockImplementation((...all: unknown[]) => {
        const at = heard.indexOf(name(String(all[0])));
        if (at !== -1) heard.splice(at, 1);
        remove!(...all);
      });
    }
    const swipes = () => heard.includes('main touchmove');
    s.element.canUndo = true;
    await settle(s.element);
    expect(heard).toEqual([]);
    s.element.swipe = true;
    await settle(s.element);
    expect(heard).toEqual(expect.arrayContaining(['window pointerdown', 'window pointermove', 'window pointerup', 'main touchmove', 'main click']));
    s.element.density = 'comfortable';
    await settle(s.element);
    expect(swipes()).toBe(false);
    s.element.density = 'phone';
    await settle(s.element);
    expect(swipes()).toBe(true);
    s.element.remove();
    expect(swipes()).toBe(false);
    document.body.append(s.element);
    await settle(s.element);
    expect(swipes()).toBe(true);
    s.element.swipe = false;
    await settle(s.element);
    expect(heard).toEqual([]);
  });

  test('the dashboard it goes to is taken away meanwhile: the page comes back', async () => {
    const s = await phone();
    await s.drag(-0.4);
    s.element.boards = [OVERVIEW, DESK];
    await settle(s.element);
    expect([s.offset(), s.sketched()]).toEqual(['0px', [['next', 'Kamers', false]]]);
    // the finger that is still there does nothing more
    s.point('pointermove', 100);
    expect(s.offset()).toBe('0px');
    await s.lift(-0.4);
    await s.later(SWIPE_BACK_MS);
    expect([atRest(s), s.told]).toEqual([REST, []]);
    // and also when it was already on its way
    const late = await phone();
    await late.swipe(-0.4);
    late.element.boards = [OVERVIEW, DESK];
    await settle(late.element);
    await late.later(SWIPE_SETTLE_MS + SWIPE_BACK_MS);
    expect([atRest(late), late.told]).toEqual([REST, []]);
  });

  test('another dashboard stands there meanwhile: the swipe is over', async () => {
    for (const lifted of [false, true]) {
      const s = await phone();
      await s.drag(-0.4);
      if (lifted) await s.lift(-0.4);
      s.element.board = view(board('d-9', [ownSection('own:z')]));
      s.element.boards = [OVERVIEW, { ...DESK, id: 'd-9' }, ROOMS];
      await settle(s.element);
      expect(atRest(s)).toEqual(REST);
      if (!lifted) await s.lift(-0.4);
      await s.later(5000);
      expect([atRest(s), s.told]).toEqual([REST, []]);
      s.element.remove();
    }
  });

  test('the open dashboard changes on the hub, and stays: the swipe goes on', async () => {
    const s = await phone();
    await s.drag(-0.4);
    s.element.board = view(menuBoard());
    await settle(s.element);
    expect([s.offset(), s.sketched()]).toEqual(['-156px', [['next', 'Kamers', true]]]);
    await s.lift(-0.4);
    await s.later(SWIPE_SETTLE_MS);
    expect(s.told).toEqual(['swiped', `board:${ROOMS_ID}`]);
  });

  test('something comes over the dashboard meanwhile: the page comes back, and nothing opens under it', async () => {
    for (const lifted of [false, true]) {
      const s = await phone();
      await s.drag(-0.4);
      if (lifted) await s.lift(-0.4);
      s.element.overlaid = true;
      await settle(s.element);
      expect(s.offset()).toBe('0px');
      if (!lifted) await s.lift(-0.4);
      await s.later(5000);
      expect([atRest(s), s.told]).toEqual([REST, []]);
      s.element.remove();
    }
  });

  test('a new finger while the page comes back swipes again; while it goes out nothing does', async () => {
    const s = await phone();
    await s.swipe(-0.2);
    await s.later(100);
    await s.drag(-0.4);
    expect([s.moving(), s.offset()]).toEqual([true, '-156px']);
    await s.later(SWIPE_BACK_MS);
    expect([s.moving(), s.offset()]).toEqual([true, '-156px']);
    await s.lift(-0.4);
    s.point('pointerdown', 40);
    vi.advanceTimersByTime(20);
    s.point('pointermove', 100);
    expect(s.offset()).toBe('-100%');
    await s.later(SWIPE_SETTLE_MS);
    expect(s.told).toEqual(['swiped', `board:${ROOMS_ID}`]);
  });

  test('a second finger that swipes while the page still goes out brings the dashboard at once, and goes on from there', async () => {
    const MORE = { ...DESK, id: 'd-9', name: 'Meer' };
    for (const further of [true, false]) {
      const s = await phone({ boards: [OVERVIEW, DESK, MORE, ROOMS] });
      s.element.addEventListener('navigate', (event) => {
        if ((event as CustomEvent<{ to: string }>).detail.to === 'board:d-9') s.element.board = view(board('d-9', [ownSection('own:z')]));
      });
      await s.swipe(-0.4);
      await s.later(100);
      const [on] = ground(s);
      s.point('pointerdown', 340, 300, on);
      expect([s.told, s.offset()]).toEqual([[], '-100%']);
      vi.advanceTimersByTime(20);
      s.point('pointermove', 300, 300, on);
      await settle(s.element);
      expect([s.told, atRest(s)]).toEqual([['swiped', 'board:d-9'], REST]);
      if (further) {
        s.point('pointermove', 220, 300, on);
        await settle(s.element);
        expect([s.offset(), s.sketched()]).toEqual(['-120px', [['next', 'Kamers', false]]]);
      }
      vi.advanceTimersByTime(20);
      s.point('pointerup', 190, 300, on);
      await settle(s.element);
      expect([s.offset(), s.sketched()]).toEqual(['-100%', [['next', 'Kamers', true]]]);
      await s.later(SWIPE_SETTLE_MS);
      expect(s.told).toEqual(['swiped', 'board:d-9', 'swiped', `board:${ROOMS_ID}`]);
      s.element.remove();
    }
  });

  test('taken off the page it ends at once', async () => {
    const s = await phone();
    await s.swipe(-0.4);
    s.element.remove();
    document.body.append(s.element);
    await s.later(5000);
    expect([atRest(s), s.told]).toEqual([REST, []]);
  });

  test('at rest the content has nothing of it: no layer, no class, no attribute', async () => {
    const s = await phone();
    const plain = await phone({ swipe: false });
    const attributes = (part: Element) => part.getAttributeNames().map((name) => [name, part.getAttribute(name)]);
    const same = () => expect([attributes(s.main), attributes(s.app)]).toEqual([attributes(plain.main), attributes(plain.app)]);
    same();
    await s.swipe(-0.2);
    await s.later(SWIPE_BACK_MS);
    same();
    const css = MhDashboard.styles.map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
    expect(css).toMatch(/\.swiping\.back > :is\(main, mh-board-sketch\) \{ transition: transform var\(--motion-spatial\); \}/);
    expect(css).toMatch(/\.swiping\.out > :is\(main, mh-board-sketch\) \{ transition: transform var\(--motion-effects\); \}/);
    // what goes away cannot be tapped any more
    expect(css).toMatch(/\.swiping\.out > main \{ pointer-events: none; \}/);
    const moves = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, , body]) => /will-change|overflow: clip|transition: transform/.test(body!)).map(([, selector]) => selector!.trim());
    expect([moves.length > 0, moves.filter((selector) => !selector.includes('.swiping'))]).toEqual([true, []]);
  });

  /** What stands under the header is so high on the page, which is scrolled down. How often that was asked is told back. */
  const under = (element: Element, top: number, scrolled = 0) => {
    vi.stubGlobal('scrollY', scrolled);
    return vi.spyOn(inside(element, 'mh-header').nextElementSibling!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top - scrolled, WIDTH, 900));
  };
  const starts = (s: Phone) => s.sketches().map((sketch) => sketch.start);

  test('the cards of the sketch begin where the page itself begins under its header, measured once in a swipe', async () => {
    const s = await phone();
    const asked = under(s.element, 172);
    await s.drag(-0.4);
    s.point('pointermove', 370);
    await settle(s.element);
    expect([s.sketched(), starts(s), asked.mock.calls.length]).toEqual([[['previous', 'Overzicht', false]], [172], 1]);
    s.point('pointerup', 370);
    await s.later(SWIPE_BACK_MS);
    // scrolled down it is as if the page stands at its top, as the other one will; and it is measured anew
    under(s.element, 148, 600);
    await s.drag(-0.2);
    expect([starts(s), asked.mock.calls.length]).toEqual([[148], 2]);
  });

  test('a dashboard that hides its header tells nothing: then it is as it was the last time, or else right under the name', async () => {
    const panel = view(board('d-1', [], { arrangement: { kind: 'panel', hideHeader: true } }));
    const s = await phone({ board: panel });
    expect(all(s.element, 'mh-header')).toEqual([]);
    await s.drag(-0.2);
    expect(starts(s)).toEqual([0]);
    await s.lift(-0.2);
    await s.later(SWIPE_BACK_MS);
    await s.answer(menuBoard());
    under(s.element, 172);
    await s.swipe(-0.2);
    await s.later(SWIPE_BACK_MS);
    s.element.board = panel;
    await settle(s.element);
    await s.drag(-0.2);
    expect(starts(s)).toEqual([172]);
  });

  test('after a key the content has a ring for its focus: not while it moves, when that would be a line between the two dashboards', () => {
    const css = MhDashboard.styles.map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
    // a class wins from :focus-visible, the name of an element does not
    expect(css).toMatch(/\.app\.swiping > main \{ outline: none; \}/);
    const rings = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, , body]) => /outline: none/.test(body!)).map(([, selector]) => selector!.replace(/\/\*.*?\*\//gs, '').trim());
    expect(rings).toEqual(['main', '.app.swiping > main']);
  });

  test('it waits as long as the movement takes', () => {
    expect([rustigExpressive.system['motion-effects'], rustigExpressive.system['motion-spatial']].map((motion) => Number.parseInt(motion!, 10))).toEqual([SWIPE_SETTLE_MS, SWIPE_BACK_MS]);
  });
});

test('the menu of an own widget is called what its file calls it, or what the tile is called', async () => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', id: 'card', version: 2, permissions: [], name: { nl: 'Kamerkaart', en: 'Room card' }, html: '', css: '', js: '' });
  if (!parsed.ok) throw new Error(parsed.reason);
  const own = (id: string, widget: string, label: string | null) => ({ ...tileLayout({ kind: 'widget', id, size: 'single', widget, settings: {} }), label });
  const e = await editing(board('d-1', [ownSection('own:a', [own('w-1', 'own:card', null), own('w-2', 'own:card', 'Beneden'), own('w-3', 'own:gone', null)], { name: 'Kamer', icon: 'weekend' })]));
  e.ctx.widgets = { boards: () => [], openBoard: () => {}, own: () => [parsed.widget] };
  const labels: string[] = [];
  for (const id of ['w-1', 'w-2', 'w-3']) {
    await e.openMenu(id);
    labels.push(e.menu().label);
  }
  expect(labels).toEqual(['Menu van Kamerkaart', 'Menu van Beneden', 'Menu van Widget']);
});

test('whether a long floor plan lies on its side on a phone is chosen for the section of this dashboard', async () => {
  const e = await editing(board('d-1', [ownSection('own:a', [], { plan: { floors: [aFloor()] }, name: 'Camper', icon: 'camper' })]));
  const section = inside<MhSection>(e.element, 'mh-section');
  inside(section, 'mh-section-menu').dispatchEvent(new CustomEvent('select', { detail: { group: 'plan-turn', id: 'never' } }));
  expect(e.edits.map(({ edit }) => edit)).toEqual([{ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:a', plan: { floors: [aFloor()], turn: 'never' } }]);
});
