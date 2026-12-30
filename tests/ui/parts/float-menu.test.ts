// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/parts/float-menu';
import type { MhFloatMenu } from '../../../src/ui/parts/float-menu';
import type { MenuGroup, MhMenu } from '../../../src/ui/parts/menu';
import { menuShown } from '../../../src/ui/parts/menu';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import '../../../src/ui/parts/sheet';
import type { MhSheet } from '../../../src/ui/parts/sheet';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { inside, key, mount, record } from '../../helpers/mount';
import '../../helpers/shadow-focus';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const GROUPS: MenuGroup[] = [
  { kind: 'items', id: 'line', title: 'Brood', items: [{ id: 'edit', label: 'Wijzigen', checked: null }, { id: 'up', label: 'Omhoog', checked: null, disabled: true }] },
  { kind: 'items', id: 'gone', title: '', items: [{ id: 'remove', label: 'Weghalen', checked: null }] },
];

/** A button on the page, with where it is in the window. */
function button(name: string, at: { left: number; top: number; size?: number } = { left: 200, top: 100 }): HTMLButtonElement {
  const made = document.createElement('button');
  made.textContent = name;
  const { left, top, size = 48 } = at;
  made.getBoundingClientRect = () => new DOMRect(left, top, size, size);
  document.body.append(made);
  return made;
}
const float = () => mount<MhFloatMenu>('mh-float-menu');
const place = (menu: MhFloatMenu) => menu.shadowRoot!.querySelector<HTMLElement>('.place');
const inner = (menu: MhFloatMenu) => menu.shadowRoot!.querySelector<MhMenu>('mh-menu');
const choices = (menu: MhFloatMenu) => [...inner(menu)!.shadowRoot!.querySelectorAll<HTMLElement>('[role="menuitem"]')];
async function shown(menu: MhFloatMenu): Promise<void> {
  await menu.updateComplete;
  await inner(menu)?.updateComplete;
}
/** A press of a finger or a mouse, as the browser tells of it. */
function press(target: HTMLElement): void {
  for (const type of ['pointerdown', 'pointerup']) target.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true }));
  target.click();
}

test('it opens at the element it was asked for, with the focus on the first choice, and answers with what was chosen', async () => {
  const menu = await float();
  expect([menu.open, place(menu), menuShown()]).toEqual([false, null, false]);
  const anchor = button('⋮');
  const answer = menu.ask(anchor, 'Menu van Brood', GROUPS);
  await shown(menu);
  expect([menu.open, menu.hasAttribute('open'), menuShown()]).toEqual([true, true, true]);
  // its right edge under the right edge of the button
  expect([place(menu)!.style.getPropertyValue('--_x'), place(menu)!.style.getPropertyValue('--_y')]).toEqual(['248px', '148px']);
  expect(inside(inner(menu)!, '[role="menu"]').getAttribute('aria-label')).toBe('Menu van Brood');
  expect(choices(menu).map((one) => one.textContent!.trim())).toEqual(['Wijzigen', 'Omhoog', 'Weghalen']);
  expect(deepActiveElement()).toBe(choices(menu)[0]);
  choices(menu)[2]!.click();
  expect(await answer).toBe('remove');
  await menu.updateComplete;
  expect([menu.open, place(menu), menuShown()]).toEqual([false, null, false]);
  expect(deepActiveElement()).toBe(anchor);
});

test('what was chosen is known within the tap itself, so that a field can still open the keyboard', async () => {
  const menu = await float();
  let chosen: string | null | undefined;
  void menu.ask(button('⋮'), 'Menu van Brood', GROUPS).then((id) => { chosen = id; });
  await shown(menu);
  choices(menu)[0]!.click();
  // no timer, no frame
  for (let i = 0; i < 3; i += 1) await Promise.resolve();
  expect(chosen).toBe('edit');
});

