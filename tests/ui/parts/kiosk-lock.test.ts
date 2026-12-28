// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HOLD_MOVE_PX } from '../../../src/ui/parts/hold-dim';
import { KIOSK_HOLD_MS, KIOSK_STEPS, type MhKioskLock } from '../../../src/ui/parts/kiosk-lock';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { createTranslate } from '../../../src/i18n';
import { inside, mount, record } from '../../helpers/mount';

// The lock that takes a tablet out of kiosk mode: held five seconds it asks; a short tap says how; a key asks at once.

let clock = 3_000_000;
beforeEach(() => { vi.useFakeTimers({ now: (clock += 60_000), toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const pointer = (target: EventTarget, type: string, init: PointerEventInit = {}) =>
  target.dispatchEvent(new PointerEvent(type, { clientX: 30, clientY: 30, pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', bubbles: true, composed: true, cancelable: true, ...init }));
/** A click as a finger or mouse ends with: one, after the press. */
const fingerClick = (button: HTMLElement) => button.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, composed: true, cancelable: true }));

async function setup() {
  const element = await mount<MhKioskLock>('mh-kiosk-lock', { t: createTranslate('nl') });
  const [held, hint] = [record(element, 'kiosk-held'), record(element, 'kiosk-hint')];
  const button = inside<HTMLButtonElement>(element, 'button');
  const buzz = vi.fn();
  Object.defineProperty(navigator, 'vibrate', { value: buzz, configurable: true });
  return { element, button, buzz, seen: () => [held.length, hint.length], part: () => element.style.getPropertyValue('--_part') };
}

test('held five seconds it asks, once, and fills in five steps meanwhile', async () => {
  expect([KIOSK_HOLD_MS, KIOSK_STEPS]).toEqual([5000, 5]);
  expect(rustigExpressive.components['kiosk-step']).toBe(`${KIOSK_HOLD_MS / KIOSK_STEPS}ms`);
  const s = await setup();
  pointer(s.button, 'pointerdown');
  const parts = [s.part()];
  for (let i = 1; i < KIOSK_STEPS; i += 1) { vi.advanceTimersByTime(KIOSK_HOLD_MS / KIOSK_STEPS); parts.push(s.part()); }
  expect([parts, s.element.holding, s.seen()]).toEqual([['0.2', '0.4', '0.6', '0.8', '1'], true, [0, 0]]);
  vi.advanceTimersByTime(KIOSK_HOLD_MS - (KIOSK_STEPS - 1) * (KIOSK_HOLD_MS / KIOSK_STEPS) - 1);
  expect(s.seen()).toEqual([0, 0]);
  vi.advanceTimersByTime(1);
  expect([s.seen(), s.buzz.mock.calls.length, s.element.holding, s.part()]).toEqual([[1, 0], 1, false, '0']);
  // the finger that is lifted after it, and its click, do nothing more
  pointer(s.button, 'pointerup');
  fingerClick(s.button);
  expect(s.seen()).toEqual([1, 0]);
});

test('let go too soon, it says how, and its click does not ask', async () => {
  const s = await setup();
  pointer(s.button, 'pointerdown');
  vi.advanceTimersByTime(4000);
  pointer(s.button, 'pointerup');
  fingerClick(s.button);
  expect([s.seen(), s.element.holding, s.part()]).toEqual([[0, 1], false, '0']);
  // a short tap too
  pointer(s.button, 'pointerdown');
  vi.advanceTimersByTime(100);
  pointer(s.button, 'pointerup');
  fingerClick(s.button);
  expect(s.seen()).toEqual([0, 2]);
});

test('a key or a screen reader that clicks without a press asks at once', async () => {
  const s = await setup();
  s.button.click();
  expect(s.seen()).toEqual([1, 0]);
});

test('a finger that slides away, a second finger or a cancelled press stops it without a word', async () => {
  const s = await setup();
  pointer(s.button, 'pointerdown');
  vi.advanceTimersByTime(1000);
  pointer(s.button, 'pointermove', { clientX: 30 + HOLD_MOVE_PX + 1 });
  vi.advanceTimersByTime(KIOSK_HOLD_MS);
  pointer(s.button, 'pointerup');
  fingerClick(s.button);
  pointer(s.button, 'pointerdown');
  pointer(window, 'pointerdown', { pointerId: 2 });
  vi.advanceTimersByTime(KIOSK_HOLD_MS);
  pointer(s.button, 'pointerdown');
  pointer(s.button, 'pointercancel');
  vi.advanceTimersByTime(KIOSK_HOLD_MS);
  expect([s.seen(), s.element.holding]).toEqual([[0, 0], false]);
});

test('it says what it does, keeps its touch area, and opens no menu of the browser', async () => {
  const s = await setup();
  expect(s.button.getAttribute('aria-label')).toBe('Kioskstand uitzetten');
  expect(s.button.textContent?.trim()).toBe('Kiosk');
  expect(s.button.getAttribute('part')).toBe('kiosk-lock');
  const menu = new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true });
  s.button.dispatchEvent(menu);
  expect(menu.defaultPrevented).toBe(true);
  // a mouse with another button than the first does not start it
  pointer(s.button, 'pointerdown', { button: 2, pointerType: 'mouse' });
  expect(s.element.holding).toBe(false);
});

test('taken away while held, it leaves nothing running', async () => {
  const s = await setup();
  pointer(s.button, 'pointerdown');
  s.element.remove();
  vi.advanceTimersByTime(KIOSK_HOLD_MS * 2);
  expect(s.seen()).toEqual([0, 0]);
});
