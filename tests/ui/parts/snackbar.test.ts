// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/parts/snackbar';
import '../../../src/ui/parts/banner';
import '../../../src/ui/parts/sheet';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { guardFrame, isShut } from '../../../src/ui/parts/frame-guard';
import type { MhSheet } from '../../../src/ui/parts/sheet';
import { SNACKBAR_ERROR_MS, SNACKBAR_MS, MhSnackbar } from '../../../src/ui/parts/snackbar';
import type { MhBanner } from '../../../src/ui/parts/banner';
import { inside, key, mount, settle } from '../../helpers/mount';
import '../../helpers/shadow-focus';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

test('a new message replaces the one on screen', async () => {
  const bar = await mount<MhSnackbar>('mh-snackbar');
  bar.show({ text: 'Eerste' });
  bar.show({ text: 'Tweede' });
  await settle(bar);
  expect(bar.shadowRoot!.textContent).toContain('Tweede');
  expect(bar.shadowRoot!.textContent).not.toContain('Eerste');
});

test('has as much room at its end as at its start; a button, with room of its own around its text, stands closer to the end', async () => {
  const bar = await mount<MhSnackbar>('mh-snackbar');
  const css = [MhSnackbar.styles].flat(9).map((part) => ('cssText' in part ? part.cssText : '')).join('\n').replace(/\s+/g, ' ');
  expect(css).toContain('padding: var(--space-6) var(--space-16);');
  expect(css).toContain('.bar.acts { padding-inline-end: var(--space-8); }');
  bar.show({ text: 'Uitgevoerd.' });
  await settle(bar);
  expect(inside(bar, '.bar').classList.contains('acts')).toBe(false);
  bar.show({ text: 'Weggehaald.', action: { label: 'Ongedaan maken', run: () => {} } });
  await settle(bar);
  expect(inside(bar, '.bar').classList.contains('acts')).toBe(true);
});

test('a message disappears after four seconds, an error after six', async () => {
  expect([SNACKBAR_MS, SNACKBAR_ERROR_MS]).toEqual([4000, 6000]);
  const bar = await mount<MhSnackbar>('mh-snackbar');
  bar.show({ text: 'Uitgevoerd.' });
  vi.advanceTimersByTime(3999);
  await settle(bar);
  expect(bar.hasAttribute('open')).toBe(true);
  vi.advanceTimersByTime(1);
  await settle(bar);
  expect(bar.hasAttribute('open')).toBe(false);
  bar.show({ text: 'Plafond reageerde niet.', tone: 'error' });
  vi.advanceTimersByTime(5999);
  await settle(bar);
  expect(bar.hasAttribute('open')).toBe(true);
  vi.advanceTimersByTime(1);
  await settle(bar);
  expect(bar.hasAttribute('open')).toBe(false);
});

test('a replaced message does not cut the new one short', async () => {
  const bar = await mount<MhSnackbar>('mh-snackbar');
  bar.show({ text: 'A' });
  vi.advanceTimersByTime(3000);
  bar.show({ text: 'B' });
  vi.advanceTimersByTime(3999);
  await settle(bar);
  expect(bar.hasAttribute('open')).toBe(true);
});

test('an error is announced at once and the action runs when pressed', async () => {
  const bar = await mount<MhSnackbar>('mh-snackbar');
  bar.show({ text: 'Fijn', icon: 'check_circle' });
  await settle(bar);
  expect(inside(bar, '.bar').getAttribute('role')).toBe('status');
  const run = vi.fn();
  bar.show({ text: 'Plafond reageerde niet.', tone: 'error', action: { label: 'Opnieuw', run } });
  await settle(bar);
  expect(inside(bar, '.bar').getAttribute('role')).toBe('alert');
  inside(inside(bar, 'mh-button'), 'button').click();
  expect(run).toHaveBeenCalledTimes(1);
  await settle(bar);
  expect(bar.hasAttribute('open')).toBe(false);
});

test('the banner is an alert with its heading and text', async () => {
  const banner = await mount<MhBanner>('mh-banner', { heading: 'Geen verbinding met je Homey', text: 'We proberen het vanzelf opnieuw.' });
  const box = inside(banner, '.banner');
  expect(box.getAttribute('role')).toBe('alert');
  expect(box.textContent).toContain('Geen verbinding met je Homey');
  expect(box.textContent).toContain('We proberen het vanzelf opnieuw.');
});

