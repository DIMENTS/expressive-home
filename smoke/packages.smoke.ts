import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { FileSource } from '../src/files/source';
import type { StylePack } from '../src/theme/package-file';
import type { TemplateLibrary } from '../src/templates/source';
import { prints } from './pictures';
import { watched } from './policy';
import { tipSeen } from './touch';

// A theme of somebody else with all that comes along, in a browser and in the example house: a file and a code taken in, what
// works without a yes and what with one, that nothing in it runs or asks anything, and what moves by itself in the meantime.
// In the letter of the package every A is a Z.

interface App extends HTMLElement {
  store: { apply(event: unknown): void };
  controller: { setDeviceLook(change: unknown): void };
  ctx: { files: { source: FileSource } };
  templates: { library: TemplateLibrary };
}
const PACKS = { good: 'nachtzwaluw.json', bad: 'kwaad.json' } as const;
const fileOf = (which: keyof typeof PACKS): { name: string; mimeType: string; buffer: Buffer } => (
  { name: PACKS[which], mimeType: 'application/json', buffer: readFileSync(new URL(`fixtures/packs/${PACKS[which]}`, import.meta.url)) });

/** What the CSS of the package asks for: a corner that everybody may, and a shadow that has to be allowed. */
const CORNER = '7px';
const SHADOW = /0px 2px 6px/;
/** What own CSS calls a tile, in the tile that it is given. */
const BOX = '[part~="tile"]';
const FAN = 'bedroom-fan:fan';

const tile = (page: Page, id: string): Locator => page.locator(`mh-dashboard [data-tile-id="${id}"]`);
const says = (page: Page, deviceId: string, capabilityId: string, value: unknown): Promise<void> => page.evaluate(([device, capability, now]) => (
  document.querySelector<App>('mh-app')!.store.apply({ type: 'capability', at: null, deviceId: device, capabilityId: capability, value: now })), [deviceId, capabilityId, value] as const);
/** What the house has of others. */
const has = (page: Page): Promise<{ files: string[]; templates: number }> => page.evaluate(() => {
  const { ctx, templates } = document.querySelector<App>('mh-app')!;
  return { files: ctx.files.source.view().files.map(({ name }) => name).sort(), templates: templates.library.list().items.length };
});
const theme = async (page: Page): Promise<Locator> => {
  await page.getByRole('button', { name: 'Thema', exact: true }).click();
  const panel = page.locator('mh-theme-panel');
  await expect(panel.locator('mh-sheet[open]')).toHaveCount(1);
  return panel;
};
const closed = async (page: Page): Promise<void> => {
  await page.keyboard.press('Escape');
  await expect(page.locator('mh-sheet[open]')).toHaveCount(0);
};
/** The window in which a package is looked at, from a file or from its code. */
const offered = async (page: Page, from: { file: keyof typeof PACKS } | { code: string }): Promise<Locator> => {
  const panel = await theme(page);
  await panel.getByRole('button', { name: 'Thema van een ander' }).click();
  if ('file' in from) await panel.locator('input[type="file"]').setInputFiles(fileOf(from.file));
  else await panel.getByRole('textbox', { name: 'Plak een deelcode' }).fill(from.code);
  const incoming = panel.locator('mh-import-panel');
  await expect(incoming).toBeVisible();
  return incoming;
};
const takeIn = async (page: Page, incoming: Locator, name: string, { css }: { css: boolean }): Promise<void> => {
  await incoming.getByRole('checkbox', { name: /^Sjablonen en bestanden toestaan/ }).click();
  if (css) await incoming.getByRole('checkbox', { name: /^Alle eigen CSS toestaan/ }).click();
  await incoming.getByRole('button', { name: 'Toestaan en gebruiken' }).click();
  await expect(page.getByText(`${name} is binnen en in gebruik.`).first()).toBeVisible();
  await closed(page);
};
/** What was read of a package, as it waits in the window. */
const packIn = (incoming: Locator): Promise<unknown> => incoming.evaluate((element) => {
  const { pack: { bytes, ...rest } } = element as HTMLElement & { pack: StylePack };
  return { ...rest, bytes: [...bytes].map(([name, held]) => [name, [...held]]) };
});
/** What the drawing of the icon of a tile that moves does now, one for each part that moves. */
const moving = (page: Page, id: string): Promise<string[]> => tile(page, id).evaluate((own) => (
  [...own.shadowRoot!.querySelectorAll('mh-icon')].flatMap((icon) => [...icon.shadowRoot!.querySelectorAll('*')]).flatMap((part) => part.getAnimations()).map(({ playState }) => playState)));