test('it lies over an open sheet; Escape closes the menu alone, and the focus goes back to the button', async () => {
  const sheet = await mount<MhSheet>('mh-sheet', { open: true, heading: 'Boodschappen' });
  const closed = record(sheet, 'close');
  const anchor = button('⋮');
  sheet.append(anchor);
  const menu = await float();
  const answer = menu.ask(anchor, 'Menu van Brood', GROUPS);
  await shown(menu);
  const away = record(document, 'close');
  const event = key(choices(menu)[0]!, 'Escape');
  expect(event.defaultPrevented).toBe(true);
  expect(await answer).toBeNull();
  expect([sheet.open, closed, away]).toEqual([true, [], []]);
  expect(deepActiveElement()).toBe(anchor);
  // over the sheet, and under a message
  const css = (customElements.get('mh-float-menu') as typeof MhFloatMenu).styles.map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
  expect(css).toMatch(/\.place\s*\{[^}]*z-index: var\(--layer-float-menu\)/);
  const layer = (name: 'layer-sheet' | 'layer-popup' | 'layer-float-menu' | 'layer-snackbar'): number => Number((rustigExpressive.system as Record<string, string>)[name]);
  expect(layer('layer-float-menu')).toBeGreaterThan(Math.max(layer('layer-sheet'), layer('layer-popup')));
  expect(layer('layer-float-menu')).toBeLessThan(layer('layer-snackbar'));
});

test('a second menu closes the first one, that then answers with nothing', async () => {
  const menu = await float();
  const [one, two] = [button('een'), button('twee', { left: 300, top: 400 })];
  const first = menu.ask(one, 'Menu van Brood', GROUPS);
  await shown(menu);
  key(choices(menu)[0]!, 'ArrowDown');
  expect(deepActiveElement()).toBe(choices(menu)[2]);
  const second = menu.ask(two, 'Menu van Melk', GROUPS.map((group) => ({ ...group })));
  expect(await first).toBeNull();
  await shown(menu);
  expect([place(menu)!.style.getPropertyValue('--_x'), place(menu)!.style.getPropertyValue('--_y')]).toEqual(['348px', '448px']);
  // the same choices, and still a menu that begins at its first one
  expect(inside(inner(menu)!, '[role="menu"]').getAttribute('aria-label')).toBe('Menu van Melk');
  expect(deepActiveElement()).toBe(choices(menu)[0]);
  key(choices(menu)[0]!, 'Escape');
  expect(await second).toBeNull();
  expect(deepActiveElement()).toBe(two);
});

test('a tap beside it closes it and does nothing else; the tap after that works again', async () => {
  const menu = await float();
  const beside = button('Melk');
  const taps = vi.fn();
  beside.addEventListener('click', taps);
  const answer = menu.ask(button('⋮'), 'Menu van Brood', GROUPS);
  await shown(menu);
  press(beside);
  expect(await answer).toBeNull();
  expect([menu.open, taps.mock.calls.length]).toEqual([false, 0]);
  press(beside);
  expect(taps).toHaveBeenCalledTimes(1);
});

test('a press beside it that ended without a tap takes no later tap away', async () => {
  const menu = await float();
  const beside = button('Melk');
  const taps = vi.fn();
  beside.addEventListener('click', taps);
  const down = async (): Promise<void> => {
    void menu.ask(button('⋮'), 'Menu van Brood', GROUPS);
    await shown(menu);
    beside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
  };
  // it scrolled
  await down();
  beside.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, composed: true }));
  beside.click();
  expect(taps).toHaveBeenCalledTimes(1);
  // it ended elsewhere, and then somebody took the keyboard
  await down();
  beside.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true }));
  await vi.advanceTimersByTimeAsync(100);
  beside.click();
  expect(taps).toHaveBeenCalledTimes(2);
});

test('the button that opened it closes it too', async () => {
  const menu = await float();
  const anchor = button('⋮');
  const opens = vi.fn(() => { void menu.ask(anchor, 'Menu van Brood', GROUPS); });
  anchor.addEventListener('click', opens);
  press(anchor);
  await shown(menu);
  expect(menu.open).toBe(true);
  press(anchor);
  await shown(menu);
  expect([menu.open, opens.mock.calls.length]).toEqual([false, 1]);
});

