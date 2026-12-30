import { expect, test, type Locator, type Page } from '@playwright/test';
import { en } from '../src/i18n/en';
import { nl } from '../src/i18n/nl';
import type { HubLayout, SectionLayout } from '../src/layout/types';
import type { PlanFloor, PlanRoom } from '../src/plan/types';
import { LAPTOP, PHONE, openPlan, settled } from './plan-tools';

// Making a floor plan in the whole app, as a browser does it: from the menu to a drawing that is there after loading again, with a
// mouse, with the keys and on a phone, and what becomes of a drawing when something goes wrong.

interface App extends HTMLElement { controller: { getState(): { layout: HubLayout } } }
type Spot = readonly [x: number, y: number];

/** A picture for whoever wants to look too. */
const shot = (page: Page, name: string): Promise<Buffer> => page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: 'disabled' });
const editorOf = (page: Page): Locator => page.locator('mh-plan-editor');
const stageOf = (page: Page): Locator => editorOf(page).locator('.stage');
const pointOf = (page: Page, name: string): Locator => editorOf(page).locator('.thing.point').and(page.getByRole('button', { name: new RegExp(`^${name}(,|$)`) }));
const roomOf = (page: Page, name: string): Locator => editorOf(page).locator('.thing.room').and(page.getByRole('button', { name: new RegExp(`^${name}(,|$)`) }));
const tool = (page: Page, name: string): Locator => editorOf(page).getByRole('toolbar', { name: 'Gereedschap' }).getByRole('button', { name, exact: true });
const bar = (page: Page): Locator => editorOf(page).locator('mh-edit-bar');
const snackbar = (page: Page): Locator => page.locator('mh-snackbar');
const question = (page: Page): Locator => page.locator('mh-dialog.confirm[open]');
const sectionOf = (page: Page, id: string): Locator => page.locator(`mh-dashboard mh-section[data-section-id="${id}"]`);

/** A section as the app has it now. */
const kept = (page: Page, id: string): Promise<SectionLayout> => page.evaluate((id) => {
  const { dashboards } = document.querySelector<App>('mh-app')!.controller.getState().layout;
  return dashboards.flatMap(({ sections }) => sections ?? []).find((section) => section.id === id)!;
}, id);
const floorsOf = async (page: Page, id: string): Promise<PlanFloor[]> => (await kept(page, id)).plan!.floors as PlanFloor[];
const roomIn = async (page: Page, id: string, name: string, floor = 0): Promise<PlanRoom> => (await floorsOf(page, id))[floor]!.rooms.find((room) => room.name === name)!;
/** Where a device stands on the plan of a section. */
const spotOf = async (page: Page, id: string, deviceId: string): Promise<Spot | null> => {
  const at = (await kept(page, id)).tiles.find(({ spec }) => 'deviceId' in spec && spec.deviceId === deviceId)?.at?.[0];
  return at ? [at.x, at.y] : null;
};

/** What the keys go to, by the name that is heard. */
const focused = (page: Page): Promise<string> => page.evaluate(() => {
  let own: Element | null = document.activeElement;
  while (own?.shadowRoot?.activeElement) own = own.shadowRoot.activeElement;
  return own === null || own === document.body ? '' : (own.getAttribute('aria-label') ?? own.textContent ?? '').replace(/\s+/g, ' ').trim();
});

/** Where units of the floor are on the screen, while all of it is seen. */
async function onScreen(page: Page, floor: { w: number }, [x, y]: Spot): Promise<{ x: number; y: number }> {
  const box = (await stageOf(page).boundingBox())!;
  const unit = box.width / floor.w;
  return { x: box.x + x * unit, y: box.y + y * unit };
}
const middleOf = async (target: Locator): Promise<{ x: number; y: number }> => { const { x, y, width, height } = (await target.boundingBox())!; return { x: x + width / 2, y: y + height / 2 }; };
/** The mouse goes down there and comes along, and is not let go. */
async function pull(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
}