test('an important message keeps its full time; the next one follows', async () => {
  const bar = await mount<MhSnackbar>('mh-snackbar');
  bar.show({ text: 'Bewaren lukt niet.', tone: 'error', important: true });
  bar.show({ text: 'Eerste daarna' });
  bar.show({ text: 'Tweede daarna' });
  await settle(bar);
  expect(bar.shadowRoot!.textContent).toContain('Bewaren lukt niet.');
  vi.advanceTimersByTime(SNACKBAR_ERROR_MS - 1);
  await settle(bar);
  expect(bar.shadowRoot!.textContent).toContain('Bewaren lukt niet.');
  vi.advanceTimersByTime(1);
  await settle(bar);
  // Only the newest waited.
  expect(bar.hasAttribute('open')).toBe(true);
  expect(bar.shadowRoot!.textContent).toContain('Tweede daarna');
  expect(bar.shadowRoot!.textContent).not.toContain('Eerste daarna');
  vi.advanceTimersByTime(SNACKBAR_MS);
  await settle(bar);
  expect(bar.hasAttribute('open')).toBe(false);
});

test('a normal message is still replaced at once', async () => {
  const bar = await mount<MhSnackbar>('mh-snackbar');
  bar.show({ text: 'Gewoon' });
  bar.show({ text: 'Belangrijk', important: true });
  await settle(bar);
  expect(bar.shadowRoot!.textContent).toContain('Belangrijk');
  expect(bar.shadowRoot!.textContent).not.toContain('Gewoon');
});

