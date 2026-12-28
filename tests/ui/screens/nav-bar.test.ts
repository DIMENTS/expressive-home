// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/screens/nav-bar';
import type { MhNavBar } from '../../../src/ui/screens/nav-bar';
import type { RailBoard } from '../../../src/ui/screens/rail';
import type { MhMenu } from '../../../src/ui/parts/menu';
import { mount, record, settle } from '../../helpers/mount';
import { ROOMS_ID } from '../../../src/layout/types';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

const boards = (...names: string[]): RailBoard[] => names.map((name, i) => ({ id: `d-${i}`, name, icon: 'dashboard', badge: i === 0 }));
const bar = (props: Record<string, unknown> = {}) => mount<MhNavBar>('mh-nav-bar', { boards: boards('Overzicht', 'Buiten'), activeBoard: 'd-0', panel: 'none', ...props });
const buttons = (host: MhNavBar) => [...host.shadowRoot!.querySelectorAll<HTMLElement>('nav button')];
const named = (host: MhNavBar, name: string) => buttons(host).find((b) => b.textContent!.trim() === name)!;
const menu = (host: MhNavBar) => host.shadowRoot!.querySelector('mh-menu') as MhMenu;

test('the dashboards are in the bar, the open one marked, and "Meer" is last', async () => {
  const host = await bar({ activeBoard: 'd-1' });
  expect(buttons(host).map((b) => [b.textContent!.trim(), b.getAttribute('aria-current')])).toEqual([['Overzicht', 'false'], ['Buiten', 'page'], ['Meer', null]]);
  expect(named(host, 'Buiten').querySelector('mh-icon')!.hasAttribute('filled')).toBe(true);
  const moves = record<{ to: string }>(host, 'navigate');
  named(host, 'Overzicht').click();
  expect(moves).toEqual([{ to: 'board:d-0' }]);
  // nothing new on the hub is reported here: it asks for arranging
  expect(host.shadowRoot!.querySelector('.badge')).toBeNull();
});

test('"Meer" opens a menu with the theme and the settings', async () => {
  const host = await bar();
  const more = named(host, 'Meer');
  expect([more.getAttribute('aria-haspopup'), more.getAttribute('aria-expanded'), menu(host).open]).toEqual(['menu', 'false', false]);
  more.click();
  await settle(host);
  expect([more.getAttribute('aria-expanded'), menu(host).open]).toEqual(['true', true]);
  expect(menu(host).groups.flatMap((g) => (g.kind === 'items' ? g.items.map((i) => i.label) : []))).toEqual(['Thema', 'Instellingen']);
  const moves = record<{ to: string }>(host, 'navigate');
  menu(host).dispatchEvent(new CustomEvent('select', { detail: { group: 'more', id: 'settings' }, bubbles: true, composed: true }));
  await settle(host);
  expect([moves, menu(host).open]).toEqual([[{ to: 'settings' }], false]);
  more.click();
  await settle(host);
  more.click();
  await settle(host);
  expect(menu(host).open).toBe(false);
});

test('closing the menu gives the focus back to "Meer"', async () => {
  const host = await bar();
  named(host, 'Meer').click();
  await settle(host);
  menu(host).dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  await settle(host);
  expect([menu(host).open, host.shadowRoot!.activeElement]).toEqual([false, named(host, 'Meer')]);
});

test('many dashboards scroll beside "Meer", and the open one is brought into view', async () => {
  const seen: string[] = [];
  const into = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) { seen.push(this.textContent!.trim()); });
  const host = await bar({ boards: boards('A', 'B', 'C', 'D', 'E', 'F', 'G'), activeBoard: 'd-6' });
  expect(host.shadowRoot!.querySelectorAll('.boards button')).toHaveLength(7);
  expect(named(host, 'Meer').closest('.boards')).toBeNull();
  expect(seen).toEqual(['G']);
  host.activeBoard = 'd-1';
  await settle(host);
  expect(seen).toEqual(['G', 'B']);
  host.panel = 'theme';
  await settle(host);
  expect(into).toHaveBeenCalledTimes(2);
});

