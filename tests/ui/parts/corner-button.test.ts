// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { ROOMS_ID } from '../../../src/layout/types';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { entryOf } from '../../../src/theme/values/catalogue';
import { cornerItems, type CornerGo } from '../../../src/ui/model/full-view';
import { MhCornerButton } from '../../../src/ui/parts/corner-button';
import { KIOSK_HOLD_MS, MhKioskLock } from '../../../src/ui/parts/kiosk-lock';
import type { RailBoard } from '../../../src/ui/screens/rail';
import { inside, key, mount, record, settle } from '../../helpers/mount';
import '../../helpers/shadow-focus';

// The round button over a widget that fills the screen, and the menu it opens to everything else.

const nl = createTranslate('nl');
const board = (id: string, name: string, more: Partial<RailBoard> = {}): RailBoard => ({ id, name, icon: 'dashboard', badge: false, ...more });
const BOARDS = [board('home', 'Overzicht'), board('night', 'Nachtpaneel'), board(ROOMS_ID, 'Kamers', { icon: 'meeting_room' })];
type Asked = Partial<Parameters<typeof cornerItems>[0]>;
const itemsOf = (ask: Asked = {}) => cornerItems({ boards: BOARDS, active: 'night', rooms: true, kiosk: false, canArrange: true, phone: false, ...ask });

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); });

async function setup(ask: Asked = {}, props: Record<string, unknown> = {}) {
  const element = await mount<MhCornerButton>('mh-corner-button', { t: nl, items: itemsOf(ask), ...props });
  const gone = record<{ go: CornerGo }>(element, 'corner-go');
  const button = inside<HTMLButtonElement>(element, '.button');
  const open = async () => { button.click(); await settle(element); };
  const rows = () => [...element.shadowRoot!.querySelectorAll<HTMLButtonElement>('.item')];
  return { element, button, gone, open, rows, menu: () => inside(element, '#menu'), names: () => rows().map((row) => row.textContent!.trim()), focus: () => element.shadowRoot!.activeElement };
}
const css = (MhCornerButton.styles as unknown as unknown[]).flat(Infinity).map((sheet) => (sheet as { cssText: string }).cssText).join('\n');
/** What one selector is given, over all its rules. */
const ruleOf = (selector: string): string => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)]
  .filter(([, selectors]) => selectors!.split(',').some((one) => one.replace(/\s+/g, ' ').trim() === selector)).map(([, , body]) => body!.replace(/\s+/g, ' ').trim()).join(' ');

test('a real button that says where it leads to, and with an alarm that there is one', async () => {
  const s = await setup();
  const said = () => [s.button.getAttribute('aria-label'), s.button.getAttribute('aria-expanded')];
  expect([s.button.tagName, s.button.type, said()]).toEqual(['BUTTON', 'button', ['Naar andere dashboards en instellingen', 'false']]);
  expect(s.element.shadowRoot!.getElementById(s.button.getAttribute('aria-controls')!)).toBe(s.menu());
  expect([s.menu().hidden, s.rows()]).toEqual([true, []]);
  s.element.alarm = true;
  await settle(s.element);
  expect(said()).toEqual(['Naar andere dashboards en instellingen, er is een alarm', 'false']);
  s.element.t = createTranslate('en');
  await settle(s.element);
  expect(said()).toEqual(['To other dashboards and settings, there is an alarm', 'false']);
  await s.open();
  expect(said()).toEqual(['Close the menu', 'true']);
  expect(s.menu().hidden).toBe(false);
});

