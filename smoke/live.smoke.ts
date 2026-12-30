import { expect, test, type Locator, type Page } from '@playwright/test';
import { keepThemes } from './box-tools';
import { prints } from './pictures';
import { watched } from './policy';
import { tipSeen } from './touch';

// Colours that follow the sky and a lamp, in the example house: there it gets light between six and seven in the morning and
// dark between six and seven in the evening, so each change goes on for three quarters of an hour before and after half past.
// The clock of the page stands still and is taken along by hand; the lamp is told of as the hub does.

const MINUTE = 60_000;
/** A change goes in eighteen steps. */
const STEPS = 18;

interface App extends HTMLElement {
  controller: { setDeviceLook(change: unknown): void };
  store: { apply(event: unknown): void };
}
type Colour = [number, number, number];
interface Seen { colour: string; sky: Colour }

/** The colours on the page now: the main one of the theme, and the top of the ground of the page. */
const seen = (page: Page): Promise<Seen> => page.evaluate(() => {
  // a ground of one colour goes over to another by itself
  for (const change of document.body.getAnimations()) change.finish();
  const { backgroundImage, backgroundColor } = getComputedStyle(document.body);
  // one that was mixed is written in shares
  const [, mixed, said] = /(rgba?|color)\((?:srgb )?([^)]*)\)/.exec(backgroundImage === 'none' ? backgroundColor : backgroundImage)!;
  const sky = said!.match(/[\d.]+/g)!.slice(0, 3).map((value) => Math.round(Number(value) * (mixed === 'color' ? 255 : 1)));
  return { colour: document.documentElement.style.getPropertyValue('--c-primary-container'), sky: sky as [number, number, number] };
});
const apart = (one: Colour, other: Colour): number => Math.max(...one.map((channel, at) => Math.abs(channel - other[at]!)));

const look = (page: Page, change: Record<string, unknown>) => page.evaluate((what) => document.querySelector<App>('mh-app')!.controller.setDeviceLook(what), change);
const says = (page: Page, deviceId: string, values: Record<string, unknown>) => page.evaluate(([id, all]) => {
  for (const [capabilityId, value] of Object.entries(all)) document.querySelector<App>('mh-app')!.store.apply({ type: 'capability', at: null, deviceId: id, capabilityId, value });
}, [deviceId, values] as const);
/** Everything the browser keeps, but whether it was dark when the weather was last read. */
const kept = (page: Page) => page.evaluate(() => Object.fromEntries(Object.entries({ ...localStorage }).filter(([key]) => key !== 'dashboard.sun')));

/** The layers that fade over the ground of the page now, and whether each lies under the dashboard. */
const layers = (page: Page): Promise<boolean[]> => page.evaluate(() => [...document.body.children].filter((element) => element.localName === 'div' && element.getAttribute('aria-hidden') === 'true').map((element) => Number(getComputedStyle(element).zIndex) < 0));