test('it stays in the window: above its element when there is no room under it, and again when the window or the page moves', async () => {
  vi.stubGlobal('innerHeight', 700);
  vi.stubGlobal('innerWidth', 390);
  const menu = await float();
  let top = 600;
  const anchor = button('⋮');
  anchor.getBoundingClientRect = () => new DOMRect(330, top, 48, 48);
  // the menu as the browser would lay it out: right under its place, 336 wide and 200 high
  const real = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (!this.classList.contains('menu')) return real.call(this);
    const at = (name: string): number => parseFloat(place(menu)!.style.getPropertyValue(name));
    return new DOMRect(at('--_x') - 336, at('--_y') + 4, 336, 200);
  });
  const answer = menu.ask(anchor, 'Menu van Brood', GROUPS);
  await shown(menu);
  const list = () => inside<HTMLElement>(inner(menu)!, '.menu');
  // 652 is under the button; it goes to 600 - 4 - 200
  expect(list().style.getPropertyValue('--_dy')).toBe('-256px');
  // the keyboard went, and the page with it
  top = 100;
  window.dispatchEvent(new Event('resize'));
  expect([place(menu)!.style.getPropertyValue('--_y'), list().style.getPropertyValue('--_dy')]).toEqual(['148px', '0px']);
  top = 620;
  document.dispatchEvent(new Event('scroll'));
  expect([place(menu)!.style.getPropertyValue('--_y'), list().style.getPropertyValue('--_dy')]).toEqual(['668px', '-256px']);
  // what is gone from the page has no place any more: the menu stays where it is
  anchor.remove();
  top = 0;
  window.dispatchEvent(new Event('resize'));
  expect(place(menu)!.style.getPropertyValue('--_y')).toBe('668px');
  key(choices(menu)[0]!, 'Escape');
  expect(await answer).toBeNull();
  vi.unstubAllGlobals();
});

test('scrolling with a wheel beside it closes it, as what it hangs from moves away; in it the menu itself scrolls', async () => {
  const menu = await float();
  const answer = menu.ask(button('⋮'), 'Menu van Brood', GROUPS);
  await shown(menu);
  choices(menu)[0]!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, composed: true }));
  expect(menu.open).toBe(true);
  document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true, composed: true }));
  expect(await answer).toBeNull();
  expect(menu.open).toBe(false);
});

test('to a screen reader it is a window of its own, or what is over a sheet would not be there for it', async () => {
  const menu = await float();
  void menu.ask(button('⋮'), 'Menu van Brood', GROUPS);
  await shown(menu);
  expect(['role', 'aria-modal', 'aria-label'].map((name) => place(menu)!.getAttribute(name))).toEqual(['dialog', 'true', 'Menu van Brood']);
});

test('the page can close it with what it hangs from: that is on its way out, and does not get the focus back', async () => {
  const menu = await float();
  const anchor = button('⋮');
  const answer = menu.ask(anchor, 'Menu van Brood', GROUPS);
  await shown(menu);
  menu.dismiss(false);
  await menu.updateComplete;
  expect([await answer, menu.open, deepActiveElement() === anchor]).toEqual([null, false, false]);
});

test('the page can close it, and taken from the page it answers as well', async () => {
  const menu = await float();
  const anchor = button('⋮');
  const first = menu.ask(anchor, 'Menu van Brood', GROUPS);
  await shown(menu);
  menu.dismiss();
  expect(await first).toBeNull();
  expect(deepActiveElement()).toBe(anchor);
  const second = menu.ask(anchor, 'Menu van Brood', GROUPS);
  await shown(menu);
  menu.remove();
  expect(await second).toBeNull();
  expect([menu.open, menuShown()]).toEqual([false, false]);
  // not on the page there is nothing to choose from
  expect(await menu.ask(anchor, 'Menu van Brood', GROUPS)).toBeNull();
});