test('it is as large as its token, on a ground, with a ring and letters no theme can change, and own CSS has no name for any of it', async () => {
  expect(rustigExpressive.system['corner-button-size']).toBe('56px');
  const button = ruleOf('.button');
  for (const part of ['width: var(--corner-button-size)', 'height: var(--corner-button-size)', 'background: var(--corner-button-bg)', 'color: var(--corner-button-fg)', 'var(--corner-button-ring)']) expect(button).toContain(part);
  expect(ruleOf('.menu')).toMatch(/background: var\(--corner-button-bg\).*color: var\(--corner-button-fg\)/);
  expect(css).toContain('font-family: var(--font-family-control, inherit)');
  // the ring of the focus too: the colour of the theme could be the one under it
  expect(ruleOf(':host')).toContain('--focus-color: var(--corner-button-ring)');
  for (const kiosk of [false, true]) {
    const s = await setup({ kiosk }, { alarm: true });
    await s.open();
    const all = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((one) => [one, ...(one.shadowRoot ? all(one.shadowRoot) : [])]);
    const pieces = all(s.element.shadowRoot!);
    expect(pieces.length).toBeGreaterThan(20);
    expect(pieces.filter((piece) => piece.hasAttribute('part') || piece.hasAttribute('exportparts') || piece.hasAttribute('style'))).toEqual([]);
  }
});

