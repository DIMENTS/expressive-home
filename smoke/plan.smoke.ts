import { expect, test, type Locator, type Page } from '@playwright/test';
import { checkControls } from '../src/ui/model/inside-check';
import { addFiles } from './box-tools';
import { CLOSETS, LAPTOP, PHONE, WALL, asked, changedIn, openPlan, pagesSite, planOf, pointOf, says, settled, touched, type Touched } from './plan-tools';
import { drag, finger, pinch } from './touch';

// Looking at a floor plan in the whole app, as a browser draws it: light that stays in its room, everything that can be touched and
// what it does, alarms wherever they are, and what is left of it with own CSS, without movement and in the safe look.

const TARGET = 48;

interface App extends HTMLElement { controller: { getState(): { boardId: string } } }
const boardId = (page: Page): Promise<string> => page.evaluate(() => document.querySelector<App>('mh-app')!.controller.getState().boardId);
/** A picture for whoever wants to look too. */
const shot = (page: Page, name: string): Promise<Buffer> => page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: 'disabled' });
const floorTab = (page: Page, name: string): Locator => page.getByRole('tab', { name: new RegExp(`^${name}`) });
const question = (page: Page): Locator => page.locator('mh-dialog.confirm[open]');
const deviceWindow = (page: Page): Locator => page.locator('mh-device-panel mh-sheet[open]');
const stageOf = (plan: Locator): Locator => plan.locator('.stage');
const labelsOn = (plan: Locator): Locator => plan.locator('mh-plan-alarms mh-chip[data-mark]');
const edgesOf = (plan: Locator): Locator => plan.locator('mh-plan-alarms mh-chip[data-edge]');
const middleOf = async (target: Locator): Promise<{ x: number; y: number }> => { const { x, y, width, height } = (await target.boundingBox())!; return { x: x + width / 2, y: y + height / 2 }; };
/** Two alarms in the hall, and the front door that stands open. */
const alarmInHall = async (page: Page): Promise<void> => {
  await says(page, 'hall-lock', 'alarm_contact', true);
  await says(page, 'hall-lock', 'alarm_tamper', true);
  await says(page, 'hall-alarm', 'alarm_burglar', true);
};

/** That each thing on the plan is on top in its middle, is as large as a finger, and lies over nothing else. Gives what there is. */
async function allTouched(plan: Locator): Promise<Touched[]> {
  await settled(plan);
  await plan.evaluate((own) => { own.shadowRoot!.querySelector('.stage')!.scrollIntoView({ block: 'center' }); });
  const { stage, all: everything } = await touched(plan);
  // of a plan that is zoomed in only what is seen
  const all = everything.filter(({ label, box }) => label || (Math.abs(box.left + box.width / 2 - stage.left - stage.width / 2) < stage.width / 2 + 1 && Math.abs(box.top + box.height / 2 - stage.top - stage.height / 2) < stage.height / 2 + 1));
  expect(all.filter(({ onTop }) => !onTop).map(({ name }) => name)).toEqual([]);
  // the labels can stand below the drawing, and what is on the edge of a plan sticks out by half
  const around = { left: stage.left - TARGET / 2, top: stage.top - TARGET / 2, width: stage.width + TARGET, height: stage.height + 3 * TARGET };
  // the point of an alarm is under its own red mark, which is what its label keeps clear of
  expect(checkControls(around, all.filter(({ alarm }) => !alarm).map(({ box }) => box), null, TARGET), JSON.stringify(all)).toBe('ok');
  expect(all.filter(({ alarm, box }) => alarm && Math.min(box.width, box.height) < TARGET - 0.5)).toEqual([]);
  return all;
}

/** What moves without end on a plan. */
const beating = (plan: Locator): Promise<number> => plan.evaluate((own) => {
  const all = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((element) => [element, ...(element.shadowRoot ? all(element.shadowRoot) : [])]);
  return all(own.shadowRoot!).flatMap((element) => element.getAnimations()).filter((one) => one.playState === 'running' && one.effect?.getTiming().iterations === Infinity).length;
});

