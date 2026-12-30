import { expect, test, type Locator, type Page } from '@playwright/test';
import type { HubLayout, SectionLayout, TileLayout } from '../src/layout/types';
import { doorArea } from '../src/plan/area';
import type { PlanFloor, PlanOutline, PlanRoom, PlanSpot } from '../src/plan/types';
import { LAPTOP, PHONE, asked, coloursAt, hubRaw, lamp, openPlan, planOf, pointOf, says, section, settled, spot, tile, touched } from './plan-tools';
import { drag, finger, type Point } from './touch';

// Drawing a floor plan by hand in the whole app: with a mouse and the keys on a laptop from nothing to a room that lights up as
// its lamp, with a finger on a phone, and what stays seen of a lock, a window and an alarm whatever is drawn or written over them.

interface App extends HTMLElement { controller: { getState(): { layout: HubLayout } } }
type Spot = readonly [x: number, y: number];

const HOME = 'own:home';
const EMPTY: PlanFloor = { id: 'f-1', name: 'Binnen', w: 1000, h: 640, rooms: [], shapes: [], items: [], doors: [], texts: [] };
/** One dashboard with one section: these tiles, and this plan when there is one. */
const homeWith = (tiles: TileLayout[], floor?: PlanFloor) => ({
  raw: hubRaw(), board: 'd-home',
  layout: { known: [], names: {}, dashboards: [{ id: 'd-home', name: 'Thuis', icon: 'home', arrangement: { kind: 'grid', columns: 1 }, sections: [section(HOME, 'Thuis', 'home', tiles, floor ? { plan: { floors: [floor] } } : {})] }] } satisfies HubLayout,
});
/** What stands in the house of these tests, each on these places. */
const TILES = {
  mood: (...at: PlanSpot[]) => lamp('mood', 'living-mood', ...at),
  reading: (...at: PlanSpot[]) => lamp('reading', 'living-reading', ...at),
  warmth: (...at: PlanSpot[]) => tile('warmth', { kind: 'sensor', deviceId: 'bedroom-climate', capabilityId: 'measure_temperature', showCapabilityTitle: false }, ...at),
  window: (...at: PlanSpot[]) => tile('window', { kind: 'sensor', deviceId: 'bedroom-window', capabilityId: 'alarm_contact', showCapabilityTitle: false }, ...at),
  lock: (...at: PlanSpot[]) => tile('lock', { kind: 'guard', deviceId: 'hall-lock' }, ...at),
  smoke: (...at: PlanSpot[]) => tile('smoke', { kind: 'generic', deviceId: 'kitchen-smoke', capabilityId: 'alarm_smoke' }, ...at),
};

/** A picture for whoever wants to look too. */
const shot = (page: Page, name: string): Promise<Buffer> => page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: 'disabled' });
const editorOf = (page: Page): Locator => page.locator('mh-plan-editor');
const tool = (page: Page, name: string): Locator => editorOf(page).getByRole('toolbar', { name: 'Gereedschap' }).getByRole('button', { name, exact: true });
const thing = (page: Page, name: string): Locator => editorOf(page).locator('.thing').and(page.getByRole('button', { name: new RegExp(`^${name}(,|$)`) }));
const chip = (page: Page, name: string): Locator => editorOf(page).locator('.todo .chip', { hasText: name });
const bar = (page: Page): Locator => editorOf(page).locator('mh-edit-bar');
/** What there is to set of what is chosen: beside the plan, or in the sheet of a phone. */
const panel = (page: Page): Locator => editorOf(page).locator('.panel:has(.chosen)');
const choice = (page: Page, name: string): Locator => panel(page).getByRole('radio', { name, exact: true });

const kept = (page: Page): Promise<SectionLayout> => page.evaluate((id) => {
  const { dashboards } = document.querySelector<App>('mh-app')!.controller.getState().layout;
  return dashboards.flatMap(({ sections }) => sections ?? []).find((section) => section.id === id)!;
}, HOME);
const floorOf = async (page: Page): Promise<PlanFloor> => (await kept(page)).plan!.floors[0] as PlanFloor;
const placeOf = async (page: Page, id: string): Promise<PlanSpot | undefined> => (await kept(page)).tiles.find((tile) => tile.id === id)?.at?.[0];