test('no theme makes a word or an icon of it too small to read, or a choice see-through', async () => {
  // whatever a piece in it goes by, the lock too: what it is worth here is a value that is the dashboard's
  const own = new Map([...ruleOf(':host').matchAll(/--([\w-]+): var\(--([\w-]+)\)/g)].map(([, name, value]) => [name!, value!]));
  const sheets = [css, ...[MhKioskLock.styles].flat(3).map(String)].join('\n');
  const used = new Set([...sheets.matchAll(/(?:font-size|line-height|--icon-size): var\(--([\w-]+)\)|\{ opacity: var\(--(state-stale)\)/g)].map(([, name, see]) => name ?? see!));
  // the lock in a bar at the side has letters of its own
  for (const name of ['type-label-s-size', 'type-label-s-line']) expect(used.delete(name)).toBe(true);
  expect([...used].sort()).toEqual(['icon-l', 'state-stale', 'type-body-l-line', 'type-body-l-size', 'type-label-m-line', 'type-label-m-size']);
  const worth = [...used].map((name) => own.get(name) ?? name);
  expect(worth.filter((name) => entryOf(name)!.kind.kind !== 'fixed')).toEqual([]);
});

test('the menu shows what it is given and nothing else, in that order, with a tick at the open dashboard', async () => {
  const s = await setup();
  await s.open();
  expect(s.menu().textContent!.replace(/\s+/g, '')).toBe('DashboardsOverzichtNachtpaneelKamersThemaInstellingenBewerken');
  expect(s.names()).toEqual(['Overzicht', 'Nachtpaneel', 'Kamers', 'Thema', 'Instellingen', 'Bewerken']);
  expect(s.rows().map((row) => row.getAttribute('aria-current'))).toEqual([null, 'page', null, null, null, null]);
  expect(s.rows().map((row) => [...row.querySelectorAll('mh-icon')].map((icon) => icon.getAttribute('name')))).toEqual([['dashboard'], ['dashboard', 'check'], ['meeting_room'], ['palette'], ['settings'], ['edit']]);
  // the line stands between the two, and the dashboards are said to be that
  const group = inside(s.element, '[role="group"]');
  expect(s.element.shadowRoot!.getElementById(group.getAttribute('aria-labelledby')!)!.textContent).toBe('Dashboards');
  expect(group.querySelectorAll('.item')).toHaveLength(3);
  expect(group.nextElementSibling!.tagName).toBe('HR');
  // on a phone, or without the right to arrange, there is no Bewerken
  s.element.items = itemsOf({ phone: true, rooms: false });
  await settle(s.element);
  expect(s.names()).toEqual(['Overzicht', 'Nachtpaneel', 'Thema', 'Instellingen']);
});

test('the heading and the open dashboard have a colour of their own that is the same with every theme, and the open one lies on a rounded ground clear of the edges', () => {
  expect(ruleOf('.title')).toContain('color: var(--corner-menu-title)');
  const current = ruleOf('.item[aria-current]');
  for (const part of ['background: var(--corner-menu-current-bg)', 'color: var(--corner-menu-current-fg)']) expect(current).toContain(part);
  // a pointer over it tints that ground and does not take it away
  expect(ruleOf('.item[aria-current]:hover')).toContain('background: color-mix(in srgb, currentColor var(--state-hover), var(--corner-menu-current-bg))');
  expect(ruleOf('.item')).toMatch(/margin: 0 var\(--space-8\).*width: calc\(100% - 2 \* var\(--space-8\)\).*border-radius: var\(--corner-menu-current-round\)/);
  // see-through letters would be too faint on it
  expect(ruleOf('.unlisted[aria-current] > *')).toContain('opacity: 1');
});

test('a dashboard outside the bar is see-through and says so', async () => {
  const s = await setup({ boards: [board('home', 'Overzicht'), board('night', 'Nachtpaneel', { hidden: true })] });
  await s.open();
  const [home, night] = s.rows() as [HTMLButtonElement, HTMLButtonElement, ...HTMLButtonElement[]];
  expect([night.classList.contains('unlisted'), night.getAttribute('aria-label'), night.title, night.textContent!.trim()]).toEqual([true, 'Nachtpaneel, niet in de balk', 'Nachtpaneel, niet in de balk', 'Nachtpaneel']);
  expect([home.classList.contains('unlisted'), home.hasAttribute('aria-label')]).toEqual([false, false]);
  expect(ruleOf('.unlisted > *')).toContain('opacity: var(--state-stale)');
});

test('the cross, Escape, a tap beside it and going on with Tab close it', async () => {
  const s = await setup();
  const beside = document.createElement('button');
  document.body.append(beside);
  const isOpen = async () => { await settle(s.element); return [s.element.open, s.menu().hidden, s.button.getAttribute('aria-expanded')].join(); };
  const [OPEN, SHUT] = ['true,false,true', 'false,true,false'];
  await s.open();
  expect([await isOpen(), s.button.querySelector('mh-icon')!.getAttribute('name')]).toEqual([OPEN, 'close']);
  await s.open();
  expect([await isOpen(), s.button.querySelector('mh-icon')!.getAttribute('name')]).toEqual([SHUT, 'dashboard']);

  await s.open();
  s.rows()[2]!.focus();
  const outer = vi.fn();
  document.addEventListener('keydown', outer);
  const escape = key(s.rows()[2]!, 'Escape');
  expect([await isOpen(), s.focus() === s.button, escape.defaultPrevented, outer.mock.calls.length]).toEqual([SHUT, true, true, 0]);
  // with the menu closed the key is not for the button
  key(s.button, 'Escape');
  expect(outer).toHaveBeenCalledTimes(1);
  document.removeEventListener('keydown', outer);

  // over the widget lies something that takes the tap: the widget does not get it
  await s.open();
  inside<HTMLElement>(s.element, '.beside').click();
  expect([await isOpen(), s.focus() === s.button]).toEqual([SHUT, true]);
  // what lies over that, such as the bar of an alarm, closes the menu and does its own work
  await s.open();
  const pressed = vi.fn();
  beside.addEventListener('click', pressed);
  beside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
  beside.click();
  expect([await isOpen(), pressed.mock.calls.length]).toEqual([SHUT, 1]);

  await s.open();
  s.rows().at(-1)!.focus();
  expect(await isOpen()).toBe(OPEN);
  beside.focus();
  expect([await isOpen(), document.activeElement === beside]).toEqual([SHUT, true]);
  // into the frame of the widget: all the page sees of it is that its window lost the focus
  await s.open();
  s.rows().at(-1)!.focus();
  key(s.rows().at(-1)!, 'Tab');
  window.dispatchEvent(new Event('blur'));
  expect(await isOpen()).toBe(SHUT);
});

/** The frame of a widget that takes the focus: the page sees that it has it, and that its own window lost it, but not to what. */
function widgetFrame() {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const take = (ms = 500) => {
    const active = document.activeElement as HTMLElement | null;
    ((active?.shadowRoot?.activeElement ?? active) as HTMLElement | null)?.blur();
    frame.dispatchEvent = () => true;
    frame.focus();
    Reflect.deleteProperty(frame, 'dispatchEvent');
    expect(document.activeElement).toBe(frame);
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(ms);
  };
  return { frame, take };
}

test('a widget that takes the focus itself does not close the menu: the focus comes back to where it was', async () => {
  const s = await setup();
  const { frame, take } = widgetFrame();
  await s.open();
  take();
  await settle(s.element);
  expect([s.element.open, s.menu().hidden, s.focus() === s.button]).toEqual([true, false, true]);
  s.rows()[2]!.focus();
  take();
  expect([s.element.open, s.focus() === s.rows()[2]]).toEqual([true, true]);
  // one that never stops gets it in the end; the menu stays, for a finger
  for (let i = 0; i < 40; i += 1) take();
  await settle(s.element);
  expect([s.element.open, document.activeElement === frame]).toEqual([true, true]);
  s.rows()[0]!.click();
  expect(s.gone).toEqual([{ go: { board: 'home' } }]);
  // nothing is taken from a frame once the menu is closed
  await settle(s.element);
  take();
  expect([s.element.open, document.activeElement === frame]).toEqual([false, true]);
});

test('Tab closes the menu only when it leads out of it', async () => {
  const s = await setup();
  const { take } = widgetFrame();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  await s.open();
  // it went on to the next choice, and the widget took the focus from there
  key(s.button, 'Tab');
  s.rows()[0]!.focus();
  take();
  expect([s.element.open, s.focus() === s.rows()[0]]).toEqual([true, true]);
  // or it was a while ago
  key(s.rows()[0]!, 'Escape');
  await settle(s.element);
  await s.open();
  key(s.button, 'Tab');
  clock.mockReturnValue(3000);
  take();
  expect(s.element.open).toBe(true);
  // or another key came after it
  key(s.button, 'Tab');
  key(s.button, 'a');
  window.dispatchEvent(new Event('blur'));
  expect(s.element.open).toBe(true);
  clock.mockRestore();
});

test('a window that loses the focus to another program keeps the menu, and what has the focus in it', async () => {
  const s = await setup();
  await s.open();
  s.rows()[1]!.focus();
  const focus = vi.spyOn(s.rows()[1]!, 'focus');
  window.dispatchEvent(new Event('blur'));
  vi.advanceTimersByTime(2000);
  await settle(s.element);
  expect([s.element.open, s.focus() === s.rows()[1], focus.mock.calls.length]).toEqual([true, true, 0]);
});

test('a tap in the menu that is on no button keeps it open, and the focus in it', async () => {
  const s = await setup();
  await s.open();
  expect(s.menu().tabIndex).toBe(-1);
  s.menu().focus();
  s.menu().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
  inside<HTMLElement>(s.element, '.title').click();
  await settle(s.element);
  expect([s.element.open, s.gone]).toEqual([true, []]);
});

test('the arrow keys, Home and End go along the choices, the lock too', async () => {
  const s = await setup();
  await s.open();
  expect(s.focus()).toBe(s.button);
  const press = (name: string): string => {
    const event = key(s.focus()!, name);
    expect([name, event.defaultPrevented]).toEqual([name, true]);
    return s.focus()!.textContent!.trim();
  };
  expect(['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'End', 'Home'].map(press)).toEqual(['Overzicht', 'Nachtpaneel', 'Overzicht', 'Bewerken', 'Overzicht', 'Bewerken', 'Overzicht']);
  // each is a stop of its own with Tab
  expect(s.rows().filter((row) => row.tabIndex !== 0)).toEqual([]);
  s.button.focus();
  expect(press('ArrowUp')).toBe('Bewerken');
  // with the menu closed they are not for the button
  key(s.button, 'Escape');
  await settle(s.element);
  expect(key(s.button, 'ArrowDown').defaultPrevented).toBe(false);

  document.body.replaceChildren();
  const kiosk = await setup({ kiosk: true });
  await kiosk.open();
  const lock = inside(kiosk.element, 'mh-kiosk-lock');
  const inner = inside<HTMLButtonElement>(lock, 'button');
  key(kiosk.button, 'End');
  expect(lock.shadowRoot!.activeElement).toBe(inner);
  key(inner, 'ArrowUp');
  expect(kiosk.focus()!.textContent!.trim()).toBe('Kamers');
});

test('each choice says where it leads to, once, with the menu closed and the focus on the button', async () => {
  const s = await setup();
  const seen: unknown[] = [];
  s.element.addEventListener('corner-go', (event) => seen.push([(event as CustomEvent).detail, s.element.open, s.focus() === s.button, event.bubbles, event.composed]));
  const wanted: CornerGo[] = [{ board: 'home' }, { board: 'night' }, 'rooms', 'theme', 'settings', 'edit'];
  for (let i = 0; i < wanted.length; i += 1) {
    await s.open();
    s.rows()[i]!.focus();
    s.rows()[i]!.click();
    await settle(s.element);
    expect([s.menu().hidden, s.rows()]).toEqual([true, []]);
  }
  expect(seen).toEqual(wanted.map((go) => [{ go }, false, true, true, true]));
});

test('in kiosk mode the lock stands last: a tap says how, held five seconds it asks', async () => {
  const s = await setup({ kiosk: true });
  const [held, hint] = [record(s.element, 'kiosk-held'), record(s.element, 'kiosk-hint')];
  await s.open();
  expect(s.names()).toEqual(['Overzicht', 'Nachtpaneel', 'Kamers']);
  const lock = inside(s.element, 'mh-kiosk-lock');
  expect([lock.getAttribute('bar'), lock.previousElementSibling!.tagName, lock.nextElementSibling]).toEqual(['menu', 'HR', null]);
  const button = inside<HTMLButtonElement>(lock, 'button');
  expect([button.getAttribute('aria-label'), button.textContent!.trim(), button.hasAttribute('part')]).toEqual(['Kioskstand uitzetten', 'Kioskstand uitzetten', false]);
  const pointer = (type: string) => button.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, bubbles: true, composed: true, cancelable: true }));
  const click = () => button.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, composed: true, cancelable: true }));
  pointer('pointerdown');
  vi.advanceTimersByTime(300);
  pointer('pointerup');
  click();
  expect([held.length, hint.length, s.element.open]).toEqual([0, 1, true]);
  button.focus();
  pointer('pointerdown');
  vi.advanceTimersByTime(KIOSK_HOLD_MS - 1);
  expect(held.length).toBe(0);
  let focused: Element | null = null;
  s.element.addEventListener('kiosk-held', () => { focused = s.focus(); });
  vi.advanceTimersByTime(1);
  // the question that follows brings the focus back to something that is still there
  expect([held.length, hint.length, s.element.open, focused === s.button, s.gone]).toEqual([1, 1, false, true, []]);
  await settle(s.element);
  expect(s.element.shadowRoot!.querySelector('mh-kiosk-lock')).toBeNull();
});