const arrange = (page: Page): Promise<void> => page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
/** What the menu of a section has to choose. */
async function choose(page: Page, id: string, what: string): Promise<void> {
  await sectionOf(page, id).locator('mh-section-menu button').first().click();
  await page.getByRole('menuitem', { name: what, exact: true }).click();
}
const card = (page: Page, name: string): Locator => editorOf(page).locator('mh-plan-starters').getByRole('button', { name, exact: true });

const LAMPS = 'own:lamps';
const VAN = { w: 1000 };
const STARTERS = ['Bus', 'Caravan', 'Appartement', 'Huis met 2 lagen', 'Foto of tekening uit Bestanden'];
const DRAWING = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 400"><rect x="20" y="20" width="960" height="270" fill="#fff" stroke="#000" stroke-width="8"/></svg>');

test('a floor plan is made from the menu of a section, with a mouse and the keys, and is there after loading again', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP);
  await arrange(page);

  await test.step('what it can begin with is in view, and a van is drawn at once', async () => {
    await choose(page, LAMPS, 'Plattegrond maken');
    for (const name of STARTERS) await expect(card(page, name)).toBeInViewport({ ratio: 1 });
    await shot(page, '1-new');
    await card(page, 'Bus').click();
    await expect(editorOf(page).locator('.thing.room')).toHaveCount(7);
    await expect(question(page)).toHaveCount(0);
    expect(await focused(page)).toBe('Bus');
  });

  await test.step('a lamp is dragged to its place: it jumps, and a line shows to what', async () => {
    const chips = editorOf(page).locator('.todo .chip');
    await expect(chips).toHaveCount(6);
    await pull(page, await middleOf(chips.filter({ hasText: 'Leeslamp' })), await onScreen(page, VAN, [472, 234]));
    await expect(editorOf(page).locator('.lines .guide')).not.toHaveCount(0);
    await expect(editorOf(page).locator('.bubble')).toBeVisible();
    await shot(page, '2-dragged');
    await page.mouse.up();
    await expect(chips).toHaveCount(5);
    // in line with something else, not where the mouse was
    expect((await spotOf(page, LAMPS, 'living-reading'))![1]).toBe(236);
    await expect(pointOf(page, 'Leeslamp')).toBeFocused();
  });

  await test.step('a room is drawn right after its tool is chosen, is pulled larger by a corner, and is a room of the house', async () => {
    await tool(page, 'Kamer').click();
    await pull(page, await onScreen(page, VAN, [62, 312]), await onScreen(page, VAN, [243, 386]));
    await page.mouse.up();
    const room = roomOf(page, 'Kamer 8');
    await expect(room).toBeFocused();
    // on the grid, and as high as the awning beside it
    expect((await roomIn(page, LAMPS, 'Kamer 8')).shape).toEqual({ x: 70, y: 304, w: 170, h: 86 });
    await pull(page, await middleOf(editorOf(page).locator('.corner[data-corner="2"]')), await onScreen(page, VAN, [342, 386]));
    await page.mouse.up();
    await expect.poll(async () => (await roomIn(page, LAMPS, 'Kamer 8')).shape).toEqual({ x: 70, y: 304, w: 268, h: 86 });
    await shot(page, '3-room');
    const props = editorOf(page).locator('mh-plan-props');
    await props.getByRole('button', { name: /^Ruimte in Homey/ }).click();
    await props.getByRole('button', { name: 'Garage', exact: true }).click();
    await expect(props.getByRole('button', { name: /^Ruimte in Homey/ })).toBeFocused();
    expect((await roomIn(page, LAMPS, 'Kamer 8')).zone).toBe('garage');
    await editorOf(page).getByRole('button', { name: 'Sluiten' }).click();
    await expect(room).toBeFocused();
  });

  await test.step('the keys move a point past another one, and stay with it', async () => {
    await editorOf(page).locator('.todo .chip', { hasText: 'Hanglamp' }).click();
    const lamp = pointOf(page, 'Hanglamp');
    await expect(lamp).toBeFocused();
    const [x, y] = (await spotOf(page, LAMPS, 'hall-lamp'))!;
    // in the middle, but not over the lamp that is there already
    expect(x - (await spotOf(page, LAMPS, 'living-reading'))![0]).toBeGreaterThan(48);
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowDown');
    for (let i = 0; i < 12; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowDown');
    await expect.poll(() => spotOf(page, LAMPS, 'hall-lamp')).toEqual([x - 120, y + 34]);
    await expect(lamp).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(lamp).toBeFocused();
    // the other one is to its right now
    await page.keyboard.press('ArrowRight');
    await expect(pointOf(page, 'Leeslamp')).toBeFocused();
  });

  await test.step('a drawing becomes a photo under the rooms, and is turned over for the dark', async () => {
    await tool(page, 'Ondergrond').click();
    const ground = editorOf(page).locator('mh-plan-ground');
    await ground.getByRole('button', { name: 'Tekening (SVG) kiezen' }).click();
    const files = page.locator('mh-files-panel');
    await files.getByRole('button', { name: 'Toevoegen' }).click();
    await files.locator('input[type="file"]').first().setInputFiles({ name: 'omtrek.svg', mimeType: 'image/svg+xml', buffer: DRAWING });
    await expect(ground).toContainText('Bewaard in Bestanden als omtrek-ondergrond.');
    await shot(page, '4-ground');
    await ground.getByRole('radio', { name: 'Omkeren' }).click();
    await expect.poll(async () => (await floorsOf(page, LAMPS))[0]!.ground).toEqual({ file: 'asset:omtrek-ondergrond', fit: 'contain', opacity: 1, dark: 'invert', darkFile: 'asset:omtrek-ondergrond-donker' });
  });

  const floors = editorOf(page).locator('mh-plan-floors');
  const floorMenu = async (what: string): Promise<void> => {
    await floors.locator('mh-section-menu button').first().click();
    await page.getByRole('menuitem', { name: what }).click();
  };
  await test.step('a floor gets a name, and the click that leaves the field is not lost', async () => {
    await floors.getByRole('button', { name: 'Verdieping toevoegen' }).click();
    await expect(floors.getByRole('tab')).toHaveText(['Binnen', 'Verdieping 2']);
    await floorMenu('Naam…');
    await expect(floors.getByRole('textbox', { name: 'Naam' })).toBeFocused();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Dak');
    const { x, y } = await middleOf(card(page, 'Appartement'));
    await page.mouse.click(x, y);
    await expect.poll(async () => (await floorsOf(page, LAMPS)).map(({ name, rooms }) => [name, rooms.length])).toEqual([['Binnen', 8], ['Dak', 6]]);
    await expect(floors.getByRole('tab')).toHaveText(['Binnen', 'Dak']);
    await shot(page, '5-floor');
  });

  await test.step('a floor that is thrown away is asked first, and comes back', async () => {
    const before = await floorsOf(page, LAMPS);
    await floorMenu('Weggooien');
    await expect(question(page)).toContainText('Verdieping Dak weggooien?');
    await question(page).getByRole('button', { name: 'Weggooien' }).click();
    await expect(floors.getByRole('tab')).toHaveText(['Binnen']);
    await expect.poll(() => focused(page)).toBe('Menu van Binnen');
    await snackbar(page).getByRole('button', { name: 'Ongedaan maken' }).focus();
    await page.keyboard.press('Enter');
    await expect(floors.getByRole('tab')).toHaveText(['Binnen', 'Dak']);
    await expect.poll(() => focused(page)).toMatch(/^Menu van /);
    expect(await floorsOf(page, LAMPS)).toEqual(before);
  });

  await test.step('it is all there on the dashboard, and after loading again', async () => {
    const made = await kept(page, LAMPS);
    await bar(page).getByRole('button', { name: 'Klaar' }).click();
    await expect(editorOf(page)).toHaveCount(0);
    await expect.poll(() => focused(page)).toBe('Menu van Verlichting');
    const drawn = async (): Promise<void> => {
      const plan = sectionOf(page, LAMPS).locator('mh-plan-section');
      await settled(plan);
      await expect.poll(() => plan.locator('mh-plan-drawing img').first().evaluate((own) => (own as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await expect(plan).toContainText('Kamer 8');
    };
    await drawn();
    await page.reload();
    await drawn();
    expect(await kept(page, LAMPS)).toEqual(made);
    await shot(page, '6-again');
  });
  await clean();
});

test('a floor plan is made from the window to add something, taken away and put back, and is what stays of a panel', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP);
  await arrange(page);
  const plans = page.locator('mh-dashboard mh-plan-section');
  const undone = page.locator('mh-dashboard mh-edit-bar').getByRole('button', { name: 'Ongedaan maken' });

  await test.step('from the window it is a section of its own, that says how devices get there', async () => {
    await sectionOf(page, LAMPS).getByRole('button', { name: 'Tegel toevoegen' }).click();
    const add = page.locator('mh-add-panel');
    await expect(add.locator('[data-plan]')).toContainText('Een tekening van je huis');
    await shot(page, '1-add');
    await add.locator('[data-plan] mh-button').click();
    for (const name of STARTERS) await expect(card(page, name)).toBeInViewport({ ratio: 1 });
    await card(page, 'Huis met 2 lagen').click();
    await expect(editorOf(page).getByRole('tab')).toHaveText(['Beneden', 'Boven']);
    await expect(editorOf(page).locator('.todo')).toContainText('Deze sectie heeft nog geen apparaten.');
    await shot(page, '2-house');
    await bar(page).getByRole('button', { name: 'Klaar' }).click();
    await expect.poll(() => focused(page)).toBe('Menu van Plattegrond');
    await expect(plans).toHaveCount(2);
  });

  await test.step('taken away it leaves its tiles, and comes back as it was', async () => {
    const was = await kept(page, 'own:plan');
    await choose(page, 'own:plan', 'Plattegrond weghalen');
    await expect(question(page)).toContainText('De sectie en haar tegels blijven.');
    await question(page).getByRole('button', { name: 'Weghalen' }).click();
    await expect(plans).toHaveCount(1);
    await expect.poll(() => focused(page)).toBe('Menu van Huis');
    expect((await kept(page, 'own:plan')).tiles).toHaveLength(was.tiles.length);
    await shot(page, '3-taken-away');
    await snackbar(page).getByRole('button', { name: 'Ongedaan maken' }).click();
    await expect(plans).toHaveCount(2);
    expect(await kept(page, 'own:plan')).toEqual(was);
  });

  await test.step('of more than one plan it is asked which stays, and that can be undone', async () => {
    await page.locator('mh-dashboard mh-edit-bar mh-section-menu button').first().click();
    await page.getByRole('menuitem', { name: 'Indeling…' }).click();
    await page.locator('mh-board-layout-panel').getByRole('radio', { name: 'Paneel' }).click();
    const keep = page.locator('mh-dialog.panel-confirm-dialog[open]').getByRole('radiogroup', { name: 'Wat blijft er in beeld?' });
    await expect(keep.getByRole('radio').first()).toHaveAccessibleName('Plattegrond Huis');
    await expect(keep.getByRole('radio').first()).toBeChecked();
    await shot(page, '4-which');
    await keep.getByRole('radio', { name: 'Plattegrond', exact: true }).click();
    await page.getByRole('button', { name: 'Paneel maken' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-sheet[open]')).toHaveCount(0);
    await expect(plans).toHaveCount(1);
    await expect(plans).toContainText('Woonkamer');
    await expect(page.locator('mh-dashboard mh-section')).toHaveCount(1);
    await shot(page, '5-panel');
    await undone.click();
    await expect(plans).toHaveCount(2);
    await expect(page.locator('mh-dashboard mh-section')).toHaveCount(3);
  });

  await test.step('who takes back all that was made is on the dashboard again', async () => {
    await choose(page, LAMPS, 'Plattegrond maken');
    await bar(page).getByRole('button', { name: 'Ongedaan maken' }).click();
    await expect(editorOf(page)).toHaveCount(0);
    expect((await kept(page, LAMPS)).plan).toBeUndefined();
    await expect.poll(() => focused(page)).toBe('Menu van Verlichting');
  });
  await clean();
});

test('on a phone the sheet stands over the bar, what is chosen stays above it, and the end of the page can be reached', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, PHONE);
  await choose(page, 'own:plan', 'Plattegrond bewerken');
  await expect(stageOf(page)).toBeVisible();
  const sheet = editorOf(page).locator('.sheet');
  /** How much room is left, in pixels, above and below the middle of what is chosen: between the bar at the top and the sheet. */
  const room = async (name: string): Promise<number> => {
    const [top, bottom, { y }] = [(await bar(page).locator('.bar').boundingBox())!, (await sheet.boundingBox())!, await middleOf(pointOf(page, name))];
    return Math.min(y - top.y - top.height, bottom.y - y);
  };
  const endOfPage = (): Promise<void> => page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); });

  await test.step('nothing makes the page wider than the screen', async () => {
    await expect(pointOf(page, 'Koelkast')).toBeVisible();
    expect(await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])).toEqual([390, 390]);
    await shot(page, '1-edit');
  });
  await test.step('what is chosen is seen above the sheet, closed and open', async () => {
    for (const name of ['Leeslamp', 'Voordeur', 'Keukenlamp']) {
      await pointOf(page, name).tap();
      await expect(sheet.locator('.peek')).toHaveAttribute('aria-expanded', 'false');
      await expect.poll(() => room(name)).toBeGreaterThan(24);
      await sheet.locator('.peek').tap();
      await expect(sheet.locator('mh-plan-props')).toBeVisible();
      await expect.poll(() => room(name)).toBeGreaterThan(24);
      await shot(page, `2-${name}`);
      await sheet.locator('.peek').tap();
      await expect(sheet.locator('mh-plan-props')).toHaveCount(0);
    }
  });
  await test.step('the bar with the dashboards is under it', async () => {
    const { x, y } = await middleOf(page.locator('mh-nav-bar').getByRole('button', { name: 'Camper' }));
    expect(await page.evaluate(([x, y]) => {
      let top = document.elementFromPoint(x, y);
      while (top?.shadowRoot?.elementFromPoint(x, y) && top.shadowRoot.elementFromPoint(x, y) !== top) top = top.shadowRoot.elementFromPoint(x, y);
      return top?.closest('.sheet') !== null;
    }, [x, y] as const)).toBe(true);
  });
  await test.step('the end of the page is seen above it, and without it above the bar', async () => {
    const end = editorOf(page).locator('.todo p');
    /** How far the end is above something; a sheet that just opened first brings what is chosen into sight, and after that somebody scrolls on. */
    const above = async (what: Locator): Promise<number> => {
      await endOfPage();
      const [{ y, height }, under] = [(await end.boundingBox())!, (await what.boundingBox())!];
      return under.y - y - height;
    };
    await sheet.locator('.peek').tap();
    await expect(sheet.locator('mh-plan-props')).toBeVisible();
    await expect.poll(() => above(sheet)).toBeGreaterThan(0);
    await shot(page, '3-end-open');
    await sheet.getByRole('button', { name: 'Sluiten' }).tap();
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => above(page.locator('mh-nav-bar').getByRole('button', { name: 'Camper' }))).toBeGreaterThan(0);
    await shot(page, '4-end');
  });
  await clean();
});