/** Where units of the floor are on the screen, while all of it is seen. */
async function at(page: Page, [x, y]: Spot): Promise<Point> {
  const box = (await editorOf(page).locator('.stage').boundingBox())!;
  const unit = box.width / EMPTY.w;
  return { x: box.x + x * unit, y: box.y + y * unit };
}
const middleOf = async (target: Locator): Promise<Point> => { const { x, y, width, height } = (await target.boundingBox())!; return { x: x + width / 2, y: y + height / 2 }; };
const click = async (page: Page, place: Spot): Promise<void> => { const { x, y } = await at(page, place); await page.mouse.move(x, y); await page.mouse.click(x, y); };
const tap = async (page: Page, place: Spot): Promise<void> => { const { x, y } = await at(page, place); await page.touchscreen.tap(x, y); };
async function pull(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await page.mouse.up();
}
/** A picture of the floor on the page, with nothing around it. */
const pictureOf = (plan: Locator): Promise<Buffer> => plan.locator('.stage').screenshot({ animations: 'disabled' });

const FIVE: Spot[] = [[100, 80], [620, 80], [620, 320], [420, 500], [100, 500]];

test('a floor plan is drawn by hand with a mouse, lights up as its lamp, is there after loading again and can be taken back to nothing', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP, { house: homeWith([TILES.mood(), TILES.reading(), TILES.warmth(), TILES.window()]) });
  await page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
  await page.locator('mh-dashboard mh-section mh-section-menu button').first().click();
  await page.getByRole('menuitem', { name: 'Plattegrond maken', exact: true }).click();

  await test.step('five corners make a shape, that becomes a room of the house', async () => {
    await tool(page, 'Vrije vorm').click();
    for (const corner of FIVE) await click(page, corner);
    // near the first one is on it
    await click(page, [106, 86]);
    expect((await floorOf(page)).shapes).toMatchObject([{ shape: { points: FIVE }, line: 'thin' }]);
    await shot(page, '1-shape');
    await panel(page).getByRole('button', { name: 'Er een kamer van maken' }).click();
    await panel(page).getByRole('textbox', { name: 'Naam', exact: true }).fill('Slaapkamer');
    await panel(page).getByRole('button', { name: 'Kamers koppelen…' }).click();
    await expect(editorOf(page).getByRole('combobox', { name: 'Slaapkamer' })).toHaveValue('bedroom');
    await shot(page, '2-link');
    await editorOf(page).getByRole('button', { name: 'Koppelen', exact: true }).click();
    await expect.poll(async () => (await floorOf(page)).rooms).toMatchObject([{ name: 'Slaapkamer', zone: 'bedroom', shape: { points: FIVE } }]);
  });

  await test.step('a door comes in its wall, and a window in the one that slants', async () => {
    await tool(page, 'Deur').click();
    await click(page, [260, 504]);
    await tool(page, 'Deur').click();
    await click(page, [523, 409]);
    await choice(page, 'Raam').click();
    await expect.poll(async () => (await floorOf(page)).doors).toMatchObject([{ kind: 'door', y1: 500, y2: 500 }, { kind: 'window' }]);
  });

  await test.step('a bed is dragged into the corner and turned, and a text is typed over', async () => {
    await tool(page, 'Meubel').click();
    await editorOf(page).locator('mh-plan-items').getByRole('button', { name: 'Bed', exact: true }).click();
    await expect(thing(page, 'Bed')).toBeFocused();
    await pull(page, await middleOf(thing(page, 'Bed')), await at(page, [183, 183]));
    // it jumped to both walls
    expect((await floorOf(page)).items).toMatchObject([{ kind: 'bed', x: 100, y: 80, w: 160, h: 200, turn: 0 }]);
    await panel(page).getByRole('button', { name: 'Een kwartslag draaien' }).click();
    await expect.poll(async () => (await floorOf(page)).items).toMatchObject([{ w: 200, h: 160, turn: 90 }]);
    await tool(page, 'Tekst').click();
    await click(page, [360, 440]);
    await page.keyboard.type('Leeshoek');
    await expect.poll(async () => (await floorOf(page)).texts).toMatchObject([{ x: 360, y: 440, text: 'Leeshoek' }]);
  });

  await test.step('a lamp colours the room it stands in, and a thermometer gets a text of its own while the plan stays in sight', async () => {
    await chip(page, 'Sfeerlamp').click();
    await choice(page, 'Vlak').click();
    await expect(choice(page, 'Slaapkamer')).toBeChecked();
    // the panel of a point is higher than the screen, and what is not on the plan yet is at its end
    await chip(page, 'Klimaatsensor').scrollIntoViewIfNeeded();
    await expect(editorOf(page).locator('.stage')).toBeInViewport({ ratio: 1 });
    await pull(page, await middleOf(chip(page, 'Klimaatsensor')), await at(page, [500, 140]));
    await expect.poll(() => placeOf(page, 'warmth')).toMatchObject({ x: 500, y: 140 });
    await choice(page, 'Waarde').first().click();
    await choice(page, 'Eigen tekst').click();
    await panel(page).getByRole('textbox', { name: 'Tekst bij dit punt' }).fill('Nu {value} in bed');
    await expect(editorOf(page).locator('.stage')).toBeInViewport({ ratio: 1 });
    await expect(editorOf(page).locator('.stage mh-plan-drawing')).toContainText('Nu 17,6 °C in bed');
    await shot(page, '3-own-text');
  });

  await test.step('with the keys it is one step from what is chosen to its panel, and one back', async () => {
    await thing(page, 'Bed').focus();
    await page.keyboard.press('Enter');
    await expect(bar(page)).toContainText('Enter gaat naar de instellingen');
    await page.keyboard.press('Enter');
    await expect(panel(page).getByRole('textbox', { name: 'x', exact: true })).toBeFocused();
    await panel(page).getByRole('button', { name: 'Een kwartslag draaien' }).focus();
    await page.keyboard.press('Escape');
    await expect(thing(page, 'Bed')).toBeFocused();
  });

  const made = await kept(page);
  const drawn = async (page: Page, name: string): Promise<void> => {
    const plan = planOf(page);
    await settled(plan);
    await says(page, 'living-mood', 'onoff', true);
    await says(page, 'living-mood', 'light_saturation', 1);
    await says(page, 'living-mood', 'dim', 1);
    await expect(plan.locator('mh-plan-drawing .area.light')).toHaveCount(1);
    // the floor beside the bed and past the wall that slants, in the colour of the lamp and of another one
    const [inside, outside]: [Spot, Spot] = [[560, 220], [570, 460]];
    const colours = async (hue: number) => {
      await says(page, 'living-mood', 'light_hue', hue);
      await settled(plan);
      return coloursAt(page, await pictureOf(plan), EMPTY.w, { inside, outside });
    };
    const [red, blue] = [await colours(0), await colours(0.66)];
    await shot(page, name);
    expect(red.inside[0] - red.inside[2]).toBeGreaterThan(60);
    expect(blue.inside[2] - blue.inside[0]).toBeGreaterThan(60);
    expect(red.outside).toEqual(blue.outside);
    // everything can be touched in its middle, and the text of the thermometer is there with all of its words
    const { all } = await touched(plan);
    expect(all.map(({ name, onTop }) => [name.split(',')[0], onTop])).toEqual(expect.arrayContaining([['Sfeerlamp', true], ['Klimaatsensor', true]]));
    const words = plan.locator('mh-plan-drawing .label:not(.unplaced)', { hasText: 'Nu 17,6 °C in bed' });
    await expect(words).toBeVisible();
    expect(await words.evaluate((own) => [own, ...own.querySelectorAll('*')].every((one) => one.scrollWidth <= one.clientWidth || getComputedStyle(one).display === 'inline'))).toBe(true);
  };
  await test.step('on the page the floor has the colour of the lamp up to its walls, also when it is loaded anew', async () => {
    await bar(page).getByRole('button', { name: 'Klaar' }).click();
    await drawn(page, '4-lit');
    const again = await page.context().newPage();
    await again.goto('/');
    await drawn(again, '5-again');
    expect(await kept(again)).toEqual(made);
    await again.close();
  });

  await test.step('all that was drawn is taken back step by step, until the floor is empty', async () => {
    await page.locator('mh-dashboard mh-section mh-section-menu button').first().click();
    await page.getByRole('menuitem', { name: 'Plattegrond bewerken', exact: true }).click();
    const [things, back] = [editorOf(page).locator('.thing'), bar(page).getByRole('button', { name: 'Ongedaan maken' })];
    await expect(things).toHaveCount(7);
    let steps = 0;
    for (; steps < 40 && (await things.count()) > 0; steps += 1) await back.click();
    // one for each thing at the least, and what was set of them
    expect([steps >= 7, steps < 40, (await kept(page)).tiles.filter(({ at }) => at).length]).toEqual([true, true, 0]);
    expect(await floorOf(page)).toEqual({ ...EMPTY, id: (await floorOf(page)).id });
    await shot(page, '6-empty');
  });
  await clean();
});