test('a widget that takes the focus does not break off the hold of the lock', async () => {
  const s = await setup({ kiosk: true });
  const { take } = widgetFrame();
  const held = record(s.element, 'kiosk-held');
  await s.open();
  const button = inside<HTMLButtonElement>(inside(s.element, 'mh-kiosk-lock'), 'button');
  button.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, isPrimary: true, button: 0, bubbles: true, composed: true, cancelable: true }));
  vi.advanceTimersByTime(KIOSK_HOLD_MS / 2);
  take();
  await settle(s.element);
  expect([held.length, s.element.open]).toEqual([0, true]);
  vi.advanceTimersByTime(KIOSK_HOLD_MS / 2);
  expect([held.length, s.element.open]).toEqual([1, false]);
});

test('the menu opens away from its corner, scrolls where it does not fit, and each choice has room for a finger', async () => {
  const s = await setup();
  expect(s.element.getAttribute('corner')).toBe('br');
  for (const corner of ['br', 'bl', 'tr', 'tl'] as const) {
    s.element.corner = corner;
    await settle(s.element);
    expect(s.element.getAttribute('corner')).toBe(corner);
  }
  expect(ruleOf('.place')).toMatch(/position: fixed.*z-index: var\(--layer-nav-bar\)/);
  const at = (corner: string, piece: string) => ruleOf(`:host([corner='${corner}']) ${piece}`);
  const edge = (side: string) => `${side}: max(var(--corner-button-gap), env(safe-area-inset-${side}))`;
  for (const [corner, down, side] of [['br', 'bottom', 'right'], ['bl', 'bottom', 'left'], ['tr', 'top', 'right'], ['tl', 'top', 'left']] as const) {
    expect(at(corner, '.place')).toContain(edge(down));
    expect(at(corner, '.place')).toContain(edge(side));
    // from the button to the middle of the screen
    expect(at(corner, '.menu')).toMatch(new RegExp(`(^|[ ;])${down}: calc\\(100% \\+`));
    expect(at(corner, '.menu')).toMatch(new RegExp(`(^|[ ;])${side}: 0`));
  }
  // what takes the tap beside it lies under the bar of an alarm, which comes later on the page; the open menu lies over that bar
  expect(ruleOf('.beside')).toMatch(/position: fixed; inset: 0; z-index: var\(--layer-nav-bar\);/);
  expect(ruleOf(':host([open]) .place')).toContain('z-index: calc(var(--layer-nav-bar) + 1)');
  const menu = ruleOf('.menu');
  expect(menu).toMatch(/max-height: calc\(100dvh - .*var\(--corner-button-size\)/);
  expect(menu).toContain('overflow: auto');
  expect(menu).toMatch(/width: min\(var\(--corner-menu-width\), calc\(100vw/);
  expect(ruleOf('.item')).toContain('min-height: var(--target-min)');
  // with less motion the menu is there at once: that is what the shared sheet takes care of
  expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ transition: none !important; animation: none !important; \}/);
});

test('the dot of an alarm is on the button, with the menu open too', async () => {
  const s = await setup({}, { alarm: true });
  const dot = () => s.button.querySelector('.dot');
  expect(dot()).not.toBeNull();
  await s.open();
  expect(dot()).not.toBeNull();
  s.element.alarm = false;
  await settle(s.element);
  expect(dot()).toBeNull();
  expect(ruleOf('.dot')).toMatch(/width: var\(--full-alarm-dot-size\).*background: var\(--full-alarm-dot\)/);
});

test('it says how large it is and how far from the edge, and takes the focus', async () => {
  const s = await setup();
  s.element.style.setProperty('--corner-button-size', '56px');
  s.element.style.setProperty('--corner-button-gap', '16px');
  expect(s.element.box()).toEqual({ size: 56, gap: 16 });
  s.element.removeAttribute('style');
  // without the tokens it is nothing, not no number
  expect(s.element.box()).toEqual({ size: 0, gap: 0 });
  // whoever comes from a key in the frame of the widget has to see where the focus went: this page knows nothing of that key
  const focus = vi.spyOn(s.button, 'focus');
  s.element.focusButton();
  expect([s.focus() === s.button, focus.mock.calls]).toEqual([true, [[{ focusVisible: true }]]]);
  await s.open();
  expect(focus.mock.calls.slice(1)).toEqual([[]]);
});

test('thirty dashboards and a long name are all there in full, and one that is not on the page any more holds nothing', async () => {
  const long = 'Een heel lang dashboard met de naam van elke kamer op de bovenverdieping en de zolder';
  const boards = Array.from({ length: 30 }, (_, i) => board(`b${i}`, i === 7 ? long : `Dashboard ${i + 1}`));
  const s = await setup({ boards, active: 'b7' });
  await s.open();
  expect(s.rows()).toHaveLength(34);
  expect(s.rows()[7]!.textContent!.trim()).toBe(long);
  expect(ruleOf('.name')).toContain('overflow-wrap: anywhere');
  s.element.remove();
  expect(s.element.open).toBe(false);
  document.body.append(s.element);
  await settle(s.element);
  expect(s.menu().hidden).toBe(true);
});

test('as long as it is there a finger in the widget that goes sideways or down does not take the browser to another page', async () => {
  const root = document.documentElement.style;
  const lone = document.createElement('mh-corner-button');
  document.body.append(lone);
  expect(root.getPropertyValue('overscroll-behavior')).toBe('none');
  lone.remove();
  expect(root.getPropertyValue('overscroll-behavior')).toBe('');
});