test('the editor that comes late, or not at all, takes nothing away and says so', async ({ browser }) => {
  let come = (): void => {};
  const held = new Promise<void>((done) => { come = done; });
  let there = false;
  const { page, clean } = await openPlan(browser, LAPTOP, {
    mayTell: 'Failed to load resource',
    before: (page) => page.route(/\/assets\/plan-editor-/, async (route) => {
      if (!there) { await route.abort(); return; }
      await held;
      await route.continue();
    }),
  });
  await arrange(page);
  await choose(page, LAMPS, 'Plattegrond maken');
  await expect(snackbar(page)).toContainText('Dit venster kon niet worden geladen.');
  await expect(sectionOf(page, LAMPS).locator('mh-plan-section')).toHaveCount(1);
  await expect.poll(() => focused(page)).toBe('Menu van Verlichting');
  await shot(page, '1-failed');
  there = true;
  await choose(page, LAMPS, 'Plattegrond bewerken');
  await expect(snackbar(page)).toContainText('Het venster wordt geladen…');
  await expect(sectionOf(page, LAMPS).locator('mh-plan-section')).toHaveCount(1);
  await shot(page, '2-waits');
  come();
  await expect(card(page, 'Bus')).toBeVisible();
  await expect(page.locator('mh-snackbar[open]')).toHaveCount(0);
  await shot(page, '3-there');
  await clean();
});