/** Whether the light of two lamps is in the living room, and nowhere else: not beyond its walls, and not in what stands over a corner of it. */
async function lightStays(page: Page, plan: Locator): Promise<void> {
  const lamps = ['living-ceiling', 'living-reading'];
  for (const id of [...lamps, 'living-mood', 'kitchen-ceiling', 'hall-lamp']) await says(page, id, 'onoff', false);
  for (const id of lamps) await says(page, id, 'dim', 1);
  await expect(plan.locator('mh-plan-drawing .glow')).toHaveCount(0);
  await settled(plan);
  const before = await stageOf(plan).screenshot({ animations: 'disabled' });
  for (const id of lamps) await says(page, id, 'onoff', true);
  await expect(plan.locator('mh-plan-drawing .glow')).toHaveCount(2);
  await settled(plan);
  const after = await stageOf(plan).screenshot({ animations: 'disabled' });
  const lit = await changedIn(page, before, after, 1000, { table: [170, 550, 35, 70], closet: [300, 640, 36, 12], corner: [36, 160, 30, 60] });
  expect(Object.entries(lit).filter(([, much]) => much < 0.9)).toEqual([]);
  // within reach of a lamp, were it not for a wall
  const dark = await changedIn(page, before, after, 1000, {
    closet: [344, 640, 80, 76], niche: [436, 566, 60, 70], left: [0, 0, 16, 760], above: [0, 0, 1000, 16],
    hall: [564, 394, 212, 332], kitchen: [564, 34, 402, 342], stairs: [794, 394, 172, 332],
  });
  // a line can come out a little otherwise when it is drawn again
  expect(Object.entries(dark).filter(([, much]) => much > 0.002)).toEqual([]);
}

test('on a laptop light stays in its room, everything can be touched, and a point does what its tile does', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP, { rooms: CLOSETS });
  const plan = planOf(page);
  await settled(plan);
  await shot(page, 'light');
  await test.step('every point is on top, large enough and free', async () => {
    expect(await allTouched(plan)).toHaveLength(17);
    await floorTab(page, 'Boven').click();
    await expect(plan.locator('mh-plan-point')).toHaveCount(6);
    expect(await allTouched(plan)).toHaveLength(6);
    await floorTab(page, 'Beneden').click();
    await expect(plan.locator('mh-plan-point')).toHaveCount(17);
    await settled(plan);
  });
  await test.step('a tap switches, holding opens the window', async () => {
    await pointOf(plan, 'Hanglamp').click();
    await expect(pointOf(plan, 'Hanglamp')).toHaveAccessibleName(/, aan, /);
    expect(await asked(page)).toEqual([['hall-lamp', 'onoff', true]]);
    const { x, y } = await middleOf(pointOf(plan, 'Eettafel'));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(deviceWindow(page)).toBeVisible();
    await page.mouse.up();
    expect(await asked(page)).toHaveLength(1);
    await page.keyboard.press('Escape');
    await expect(deviceWindow(page)).toHaveCount(0);
  });
  await test.step('a lock asks first', async () => {
    await pointOf(plan, 'Voordeur').click();
    await expect(deviceWindow(page)).toBeVisible();
    // it has to be held, and who only taps it is asked
    await page.locator('mh-device-panel').getByRole('button', { name: /ontgrendelen/ }).click();
    await expect(page.getByRole('heading', { name: 'Voordeur ontgrendelen?' })).toBeVisible();
    expect(await asked(page)).toHaveLength(1);
    await page.keyboard.press('Escape');
    await expect(question(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(deviceWindow(page)).toHaveCount(0);
    expect(await asked(page)).toHaveLength(1);
  });
  await test.step('light stays between its walls', () => lightStays(page, plan));
  await test.step('a door with a contact opens', async () => {
    const open = plan.locator('mh-plan-drawing .door.open');
    await expect(open).toHaveCount(0);
    await says(page, 'hall-lock', 'alarm_contact', true);
    await expect(open).toHaveCount(1);
  });
  await clean();
});

test('in the dark light stays in its room as well', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP, { mode: 'dark', rooms: CLOSETS });
  await settled(planOf(page));
  await shot(page, 'dark');
  await lightStays(page, planOf(page));
  await clean();
});

/** The letter of the house in it, and the one behind that. */
const LETTER = /shrikhand|cursive/;