describe('a message with a button', () => {
  const undo = () => ({ text: '3 weggehaald', action: { label: 'Ongedaan maken', run: vi.fn() } });
  /** A page with a button, a bar, and a window with two buttons over it when it is asked for. */
  async function page(window: boolean) {
    const [own, bar] = [document.createElement('button'), await mount<MhSnackbar>('mh-snackbar')];
    document.body.prepend(own);
    own.focus();
    const sheet = window ? await mount<MhSheet>('mh-sheet', { heading: 'Boodschappen', open: true }) : null;
    const inWindow = [document.createElement('button'), document.createElement('button')];
    sheet?.append(...inWindow);
    const action = () => inside(inside(bar, 'mh-button'), 'button');
    const modal = () => sheet!.shadowRoot!.querySelector('[role="dialog"]')!.getAttribute('aria-modal');
    /** What has the focus after Tab, or null when that is left to the browser. */
    const tab = (shiftKey = false) => (key(deepActiveElement()!, 'Tab', { shiftKey }).defaultPrevented ? deepActiveElement() : null);
    const close = () => sheet!.shadowRoot!.querySelector('.head mh-button')!.shadowRoot!.querySelector('button')!;
    const show = async (message = undo()) => { bar.show(message); await settle(bar); return message; };
    return { own, bar, sheet, inWindow, action, modal, tab, close, show };
  }

  test('is in the round of the window that is open, in both directions, and part of what is modal, for as long as it is there', async () => {
    const { bar, inWindow, action, modal, tab, close, show } = await page(true);
    inWindow[1]!.focus();
    expect([tab(), modal()]).toEqual([close(), 'true']);
    await show();
    expect(modal()).toBe('false');
    inWindow[1]!.focus();
    expect(tab()).toBe(action());
    expect(tab()).toBe(close());
    expect(tab(true)).toBe(action());
    expect(tab(true)).toBe(inWindow[1]);
    bar.hide();
    await settle(bar);
    expect([modal(), tab()]).toEqual(['true', close()]);
    // one that only says something is not
    await show({ text: 'Bewaard' } as never);
    inWindow[1]!.focus();
    expect([modal(), tab()]).toEqual(['true', close()]);
  });

  test('is in the round too when it was there before the window, and not of a window that is closed again', async () => {
    const { bar, action, show } = await page(false);
    await show();
    const sheet = await mount<MhSheet>('mh-sheet', { heading: 'Boodschappen', open: true });
    const dialog = sheet.shadowRoot!.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('false');
    expect(key(deepActiveElement()!, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(deepActiveElement()).toBe(action());
    sheet.open = false;
    await settle(sheet);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    action().focus();
    // on the page itself the browser goes on
    expect(key(action(), 'Tab').defaultPrevented).toBe(false);
    expect(bar.open).toBe(true);
  });

  test('Escape on it closes the window it lies over', async () => {
    const { sheet, action, show } = await page(true);
    const closes = vi.fn();
    sheet!.addEventListener('close', closes);
    await show();
    action().focus();
    key(action(), 'Escape');
    expect(closes).toHaveBeenCalledTimes(1);
  });

  test('stays while its button has the focus or the pointer is on it, and as long as somebody goes on with Tab', async () => {
    const { own, bar, action, show } = await page(false);
    const open = async (ms: number) => { vi.advanceTimersByTime(ms); await settle(bar); return bar.open; };
    await show();
    expect(await open(3000)).toBe(true);
    key(own, 'Tab');
    expect(await open(3000)).toBe(true);
    action().focus();
    expect(await open(60_000)).toBe(true);
    // the newest message waits its turn
    bar.show({ text: 'Bewaard' });
    await settle(bar);
    expect(bar.message!.text).toBe('3 weggehaald');
    own.focus();
    expect(await open(3999)).toBe(true);
    await open(1);
    expect([bar.open, bar.message!.text]).toEqual([true, 'Bewaard']);
    expect(await open(4000)).toBe(false);

    await show();
    inside(bar, '.bar').dispatchEvent(new PointerEvent('pointerenter'));
    expect(await open(60_000)).toBe(true);
    inside(bar, '.bar').dispatchEvent(new PointerEvent('pointerleave'));
    expect([await open(3999), await open(1)]).toEqual([true, false]);
    // one without a button goes in its own time
    bar.show({ text: 'Bewaard' });
    key(own, 'Tab');
    expect(await open(4000)).toBe(false);
  });

  test('gives the focus back when it goes: to what had it last, or to the window when that is gone', async () => {
    const { own, action, show } = await page(false);
    const { action: { run } } = await show();
    action().focus();
    key(action(), 'Enter');
    action().click();
    expect([run.mock.calls.length, deepActiveElement()]).toEqual([1, own]);
    document.body.replaceChildren();

    const over = await page(true);
    over.inWindow[1]!.focus();
    await over.show();
    over.inWindow[0]!.focus();
    over.action().focus();
    over.action().click();
    expect(deepActiveElement()).toBe(over.inWindow[0]);
    await settle(over.bar);
    await over.show();
    over.action().focus();
    over.inWindow[0]!.remove();
    over.action().click();
    // on the page, Tab goes on in the window
    key(document.body, 'Tab');
    expect(over.sheet!.contains(document.activeElement)).toBe(true);
  });

  test('and still when a widget behind the window took the focus from its button by itself meanwhile, which gets it back first', async () => {
    const { inWindow, action, show } = await page(true);
    const [host, frame] = [document.createElement('div'), document.createElement('iframe')];
    host.attachShadow({ mode: 'open' }).append(frame);
    document.body.append(host);
    const stop = guardFrame(host, frame, { follow: () => {}, stop: () => {} });
    expect(isShut(host)).toBe(true);
    inWindow[0]!.focus();
    await show();
    action().focus();
    frame.focus();
    window.dispatchEvent(new Event('blur'));
    expect(deepActiveElement()).toBe(frame);
    vi.advanceTimersByTime(200);
    expect(deepActiveElement()).toBe(action());
    action().click();
    expect(deepActiveElement()).toBe(inWindow[0]);
    stop();
  });

  test('with a finger or a mouse nothing gets the focus', async () => {
    const { own, bar, action, show } = await page(false);
    await show();
    inside(bar, '.bar').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    action().focus();
    action().click();
    expect(deepActiveElement()).not.toBe(own);
  });

  test('but over a window the focus goes back there from a click too, so that Escape right after it closes that', async () => {
    const { bar, sheet, inWindow, action, show } = await page(true);
    const closes = vi.fn();
    sheet!.addEventListener('close', closes);
    const click = async () => {
      await show();
      inside(bar, '.bar').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      action().focus();
      action().click();
    };
    inWindow[0]!.focus();
    await click();
    expect(deepActiveElement()).toBe(inWindow[0]);
    key(deepActiveElement()!, 'Escape');
    expect(closes).toHaveBeenCalledTimes(1);
    // what had it is gone: the window, or nothing at all, and then a key goes to the window
    await settle(bar);
    await click();
    await settle(bar);
    inWindow[0]!.remove();
    await show();
    inside(bar, '.bar').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    action().focus();
    vi.advanceTimersByTime(0);
    bar.hide();
    await settle(bar);
    key(deepActiveElement() ?? document.body, 'Escape');
    expect(closes).toHaveBeenCalledTimes(2);
  });

  test('and on the page itself a click leaves the focus on nothing that is gone', async () => {
    const { bar, action, show } = await page(false);
    await show();
    inside(bar, '.bar').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    action().focus();
    action().click();
    expect(document.activeElement).toBe(document.body);
  });
});