/** A room with a closet over a corner of it, and a hall with a lock in its door. */
const ROOM: PlanRoom = { id: 'r-room', name: 'Slaapkamer', shape: { x: 60, y: 60, w: 480, h: 400 } };
const CLOSET: PlanRoom = { id: 'r-closet', name: 'Kast', shape: { points: [[60, 340], [220, 340], [220, 460], [60, 460]] } };
const HALL: PlanRoom = { id: 'r-hall', name: 'Gang', shape: { x: 600, y: 60, w: 340, h: 500 } };
const FLOOR: PlanFloor = { ...EMPTY, rooms: [ROOM, CLOSET, HALL], doors: [{ id: 'd-window', kind: 'window', x1: 200, y1: 60, x2: 320, y2: 60, hinge: 'start', side: 1 }, { id: 'd-front', kind: 'door', x1: 940, y1: 250, x2: 940, y2: 340, hinge: 'start', side: 1 }] };
const area = (outline: PlanOutline) => ({ area: outline });
const GUARDED = [
  TILES.mood(spot(EMPTY.id, 420, 260, 'area', area(ROOM.shape))),
  TILES.window(spot(EMPTY.id, 260, 80, 'area', { ...area(doorArea(FLOOR.doors[0]!, FLOOR)), label: { text: 'Op slot' } })),
  TILES.lock(spot(EMPTY.id, 880, 295, 'area', { ...area(doorArea(FLOOR.doors[1]!, FLOOR)), label: { text: 'Op slot' } })),
  TILES.smoke(spot(EMPTY.id, 760, 480, 'area', { ...area(HALL.shape), label: { text: 'Niets aan de hand' } })),
];