test('own CSS that makes nothing of the drawing leaves the real state of what is guarded or watched, and an alarm, as they are', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP, {
    css: `::part(plan-drawing) { display: none; opacity: 0; visibility: hidden; background: transparent; }
      ::part(plan-room), ::part(plan-item), ::part(plan-name), ::part(plan-value) { color: transparent; background: transparent; }
      ::part(plan-name), ::part(plan-value), ::part(section), ::part(page) { font-family: "asset:shrikhand", cursive; }`,
  });
  const plan = planOf(page);
  await settled(plan);
  await addFiles(page, ['shrikhand']);
  await says(page, 'bedroom-window', 'alarm_contact', true);
  await settled(plan);
  // it is there still, as its layer cannot be taken away, and what was asked of its parts was done
  await expect(plan.locator('mh-plan-drawing .outer')).toHaveCSS('opacity', '1');
  const name = plan.locator('mh-plan-drawing .label:not(.unplaced) .plate').first();
  await expect(name).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  await expect(name).toHaveCSS('font-family', /own-shrikhand/);
  /** The words of a real state: what they say, whether they can be seen, and in which letter. */
  const real = (): Promise<{ text: string; seen: boolean; letter: string }[]> => plan.locator('mh-plan-point .words').evaluateAll((all) => all.map((words) => {
    const { visibility, opacity, fontFamily } = getComputedStyle(words);
    const { width, height } = words.getBoundingClientRect();
    return { text: words.textContent!.trim(), seen: visibility === 'visible' && opacity === '1' && width > 0 && height > 0, letter: fontFamily };
  }));
  const down = await real();
  expect(down.map(({ text }) => text)).toEqual(expect.arrayContaining(['Op slot', 'Geen rook', 'Uit', 'Beweging']));
  await alarmInHall(page);
  await expect(labelsOn(plan)).toHaveCount(2);
  await settled(plan);
  await shot(page, 'own css');
  for (const label of await labelsOn(plan).all()) {
    await expect(label).toBeVisible();
    expect(await label.evaluate((chip) => getComputedStyle(chip.querySelector('.text')!).fontFamily)).not.toMatch(LETTER);
  }
  await floorTab(page, 'Boven').click();
  await settled(plan);
  const up = await real();
  expect(up.map(({ text }) => text)).toEqual(expect.arrayContaining(['Geen rook', 'Open']));
  expect([...down, ...up].filter(({ seen, letter }) => !seen || LETTER.test(letter))).toEqual([]);
  await clean();
});

/** What the keyboard is at, by the name that is heard. */
const at = (page: Page): Promise<string> => page.evaluate(() => {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element?.getAttribute('aria-label') ?? element?.textContent?.trim() ?? '';
});

test('the keyboard goes over the plan with the arrows, and a screen reader hears what is there', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP);
  const plan = planOf(page);
  await settled(plan);
  await expect(plan.getByRole('group', { name: 'Huis, plattegrond, Beneden' })).toHaveAccessibleDescription('Ga met de pijltjes van punt naar punt.');
  for (const name of ['Eettafel, lamp, aan, 80 procent, Woonkamer', 'Voordeur, Op slot, Hal', 'Rookmelder, Geen rook, Keuken', 'Lekmelder, 13%, let op, Batterij bijna leeg, Keuken', 'Keuken, kamer, 1 lamp aan, openen', 'Naar Boven, verdieping']) {
    await expect(plan.getByRole('button', { name, exact: true })).toHaveCount(1);
  }
  // one place for the Tab key, and the button beside what the arrows came to
  await expect(plan.locator('mh-plan-point .touch:not([tabindex="-1"]), mh-plan-place .touch:not([tabindex="-1"])')).toHaveCount(1);
  await pointOf(plan, 'Leeslamp').focus();
  await page.keyboard.press('Home');
  const first = await at(page);
  await page.keyboard.press('ArrowRight');
  expect(await at(page)).not.toBe(first);
  await page.keyboard.press('ArrowLeft');
  expect(await at(page)).toBe(first);
  await page.keyboard.press('End');
  expect(await at(page)).toContain('Voordeur');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  expect(await at(page)).not.toContain('Voordeur');
  await pointOf(plan, 'Eettafel').focus();
  await page.keyboard.press('Tab');
  expect(await at(page)).toBe('Meer over Eettafel');
  await page.keyboard.press('Enter');
  await expect(deviceWindow(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(deviceWindow(page)).toHaveCount(0);
  await expect.poll(() => at(page)).toContain('Eettafel');
  await clean();
});

test('a plan that is shown as a list is still that after loading again', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP);
  const tiles = page.locator('mh-dashboard [data-tile-id^="h-"]');
  await settled(planOf(page));
  await page.getByRole('button', { name: 'Als lijst' }).click();
  for (const again of [false, true]) {
    if (again) await page.reload();
    await expect(page.getByRole('button', { name: 'Als plattegrond' })).toBeVisible();
    await expect(planOf(page)).toHaveCount(0);
    await expect(tiles).toHaveCount(23);
  }
  await page.getByRole('button', { name: 'Als plattegrond' }).click();
  await settled(planOf(page));
  await expect(tiles).toHaveCount(0);
  await clean();
});