test('the page keeps room at its foot for the bar, as high as the bar is measured, as long as it is there', async () => {
  const observers: { callback: ResizeObserverCallback; targets: Set<Element> }[] = [];
  class FakeResizeObserver {
    private entry: { callback: ResizeObserverCallback; targets: Set<Element> };
    constructor(callback: ResizeObserverCallback) { this.entry = { callback, targets: new Set() }; observers.push(this.entry); }
    observe(target: Element) { this.entry.targets.add(target); }
    unobserve(target: Element) { this.entry.targets.delete(target); }
    disconnect() { this.entry.targets.clear(); }
  }
  let height = 72;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: this.localName === 'nav' ? height : 0, toJSON: () => ({}) } as DOMRect;
  });
  /** The bar has another height: the observers that watch it hear so. */
  const resize = (target: Element, to: number) => {
    height = to;
    for (const o of observers) if (o.targets.has(target)) o.callback([{ target } as unknown as ResizeObserverEntry], {} as ResizeObserver);
  };
  const original = globalThis.ResizeObserver;
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  const root = document.documentElement.style;
  // the room a bar at the top of the page keeps
  root.setProperty('scroll-padding-top', '80px');
  try {
    const host = await bar();
    const nav = host.shadowRoot!.querySelector('nav')!;
    const room = () => root.getPropertyValue('scroll-padding-bottom');
    expect(room()).toBe('calc(72px + var(--space-24))');
    // the edge of a phone without a button, or own CSS, makes it higher
    resize(nav, 106);
    expect(room()).toBe('calc(106px + var(--space-24))');
    // not drawn: no room
    resize(nav, 0);
    expect(room()).toBe('');
    resize(nav, 72);
    expect(room()).toBe('calc(72px + var(--space-24))');
    // gone, as on a wider screen: the room goes too, and the room at the top stays
    host.remove();
    expect([room(), root.getPropertyValue('scroll-padding-top')]).toEqual(['', '80px']);
    // a bar that went is no longer heard
    resize(nav, 90);
    expect(room()).toBe('');
  } finally {
    globalThis.ResizeObserver = original;
    root.removeProperty('scroll-padding-top');
    root.removeProperty('scroll-padding-bottom');
  }
});

test('a bar that goes after another came leaves the room of the new one', async () => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: this.localName === 'nav' ? 72 : 0, toJSON: () => ({}) } as DOMRect;
  });
  const old = await bar();
  await bar();
  old.remove();
  expect(document.documentElement.style.getPropertyValue('scroll-padding-bottom')).toBe('calc(72px + var(--space-24))');
  document.body.replaceChildren();
  expect(document.documentElement.style.getPropertyValue('scroll-padding-bottom')).toBe('');
});

test('one dashboard is a bar too, and while a panel is open "Meer" is marked', async () => {
  const host = await bar({ boards: boards('Overzicht'), panel: 'theme' });
  expect(buttons(host).map((b) => b.textContent!.trim())).toEqual(['Overzicht', 'Meer']);
  expect(named(host, 'Meer').classList.contains('active')).toBe(true);
});

test('a long name stays inside its button, with the whole name at hand', async () => {
  const name = 'x'.repeat(60);
  const host = await bar({ boards: boards(name) });
  const button = named(host, name);
  expect([button.getAttribute('title'), button.querySelector('.name')!.textContent]).toEqual([name, name]);
});

test('"Meer" has "Tegels breder of smaller" first, only where tiles can be made wider or narrower', async () => {
  const labels = (host: MhNavBar) => menu(host).groups.flatMap((g) => (g.kind === 'items' ? g.items.map((i) => i.label) : []));
  const host = await bar({ canSize: true });
  expect(labels(host)).toEqual(['Tegels breder of smaller', 'Thema', 'Instellingen']);
  const asked = record(host, 'start-sizing');
  menu(host).dispatchEvent(new CustomEvent('select', { detail: { group: 'more', id: 'sizing' }, bubbles: true, composed: true }));
  await settle(host);
  expect([asked.length, menu(host).open]).toEqual([1, false]);
  host.canSize = false;
  await settle(host);
  expect(labels(host)).toEqual(['Thema', 'Instellingen']);
});

test('in kiosk mode the lock stands at the end of the bar; "Meer" only stays for the rooms that do not fit', async () => {
  const host = await bar({ kiosk: true });
  expect(buttons(host).map((b) => b.textContent!.trim())).toEqual(['Overzicht', 'Buiten']);
  const lock = host.shadowRoot!.querySelector('mh-kiosk-lock')!;
  expect([lock.getAttribute('exportparts'), lock.getAttribute('bar')]).toEqual(['kiosk-lock', 'nav']);
  const rooms = await bar({ kiosk: true, boards: [...boards('Overzicht', 'Buiten'), { id: ROOMS_ID, name: 'Kamers', icon: 'meeting_room', badge: false }] });
  rooms.tight = true;
  await settle(rooms);
  expect(buttons(rooms).map((b) => b.textContent!.trim())).toEqual(['Overzicht', 'Buiten', 'Meer']);
  expect(menu(rooms).groups.flatMap((g) => (g.kind === 'items' ? g.items.map((i) => i.label) : []))).toEqual(['Kamers']);
});