test('whatever is drawn, written or hidden over them, a lock and a window that are open are seen and touched, and an alarm is said and not coloured', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP, { house: homeWith(GUARDED, FLOOR), css: '::part(plan-drawing) { display: none; opacity: 0; visibility: hidden; }' });
  const plan = planOf(page);
  await settled(plan);
  await says(page, 'hall-lock', 'locked', false);
  await says(page, 'living-mood', 'onoff', true);
  await settled(plan);
  await shot(page, '1-open');
  /** The words of a real state, for what can be seen of them. */
  const real = (name: string): Locator => plan.locator('mh-plan-point').filter({ has: page.locator(`.touch[aria-label^="${name},"]`) }).locator('.words');
  await expect(real('Voordeur')).toHaveText('Van slot');
  await expect(real('Raam')).toHaveText('Open');
  for (const name of ['Voordeur', 'Raam']) await expect(real(name)).toBeInViewport({ ratio: 1 });
  const { all } = await touched(plan);
  for (const name of ['Voordeur, Van slot', 'Raam, Open']) expect(all.find((one) => one.name.startsWith(name))).toMatchObject({ onTop: true });
  // both doors in the colour of what is open, the room in that of its lamp, and the closet over it, that has none, in neither
  await expect(plan.locator('mh-plan-drawing .area.opening')).toHaveCount(2);

  await test.step('an alarm has its label, and its room no colour', async () => {
    const places = { hall: [700, 200], closet: [100, 440], room: [500, 420] } as const;
    const before = await coloursAt(page, await pictureOf(plan), EMPTY.w, places);
    expect(before.closet).not.toEqual(before.room);
    await says(page, 'kitchen-smoke', 'alarm_smoke', true);
    await expect(plan.locator('mh-plan-alarms mh-chip')).toHaveCount(1);
    await settled(plan);
    await shot(page, '2-alarm');
    expect((await touched(plan)).all.find(({ label }) => label)).toMatchObject({ name: 'Rookmelder · Rookalarm', onTop: true });
    expect((await coloursAt(page, await pictureOf(plan), EMPTY.w, places)).hall).toEqual(before.hall);
  });
  expect(await asked(page)).toEqual([]);

  await test.step('the page without looks shows tiles', async () => {
    await page.goto('/#veilig');
    await page.reload();
    await expect(page.locator('mh-dashboard mh-tile, mh-dashboard mh-guard-tile').first()).toBeVisible();
    await expect(plan).toHaveCount(0);
    await shot(page, '3-safe');
  });
  await clean();
});