test('on an upright phone what lies close is a bundle, the buttons zoom, and Escape makes it whole', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, PHONE);
  const plan = planOf(page);
  const bundles = plan.locator('.bundle');
  const button = (name: string): Locator => plan.getByRole('button', { name, exact: true });
  expect((await allTouched(plan)).filter(({ name }) => name.endsWith('; zoom in')).length).toBeGreaterThan(1);
  await shot(page, 'phone');
  const whole = (await plan.locator('.whole').boundingBox())!.width;
  const wide = async (): Promise<number> => (await plan.locator('.whole').boundingBox())!.width / whole;
  await expect(button('Uitzoomen')).toBeDisabled();
  await button('Inzoomen').click();
  await expect.poll(wide).toBeCloseTo(1.5, 1);
  await settled(plan);
  await button('Passend').click();
  await expect.poll(wide).toBeCloseTo(1, 1);
  await settled(plan);
  await bundles.first().click();
  await expect.poll(wide).toBeGreaterThan(1.2);
  await settled(plan);
  await expect(plan.locator('.hint')).toContainText('ingezoomd');
  await shot(page, 'phone zoomed');
  await button('Inzoomen').focus();
  await page.keyboard.press('Escape');
  await expect.poll(wide).toBeCloseTo(1, 1);
  await clean();
});

test('a van lies on its side on an upright phone, with its letters upright; a plan without devices says so', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, PHONE, { board: 'd-van' });
  const plan = planOf(page);
  await settled(plan);
  await expect(plan.locator('mh-plan-drawing .outer')).toHaveClass(/turned/);
  const stage = (await stageOf(plan).boundingBox())!;
  expect(stage.height).toBeGreaterThan(2 * stage.width);
  const names = await plan.locator('mh-plan-drawing .label:not(.unplaced)').evaluateAll((all) => all.map((label) => { const { width, height } = label.getBoundingClientRect(); return width > height; }));
  expect(names.length).toBeGreaterThan(3);
  expect(names).not.toContain(false);
  await allTouched(plan);
  await shot(page, 'van');
  await page.locator('mh-nav-bar').getByRole('button', { name: 'Leeg' }).click();
  await expect(planOf(page).getByText('Nog geen apparaten op de plattegrond')).toBeVisible();
  await clean();
});

test('a finger swipes to another dashboard from a whole plan, slides one that is zoomed in, and two fingers zoom', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can be given real fingers');
  const { page, clean } = await openPlan(browser, PHONE);
  const plan = planOf(page);
  await settled(plan);
  const touch = await finger(page);
  const drawing = plan.locator('.whole');
  await test.step('two fingers', async () => {
    const before = (await drawing.boundingBox())!.width;
    await pinch(page, await middleOf(stageOf(plan)), 60, 150);
    await settled(plan);
    expect((await drawing.boundingBox())!.width).toBeGreaterThan(1.8 * before);
  });
  await test.step('one finger, zoomed in', async () => {
    const [from, before] = [await middleOf(stageOf(plan)), (await drawing.boundingBox())!.x];
    await drag(page, touch, from, { x: from.x - 80, y: from.y }, { steps: 5 });
    await touch('touchEnd');
    await settled(plan);
    expect((await drawing.boundingBox())!.x).toBeLessThan(before - 50);
    expect(await boardId(page)).toBe('d-house');
    expect(await asked(page)).toEqual([]);
  });
  await test.step('one finger, whole', async () => {
    await plan.getByRole('button', { name: 'Passend' }).click();
    await settled(plan);
    const { x, y, width } = (await stageOf(plan).boundingBox())!;
    await drag(page, touch, { x: x + width * 0.8, y: y + 200 }, { x: x + width * 0.1, y: y + 200 }, { steps: 5 });
    await touch('touchEnd');
    await expect.poll(() => boardId(page)).toBe('d-van');
    expect(await asked(page)).toEqual([]);
  });
  await clean();
});

test('in a panel without its head two alarms stand above it and on the plan, over nothing else', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, WALL, { board: 'd-panel', mode: 'dark' });
  const plan = planOf(page);
  await settled(plan);
  await expect(page.locator('mh-dashboard .greeting')).toHaveCount(0);
  await alarmInHall(page);
  await expect(labelsOn(plan)).toHaveCount(2);
  expect((await allTouched(plan)).filter(({ label }) => label).map(({ name }) => name).sort()).toEqual(['Huisalarm · Inbraakalarm', 'Voordeur · Sabotage']);
  await expect(page.locator('mh-dashboard mh-chip[tone="alert"]').filter({ hasText: /Sabotage|Inbraak/ })).toHaveCount(4);
  await expect(floorTab(page, 'Beneden')).toHaveAccessibleName('Beneden, 2 alarmen');
  await shot(page, 'panel');
  await floorTab(page, 'Boven').click();
  await settled(plan);
  await expect(labelsOn(plan)).toHaveCount(0);
  await expect(floorTab(page, 'Beneden')).toHaveAccessibleName('Beneden, 2 alarmen');
  await shot(page, 'panel upstairs');
  await clean();
});