test('the sky from night to day and back, and a lamp: slowly, never under a finger, kept nowhere, and with the same red', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light', locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: baseURL! });
  await tipSeen(context);
  const clean = await watched(context);
  const page = await context.newPage();
  // every main colour that lay on the page, from its first moment on
  await page.addInitScript(() => {
    const own = window as unknown as { laid: string[] };
    own.laid = [];
    new MutationObserver(() => {
      const now = document.documentElement?.style.getPropertyValue('--c-primary-container') ?? '';
      if (now !== '' && now !== own.laid.at(-1)) own.laid.push(now);
    }).observe(document, { attributes: true, attributeFilter: ['style'], subtree: true });
  });
  const colours = () => page.evaluate(() => (window as unknown as { laid: string[] }).laid);
  const pass = (ms: number) => page.clock.runFor(ms);
  const at = async (time: string, day = 24): Promise<void> => {
    await page.clock.pauseAt(new Date(`2026-11-${day}T${time}:00+01:00`));
    await pass(3000);
  };
  const enter = async (): Promise<void> => {
    await page.getByRole('button', { name: /voorbeeldhuis/i }).first().click();
    await expect(page.locator('mh-dashboard mh-hero')).toHaveCount(1);
    await pass(3000);
  };
  const shot = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: 'disabled' });
  const theme = async (): Promise<Locator> => {
    await page.getByRole('button', { name: 'Thema', exact: true }).click();
    const panel = page.locator('mh-theme-panel');
    await expect(panel.locator('mh-sheet[open]')).toHaveCount(1);
    return panel;
  };
  const closed = async (panel: Locator): Promise<void> => {
    await page.keyboard.press('Escape');
    await pass(1000);
    await expect(panel.locator('mh-sheet[open]')).toHaveCount(0);
  };
  await page.clock.install({ time: new Date('2026-11-24T05:30:00+01:00') });
  await page.goto('/');
  await enter();
  await at('05:41');
  const looking = await prints(page);

  await test.step('one tap, and the page goes from night to morning to day in small steps that never go back', async () => {
    await look(page, { followMode: false, mode: 'light' });
    const panel = await theme();
    await panel.getByRole('radio', { name: /^Lucht/ }).click();
    await closed(panel);
    const before = await kept(page);
    const all = [await seen(page)];
    for (let step = 1; step <= STEPS + 3; step += 1) {
      const held = step === 5;
      if (held) { await page.mouse.move(700, 60); await page.mouse.down(); }
      await page.clock.fastForward(5 * MINUTE);
      if (held) {
        expect(await seen(page), 'under a finger').toEqual(all.at(-1));
        await page.mouse.up();
        await pass(20);
      }
      all.push(await seen(page));
      // it stands still before the change, and after it
      const moves = step > 1 && step <= STEPS + 1;
      expect((await layers(page)), `step ${step}`).toEqual(moves ? [true] : []);
      expect(all.at(-1)!.colour === all.at(-2)!.colour, `step ${step}`).toBe(!moves);
    }
    const skies = all.map(({ sky }) => sky);
    const morning = 1 + STEPS / 2;
    const red = skies.map(([r]) => r);
    for (let step = 1; step < red.length; step += 1) {
      const [from, to] = [red[step - 1]!, red[step]!];
      expect(step <= morning ? to >= from : to <= from, `step ${step}: from ${from} to ${to}`).toBe(true);
      expect(apart(skies[step - 1]!, skies[step]!), `step ${step}`).toBeLessThan(32);
    }
    expect(apart(skies[0]!, skies[morning]!)).toBeGreaterThan(50);
    expect(apart(skies.at(-1)!, skies[morning]!)).toBeGreaterThan(50);
    expect(await kept(page)).toEqual(before);
  });

  await test.step('it fades from what was there, halfway down the page too; with less movement it does not', async () => {
    await at('17:56');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
    // the ground alone
    const alone = (on: boolean) => page.evaluate((hidden) => { document.querySelector('mh-app')!.style.visibility = hidden ? 'hidden' : ''; }, on);
    await alone(true);
    const before = await page.screenshot();
    await page.clock.fastForward(5 * MINUTE);
    const fade = (how: 'start' | 'finish') => page.evaluate((what) => {
      const [own] = document.body.querySelector(':scope > div[aria-hidden]')!.getAnimations();
      if (what === 'start') { own!.pause(); own!.currentTime = 0; } else own!.finish();
    }, how);
    await fade('start');
    expect(await layers(page)).toEqual([true]);
    expect(await looking.unalike(before, await page.screenshot())).toBeLessThanOrEqual(2);
    await fade('finish');
    await expect.poll(() => layers(page)).toEqual([]);
    expect(await looking.unalike(before, await page.screenshot())).toBeGreaterThan(4);
    await alone(false);
    await page.evaluate(() => window.scrollTo(0, 0));

    await page.emulateMedia({ reducedMotion: 'reduce' });
    const [{ colour }] = [await seen(page)];
    await page.clock.fastForward(5 * MINUTE);
    expect([await layers(page), (await seen(page)).colour === colour]).toEqual([[], false]);
    await page.emulateMedia({ reducedMotion: null });
  });

  const live = async (on: boolean): Promise<void> => {
    await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
    const settings = page.locator('mh-settings-panel');
    await settings.getByRole('switch', { name: 'Levende kleuren op dit apparaat' }).click();
    await expect(settings.getByRole('switch', { name: 'Levende kleuren op dit apparaat' })).toBeChecked({ checked: on });
    await page.keyboard.press('Escape');
    await pass(1000);
    await expect(settings.locator('mh-sheet[open]')).toHaveCount(0);
  };

  await test.step('an alarm in the evening is as red as in the fixed colours, and everything reads', async () => {
    await at('18:31');
    await says(page, 'kitchen-smoke', { alarm_smoke: true });
    await pass(1000);
    const smoke = page.locator('[data-tile-id^="kitchen-smoke"]').first();
    await smoke.scrollIntoViewIfNeeded();
    const chip = page.locator('mh-header mh-chip').filter({ hasText: 'Rook' });
    const reads = async (what: string): Promise<{ tile: string; chip: string }> => {
      const texts = { name: smoke.locator('.name').first(), state: smoke.locator('.state').first(), chip: chip.locator('.label, span').first(), greeting: page.locator('mh-header h1'), lamp: page.locator('mh-light-tile[state="on"] .name').first(), off: page.locator('mh-light-tile[state="off"] .state').first() };
      const grounds: Record<string, string> = {};
      for (const [name, where] of Object.entries(texts)) {
        const { ground, ratio } = await looking.read(await where.screenshot({ animations: 'disabled' }));
        expect.soft(ratio, `${what}: ${name}`).toBeGreaterThanOrEqual(4.5);
        grounds[name] = ground;
      }
      return { tile: grounds['name']!, chip: grounds['chip']! };
    };
    for (const mode of ['dark', 'light'] as const) {
      await look(page, { mode });
      await pass(1000);
      const [moving, red] = [await seen(page), await reads(`${mode}, in the evening`)];
      await live(false);
      expect(moving.colour).not.toBe((await seen(page)).colour);
      expect(await reads(`${mode}, fixed`)).toEqual(red);
      await live(true);
      expect(await seen(page)).toEqual(moving);
    }
    await says(page, 'kitchen-smoke', { alarm_smoke: false });
  });

  await test.step('pictures of the four moments, with light and dark by the sun', async () => {
    await look(page, { mode: 'sun' });
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const [name, time, day] of [['evening', '18:32'], ['night', '22:15'], ['morning', '06:31', 25], ['day', '12:40', 25]] as const) {
      // here it is light by the sun from seven on, when the morning is over for the most part
      if (name === 'morning') await look(page, { mode: 'light' });
      await at(time, day);
      await shot(`sky-${name}`);
    }
  });

  await test.step('loaded again it begins with the fixed colours; high contrast and the safe page keep to them', async () => {
    await at('18:31', 25);
    // the example house keeps nothing of a look: what a browser keeps is put there
    await keepThemes(page, [], { mode: 'light' }, 'rustig');
    await page.addInitScript((follow) => localStorage.setItem('dashboard.looks.follow', JSON.stringify(follow)), { version: 1, seed: { source: 'sky', colours: { evening: '#cc66a6' } } });
    await page.goto('/?again#veilig');
    await enter();
    const safe = await colours();
    expect(safe).toHaveLength(1);
    await page.goto('/');
    await enter();
    const evening = await seen(page);
    const laid = await colours();
    expect(laid).toEqual([safe[0], evening.colour]);
    expect(evening.colour).not.toBe(safe[0]);

    await look(page, { helder: true });
    await pass(1000);
    const high = await seen(page);
    await live(false);
    expect(await seen(page)).toEqual(high);
    await live(true);
    await look(page, { helder: false });
    await pass(1000);
    expect(await seen(page)).toEqual(evening);
    await live(false);
    expect((await seen(page)).colour).toBe(laid[0]);
    await live(true);
  });

  await test.step('the base colour goes along with a lamp once that stands still, and is fixed when it is off', async () => {
    await look(page, { mode: 'light' });
    const panel = await theme();
    await panel.getByRole('radio', { name: /^Rustig/ }).click();
    await panel.getByRole('radio', { name: 'Een lamp', exact: true }).click();
    await panel.getByRole('button', { name: 'Lamp kiezen' }).click();
    await panel.locator('mh-lamp-picker').getByRole('button', { name: /^Sfeerlamp/ }).click();
    await panel.locator('mh-lamp-picker').getByRole('button', { name: 'Kiezen', exact: true }).first().click();
    await expect(panel.locator('mh-follow-part')).toContainText('Sfeerlamp');
    await closed(panel);
    const [plain, before] = [await seen(page), await kept(page)];
    await says(page, 'living-mood', { light_hue: 0.8, light_saturation: 1, onoff: true });
    await pass(1900);
    expect(await seen(page)).toEqual(plain);
    await pass(300);
    const lit = await seen(page);
    expect(lit.colour).not.toBe(plain.colour);
    await theme();
    await pass(1000);
    await panel.locator('mh-follow-part').evaluate((part) => part.scrollIntoView({ block: 'center' }));
    await shot('theme-window');
    await closed(panel);
    await says(page, 'living-mood', { onoff: false });
    await pass(12_000);
    expect(await seen(page)).toEqual(plain);
    expect(await kept(page)).toEqual(before);
  });
  await clean();
  await context.close();
});