/** Every text and every name that is heard in the editor. */
const wordsIn = (page: Page): Promise<string[]> => editorOf(page).evaluate((own) => {
  const found = new Set<string>();
  const read = (root: Node): void => {
    for (const node of root.childNodes) {
      if (node instanceof Text && !['STYLE', 'SCRIPT'].includes(node.parentElement?.tagName ?? '')) found.add(node.data.replace(/\s+/g, ' ').trim());
      if (node instanceof Element) {
        for (const name of ['aria-label', 'label', 'title', 'placeholder']) found.add(node.getAttribute(name) ?? '');
        if (node.shadowRoot) read(node.shadowRoot);
      }
      read(node);
    }
  };
  read(own.shadowRoot!);
  return [...found];
});

test('in English there is no Dutch in it', async ({ browser }) => {
  const { page, clean } = await openPlan(browser, LAPTOP, {
    before: (page) => page.addInitScript(() => {
      if (location.protocol === 'about:') return;
      const config = JSON.parse(localStorage.getItem('dashboard.config')!) as object;
      localStorage.setItem('dashboard.config', JSON.stringify({ ...config, language: 'en' }));
    }),
  });
  // what these tests called their own things
  const names = ['Verlichting', 'Leeslamp', 'Keuken'];
  const english = new Set<string>(Object.values(en));
  const dutch = new Set<string>(Object.values(nl).filter((text) => !english.has(text) && !names.includes(text)));
  const wrong = async (): Promise<string[]> => (await wordsIn(page)).filter((text) => dutch.has(text));
  await page.locator('mh-rail').getByRole('button', { name: en['nav.edit'] }).click();
  await choose(page, LAMPS, en['plan.make']);
  await card(page, en['plan.starter.van']).click();
  await expect(roomOf(page, en['plan.name.living'])).toHaveCount(1);
  await shot(page, '1-van');
  expect(await wrong()).toEqual([]);
  // in the middle of it there is a table
  await roomOf(page, en['plan.name.living']).focus();
  await page.keyboard.press('Enter');
  await expect(editorOf(page).locator('mh-plan-props')).toContainText(en['plan.room.zone']);
  expect(await wrong()).toEqual([]);
  await editorOf(page).locator('.todo .chip', { hasText: 'Leeslamp' }).click();
  await expect(editorOf(page).locator('mh-plan-props')).toContainText(en['plan.look']);
  await shot(page, '2-lamp');
  expect(await wrong()).toEqual([]);
  for (const name of ['shape', 'door', 'item', 'text', 'ground'] as const) {
    await editorOf(page).getByRole('toolbar', { name: en['plan.tools'] }).getByRole('button', { name: en[`plan.tool.${name}`], exact: true }).click();
    expect(await wrong()).toEqual([]);
  }
  await shot(page, '3-ground');
  await clean();
});