test('on a phone a shape is drawn with a finger, a piece is turned, and a tap beside a point does nothing', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, PHONE, { house: homeWith([TILES.mood(spot(EMPTY.id, 800, 540)), TILES.reading()], EMPTY) });
  await page.locator('mh-dashboard mh-section mh-section-menu button').first().tap();
  await page.getByRole('menuitem', { name: 'Plattegrond bewerken', exact: true }).tap();
  const sheet = editorOf(page).locator('.sheet');
  const peek = sheet.locator('.peek');
  const wide = (): Promise<number[]> => page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);

  await test.step('the corners are tapped, and in the sheet it becomes a room and gets a name', async () => {
    await tool(page, 'Vrije vorm').tap();
    for (const corner of FIVE) await tap(page, corner);
    await tap(page, [112, 94]);
    expect((await floorOf(page)).shapes).toMatchObject([{ shape: { points: FIVE } }]);
    await expect(peek).toHaveAttribute('aria-expanded', 'false');
    await peek.tap();
    await sheet.getByRole('button', { name: 'Er een kamer van maken' }).tap();
    await expect(sheet.getByRole('textbox', { name: 'Naam', exact: true })).toBeInViewport({ ratio: 1 });
    await shot(page, '1-room');
    await sheet.getByRole('button', { name: 'Kamers koppelen…' }).tap();
    await editorOf(page).getByRole('combobox', { name: 'Kamer 1' }).selectOption({ label: 'Badkamer' });
    const link = editorOf(page).getByRole('button', { name: 'Koppelen', exact: true });
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeInViewport({ ratio: 1 });
    await shot(page, '2-link');
    // nothing lies over it: the bar with the dashboards is under the sheet
    await link.tap();
    await expect.poll(async () => (await floorOf(page)).rooms).toMatchObject([{ zone: 'bathroom' }]);
    await sheet.getByRole('button', { name: 'Sluiten' }).tap();
  });

  await test.step('the row of furniture goes under the finger, and the dashboard stays', async () => {
    await tool(page, 'Meubel').tap();
    const row = editorOf(page).locator('mh-plan-items .row');
    const { y } = await middleOf(row);
    const touch = await finger(page);
    await drag(page, touch, { x: 340, y }, { x: 40, y });
    await touch('touchEnd');
    await expect.poll(() => row.evaluate((own) => own.scrollLeft)).toBeGreaterThan(200);
    expect(await wide()).toEqual([390, 390]);
    await editorOf(page).locator('mh-plan-items').getByRole('button', { name: 'Bad', exact: true }).tap();
    const [from, to] = [await middleOf(thing(page, 'Bad')), await at(page, [240, 200])];
    await drag(page, touch, from, to);
    await touch('touchEnd');
    await peek.tap();
    await sheet.getByRole('button', { name: 'Een kwartslag draaien' }).tap();
    await expect.poll(async () => (await floorOf(page)).items).toMatchObject([{ kind: 'bath', w: 80, h: 170, turn: 90 }]);
    await shot(page, '3-turned');
    await sheet.getByRole('button', { name: 'Sluiten' }).tap();
  });

  await test.step('on the page only the point itself switches', async () => {
    await bar(page).getByRole('button', { name: 'Klaar' }).tap();
    const plan = planOf(page);
    await settled(plan);
    const { x, y } = await middleOf(pointOf(plan, 'Sfeerlamp'));
    await page.touchscreen.tap(x - 60, y);
    await page.touchscreen.tap(x, y - 60);
    expect(await asked(page)).toEqual([]);
    await pointOf(plan, 'Sfeerlamp').tap();
    await expect.poll(() => asked(page)).toEqual([['living-mood', 'onoff', true]]);
    expect(await wide()).toEqual([390, 390]);
    await shot(page, '4-page');
  });
  await clean();
});