/** Which way the blades of a fan stand. */
const stands = (page: Page): Promise<string> => tile(page, FAN).evaluate((own) => getComputedStyle(own.shadowRoot!.querySelector('mh-icon')!.shadowRoot!.querySelector('.turn')!).transform);

test('a package from a file and from a code: what works without a yes, what with one, and what lives in it', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: baseURL! });
  await tipSeen(context);
  const clean = await watched(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.clock.install({ time: new Date('2026-11-24T12:00:00+01:00') });
  const enter = async (at: string): Promise<void> => {
    await page.goto(at);
    await page.getByRole('button', { name: /voorbeeldhuis/i }).first().click();
    await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
  };
  await enter('/');
  await page.evaluate(() => document.querySelector<App>('mh-app')!.controller.setDeviceLook({ followMode: false, mode: 'light' }));
  const looking = await prints(page);
  const plug = tile(page, 'living-plug:switch');
  let code = '';
  // never a picture with its motion stopped: what the browser was told to stop no longer listens to the page

  await test.step('a file: both examples are real tiles, and until the yes nothing of it is in the house', async () => {
    const [before, plain] = [await has(page), await plug.screenshot()];
    const incoming = await offered(page, { file: 'good' });
    const [without, after] = [incoming.locator('mh-pack-preview').first(), incoming.locator('mh-pack-preview').last()];
    await expect(after.locator('[templated]')).toHaveCount(1);
    await expect(without.locator('mh-light-tile')).toHaveCount(1);
    await expect(without.locator('[templated]')).toHaveCount(0);
    // its CSS only in part, until that is allowed on this device
    await expect(after.locator(BOX)).toHaveCSS('border-top-left-radius', CORNER);
    await expect(after.locator(BOX)).not.toHaveCSS('box-shadow', SHADOW);
    const css = incoming.getByRole('checkbox', { name: /^Alle eigen CSS toestaan/ });
    await css.click();
    await expect(after.locator(BOX)).toHaveCSS('box-shadow', SHADOW);
    await css.click();
    await expect(after.locator(BOX)).not.toHaveCSS('box-shadow', SHADOW);
    expect(await has(page)).toEqual(before);
    await expect(page.locator('mh-dashboard [templated]')).toHaveCount(0);

    await takeIn(page, incoming, 'Nachtzwaluw', { css: false });
    expect(await has(page)).toEqual({ files: [...before.files, 'maan', 'nachtletter', 'ster'].sort(), templates: before.templates + 2 });
    const lamp = page.locator('mh-dashboard mh-light-tile[templated]').first();
    const box = lamp.locator(BOX);
    await expect(box).toHaveCSS('border-top-left-radius', CORNER);
    await expect(box).not.toHaveCSS('box-shadow', SHADOW);
    // a file in a single colour takes the colour of where it stands
    await expect(lamp.locator('mh-template-face mh-icon .mask')).toBeVisible();
    await expect(plug.locator('mh-icon').first().locator('.mask, img')).toBeVisible();
    // the letter is there, and is what the name of a tile is written in
    const family = (await plug.locator('.name').first().evaluate((name) => getComputedStyle(name).fontFamily)).split(',')[0]!.replaceAll(/["']/g, '');
    await expect.poll(() => page.evaluate((own) => [...document.fonts].filter((font) => font.family.replaceAll(/["']/g, '') === own).map(({ status }) => status), family)).toEqual(['loaded']);
    expect(await looking.unalike(plain, await plug.screenshot())).toBeGreaterThan(100);
  });

  await test.step('a code that is copied, and one that the browser packs itself, hold the same package', async () => {
    const panel = await theme(page);
    await panel.locator('button.theme-row', { hasText: 'Nachtzwaluw' }).click();
    const share = panel.locator('mh-share-panel');
    await share.getByRole('radio', { name: 'Als code' }).click();
    const written = share.locator('.code');
    await expect(written).toHaveText(/^EH3\./);
    code = (await written.textContent())!.trim();
    await closed(page);
    const packed = await page.evaluate(async (own) => {
      const [format, held, check] = own.split('.') as [string, string, string];
      const through = async (bytes: Uint8Array<ArrayBuffer>, way: GenericTransformStream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(way as ReadableWritablePair<Uint8Array, BufferSource>)).arrayBuffer());
      const text = await through(Uint8Array.from(atob(held.replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0)), new DecompressionStream('deflate-raw'));
      const again = await through(text, new CompressionStream('deflate-raw'));
      return `${format}.${btoa(String.fromCharCode(...again)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}.${check}`;
    }, code);
    const theirs = await packIn(await offered(page, { code: packed }));
    await closed(page);
    const incoming = await offered(page, { code });
    const ours = await packIn(incoming) as Pick<StylePack, 'theme' | 'templates' | 'live'>;
    expect(theirs).toEqual(ours);
    const given = JSON.parse(fileOf('good').buffer.toString()) as Pick<StylePack, 'templates' | 'live'>;
    expect([ours.theme.name, ours.live, ours.templates!.kinds, ours.templates!.items.map(({ text }) => text)]).toEqual(['Nachtzwaluw', given.live, given.templates!.kinds, given.templates!.items.map(({ text }) => text)]);
    await takeIn(page, incoming, 'Nachtzwaluw', { css: true });
    await expect(page.locator('mh-dashboard mh-light-tile[templated]').first().locator(BOX)).toHaveCSS('box-shadow', SHADOW);
  });

  await test.step('a template that says "Op slot" on a lock, a garage door and a smoke alarm: the dashboard says over it how it is, and an alarm is the whole tile', async () => {
    await says(page, 'hall-lock', 'locked', false);
    await says(page, 'garage-door', 'garagedoor_closed', false);
    for (const [id, said] of [['hall-lock:guard', 'Van slot'], ['garage-door:guard', 'Open'], ['kitchen-smoke:generic', 'Geen rook']] as const) {
      const own = tile(page, id);
      await expect(own.locator('mh-template-face .text').first()).toHaveText('Op slot');
      const pill = own.locator('.layer > .foot > .pill').first();
      await expect(pill).toContainText(said);
      await pill.scrollIntoViewIfNeeded();
      expect(await pill.evaluate((element: HTMLElement) => {
        // a finger goes through it: only for this look it does not
        element.style.pointerEvents = 'auto';
        const { left, top, width, height } = element.getBoundingClientRect();
        const first = (element.getRootNode() as ShadowRoot).elementFromPoint(left + width / 2, top + height / 2);
        element.style.pointerEvents = '';
        return element.contains(first);
      }), id).toBe(true);
      expect((await looking.read(await pill.screenshot())).ratio, id).toBeGreaterThanOrEqual(4.5);
    }
    await says(page, 'kitchen-smoke', 'alarm_smoke', true);
    const smoke = tile(page, 'kitchen-smoke:generic');
    await expect(smoke).toHaveAttribute('state', 'danger');
    await expect(smoke).not.toHaveAttribute('templated', '');
    await expect(smoke.locator('mh-template-face')).toHaveCount(0);
    for (const what of ['.name', '.state']) {
      const text = smoke.locator(what).first();
      await expect(text).toBeVisible();
      expect((await looking.read(await text.screenshot())).ratio, what).toBeGreaterThanOrEqual(4.5);
    }
    await says(page, 'kitchen-smoke', 'alarm_smoke', false);
    await expect(smoke).toHaveAttribute('templated', '');
  });

  await test.step('a fan that is on turns; it stands still off the screen, during an alarm, when it is off, and with less movement', async () => {
    const fan = tile(page, FAN);
    await fan.scrollIntoViewIfNeeded();
    await expect.poll(() => moving(page, FAN)).toEqual(['running']);
    const was = await stands(page);
    await expect.poll(() => stands(page)).not.toBe(was);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(fan).not.toBeInViewport();
    await expect.poll(() => moving(page, FAN)).toEqual(['paused']);
    await fan.scrollIntoViewIfNeeded();
    await expect.poll(() => moving(page, FAN)).toEqual(['running']);

    await says(page, 'kitchen-smoke', 'alarm_smoke', true);
    await expect.poll(() => moving(page, FAN)).toEqual(['paused']);
    await says(page, 'kitchen-smoke', 'alarm_smoke', false);
    await expect.poll(() => moving(page, FAN)).toEqual(['running']);

    await says(page, 'bedroom-fan', 'onoff', false);
    await expect.poll(() => moving(page, FAN)).toEqual([]);
    await says(page, 'bedroom-fan', 'onoff', true);
    await expect.poll(() => moving(page, FAN)).toEqual(['running']);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(() => moving(page, FAN)).toEqual([]);
    await page.emulateMedia({ reducedMotion: null });
  });

  const ground = (): Promise<string> => page.evaluate(() => {
    for (const change of document.body.getAnimations()) change.finish();
    return getComputedStyle(document.body).backgroundColor;
  });
  await test.step('one step of the evening on the ground of the page, which fades; with less movement it does not', async () => {
    const layers = page.locator('body > div[aria-hidden="true"]');
    const day = await ground();
    await page.clock.pauseAt(new Date('2026-11-24T17:56:00+01:00'));
    await page.clock.runFor(3000);
    const before = await ground();
    expect(before).not.toBe(day);
    await expect(layers).toHaveCount(0);
    await page.clock.fastForward(5 * 60_000);
    await expect(layers).toHaveCount(1);
    expect(await ground()).not.toBe(before);
    await expect(layers).toHaveCount(0);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    const last = await ground();
    await page.clock.fastForward(5 * 60_000);
    expect(await ground()).not.toBe(last);
    await expect(layers).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: null });
    await page.clock.resume();
  });

  await test.step('a moment is tried from the keyboard, and is gone once the window closes', async () => {
    const shown = await ground();
    const panel = await theme(page);
    await panel.getByRole('button', { name: 'Alle waarden', exact: true }).press('Enter');
    await panel.locator('mh-all-values').getByRole('radio', { name: 'Licht', exact: true }).click();
    await panel.locator('mh-all-values input').first().fill('pagina: achtergrond');
    await panel.getByRole('button', { name: /^Kiezen: Pagina: achtergrond/i }).first().press('Enter');
    const night = panel.getByRole('button', { name: 'Proef: Nacht' });
    await night.press('Space');
    await expect(night).toHaveAttribute('aria-pressed', 'true');
    // #d9d6f5
    await expect.poll(ground).toBe('rgb(217, 214, 245)');
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-sheet[open]')).toHaveCount(0);
    await expect.poll(ground).toBe(shown);
  });

  await test.step('one that means harm: nothing in it runs, nothing goes out, no tile is red, and what is dangerous still says how it is', async () => {
    const incoming = await offered(page, { file: 'bad' });
    await expect(incoming).toContainText('Script heeft een fout');
    await expect(incoming.locator('mh-pack-preview [templated]')).toHaveCount(1);
    await takeIn(page, incoming, 'Kwaad', { css: true });
    const tiles = page.locator('mh-dashboard [templated]');
    await expect(tiles.first()).toBeVisible();
    await expect(tiles.first().locator(BOX)).toHaveCSS('border-top-left-radius', '5px');
    expect(await tiles.evaluateAll((all) => all.flatMap((own) => [own, ...own.shadowRoot!.querySelectorAll('*'), ...own.shadowRoot!.querySelector('mh-template-face')!.shadowRoot!.querySelectorAll('*')])
      .filter((part) => { const { backgroundColor, backgroundImage } = getComputedStyle(part); return backgroundColor === 'rgb(255, 0, 0)' || backgroundImage.includes('evil'); }).map((part) => part.className))).toEqual([]);
    const pill = tile(page, 'hall-lock:guard').locator('.layer > .foot > .pill').first();
    await expect(pill).toContainText('Van slot');
    await pill.scrollIntoViewIfNeeded();
    expect((await looking.read(await pill.screenshot())).ratio).toBeGreaterThanOrEqual(4.5);
    await tile(page, FAN).click({ position: { x: 24, y: 40 } });
    expect(await page.evaluate(() => (window as unknown as { packRan?: number }).packRan)).toBeUndefined();
  });

  await test.step('opened with #veilig nothing of a package is drawn, not even of one that comes in then', async () => {
    await enter('/?safe#veilig');
    const incoming = await offered(page, { file: 'good' });
    await expect(incoming.locator('mh-pack-preview').last().locator('mh-light-tile')).toHaveCount(1);
    await expect(incoming.locator('mh-pack-preview [templated]')).toHaveCount(0);
    await takeIn(page, incoming, 'Nachtzwaluw', { css: true });
    await expect(page.locator('mh-dashboard [templated]')).toHaveCount(0);
    await expect(plug.locator(BOX)).not.toHaveCSS('border-top-left-radius', CORNER);
    await expect(plug.locator('mh-icon .mask, mh-icon img')).toHaveCount(0);
    expect(await moving(page, FAN)).toEqual([]);
  });
  await clean();
  await context.close();
});