test('of alarms out of sight in a plan that is zoomed in there is a label at the edge, which leads there', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, PHONE, { board: 'd-panel', mode: 'dark' });
  const plan = planOf(page);
  await settled(plan);
  await alarmInHall(page);
  await expect(labelsOn(plan)).toHaveCount(2);
  await allTouched(plan);
  await shot(page, 'phone alarms');
  // twice as large the alarms are just out of sight, and there is a lamp by the edge that leads to them
  for (let i = 0; i < 2; i += 1) { await plan.getByRole('button', { name: 'Inzoomen' }).click(); await settled(plan); }
  await expect(plan.locator('.hint')).toContainText('2× ingezoomd');
  await expect(edgesOf(plan)).toHaveCount(1);
  await expect(edgesOf(plan)).toContainText('2 alarmen');
  await allTouched(plan);
  await shot(page, 'phone edge twice');
  // to the lamp in the corner, and from there as close as can be
  for (let i = 0; i < 2; i += 1) { await plan.getByRole('button', { name: 'Inzoomen' }).click(); await settled(plan); }
  await pointOf(plan, 'Leeslamp').focus();
  await settled(plan);
  await expect(labelsOn(plan)).toHaveCount(0);
  const said = (await edgesOf(plan).allTextContents()).join(' ');
  for (const alarm of ['Voordeur · Sabotage', 'Huisalarm · Inbraakalarm']) expect(said).toContain(alarm);
  expect(said).toContain('buiten beeld, ga ernaartoe');
  await allTouched(plan);
  await shot(page, 'phone edge');
  await edgesOf(plan).first().click();
  await expect(labelsOn(plan)).not.toHaveCount(0);
  await settled(plan);
  await shot(page, 'phone at the alarms');
  await clean();
});

test('in a pop-up an alarm on another floor stands in the head of the window, and on the plan once that floor is shown', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP, { board: 'overview' });
  await page.locator('mh-dashboard [data-tile-id="to-plan"] .name').first().click();
  const plan = planOf(page, 'mh-popup-screen');
  await settled(plan);
  const above = page.locator('mh-popup-screen .alarms mh-chip');
  await expect(above).toHaveCount(0);
  await says(page, 'landing-smoke', 'alarm_smoke', true);
  await expect(above).toHaveCount(1);
  await expect(above).toContainText('Rookmelder boven');
  await expect(labelsOn(plan)).toHaveCount(0);
  await settled(plan);
  await shot(page, 'pop-up');
  await floorTab(page, 'Boven').click();
  await expect(labelsOn(plan)).toHaveCount(1);
  await allTouched(plan);
  // one that came stays until its alarm is over, or everything would move under a finger
  await expect(above).toHaveCount(1);
  await shot(page, 'pop-up upstairs');
  await says(page, 'landing-smoke', 'alarm_smoke', false);
  await expect(above).toHaveCount(0);
  await expect(labelsOn(plan)).toHaveCount(0);
  await clean();
});

test('movement beats, but not with less movement or drawn sparingly', async ({ browser }) => {
  const calm = { 'dashboard.calm': { version: 1, hand: true, measured: {} } };
  for (const [reducedMotion, kept, beats] of [['no-preference', {}, true], ['reduce', {}, false], ['no-preference', calm, false]] as const) {
    const { page, clean } = await openPlan(browser, { ...LAPTOP, reducedMotion }, { kept });
    const plan = planOf(page);
    await expect(plan.locator('mh-plan-point .pulse')).toHaveCount(1);
    if (beats) await expect.poll(() => beating(plan)).toBe(1);
    else { await settled(plan); expect(await beating(plan)).toBe(0); }
    await clean();
  }
});

test('the safe look has usual tiles in the place of a plan', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP, { hash: '#veilig' });
  await expect(page.locator('mh-dashboard [data-tile-id^="h-"]')).toHaveCount(23);
  await expect(planOf(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Als plattegrond' })).toHaveCount(0);
  await clean();
});

test('the page as it is built for GitHub Pages shows a plan within its policy', async ({ browser, baseURL }) => {
  const site = await pagesSite(Number(new URL(baseURL!).port) + 100);
  try {
    const { page, clean } = await openPlan(browser, LAPTOP, { at: site.address });
    await settled(planOf(page));
    await expect(planOf(page).locator('mh-plan-drawing .glow')).not.toHaveCount(0);
    await clean();
  } finally {
    await site.close();
  }
});
