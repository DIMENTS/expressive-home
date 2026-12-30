// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { entryOf } from '../../../src/theme/values/catalogue';
import type { FullAlarm } from '../../../src/ui/model/full-view';
import { MhButton } from '../../../src/ui/parts/button';
import { MhFullAlarm } from '../../../src/ui/parts/full-alarm';
import { inside, mount, record, settle } from '../../helpers/mount';

// What the dashboard draws of an alarm over a widget that fills the screen: a bar at the top and a line around everything.

const nl = createTranslate('nl');
const NOW = new Date(2026, 11, 21, 20, 8, 30);
const minutesAgo = (minutes: number): number => NOW.getTime() - minutes * 60_000;
const alarm = (id: string, more: Partial<FullAlarm> = {}): FullAlarm => ({ id: `${id}/alarm_smoke`, deviceId: id, device: `Rookmelder ${id}`, alarm: 'Rook', room: 'Keuken', since: minutesAgo(0), ...more });

let bottom = 0;
let sizes: (() => void)[] = [];
beforeEach(() => {
  [bottom, sizes] = [0, []];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly tell: () => void) {}
    observe(): void { sizes.push(this.tell); }
    disconnect(): void { sizes = sizes.filter((one) => one !== this.tell); }
  });
  // what stands at the top begins 14 from the edge
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return (this.classList.contains('top') && bottom > 0 ? new DOMRect(14, 14, 500, bottom - 14) : new DOMRect(14, 14, 0, 0));
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

async function setup(alarms: FullAlarm[] = [], props: Record<string, unknown> = {}, inner = '') {
  const element = document.createElement('mh-full-alarm') as MhFullAlarm;
  const heights = record<{ px: number }>(element, 'strip-height');
  Object.assign(element, { t: nl, alarms, now: NOW, ...props });
  element.innerHTML = inner;
  document.body.append(element);
  await settle(element);
  const give = async (next: Record<string, unknown>) => { Object.assign(element, next); await settle(element); };
  /** The screen reader gets a moment to see that there is something that can speak. */
  const later = async () => { vi.runAllTimers(); await settle(element); await settle(element); };
  const speaker = () => inside(element, '[role="alert"]');
  return {
    element, give, later, speaker, heights: () => heights.map(({ px }) => px), said: () => [...speaker().children].map((one) => one.textContent!.trim()),
    bar: () => element.shadowRoot!.querySelector('.bar'), ring: () => element.shadowRoot!.querySelector('.ring'),
    lines: () => [...element.shadowRoot!.querySelectorAll('.bar .text > *')].map((line) => line.textContent!.trim()),
  };
}
const css = (MhFullAlarm.styles as unknown as unknown[]).flat(Infinity).map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
const ruleOf = (selector: string): string => [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
  .filter(([, selectors]) => selectors!.split(',').some((one) => one.replace(/\s+/g, ' ').trim() === selector)).map(([, , body]) => body!.replace(/\s+/g, ' ').trim()).join(' ');

test('no theme makes a word, an icon or the button of it too small to see', () => {
  // whatever a piece in it goes by, the button too: what it is worth here is a value that is the dashboard's
  const own = new Map([...ruleOf('.bar').matchAll(/--([\w-]+): var\(--([\w-]+)\)/g)].map(([, name, value]) => [name!, value!]));
  const used = new Set(['button-height', ...[...css.matchAll(/(?:(?<![\w-])(?:font-size|line-height|width|height)|--icon-size): var\(--([\w-]+)\)/g)].map(([, name]) => name!)]);
  expect([...used].sort()).toEqual(['button-height', 'icon-button-size', 'icon-l', 'type-label-l-line', 'type-label-l-size', 'type-label-m-line', 'type-label-m-size']);
  // the letters of its button are those of a label
  expect([MhButton.styles].flat(3).map(String).join('')).toMatch(/font-size: var\(--type-label-l-size\); line-height: var\(--type-label-l-line\)/);
  const worth = [...used].map((name) => own.get(name) ?? name);
  expect(worth.filter((name) => entryOf(name)!.kind.kind !== 'fixed')).toEqual([]);
});

test('without an alarm and with nothing at the top it draws nothing and is no height', async () => {
  const s = await setup();
  await s.later();
  expect([s.bar(), s.ring(), s.said(), s.heights()]).toEqual([null, null, [], [0]]);
});

test('an alarm says what and where, of which device and since when, and leads to it', async () => {
  const s = await setup([alarm('keuken')]);
  const opened = record<{ id: string }>(s.element, 'open-device');
  expect(s.lines()).toEqual(['Rook in Keuken', 'Rookmelder keuken · nu']);
  expect([s.bar()!.getAttribute('role'), s.bar()!.getAttribute('aria-label')]).toEqual(['region', 'Actieve alarmen']);
  const view = s.bar()!.querySelector('mh-button')!;
  expect([view.textContent!.trim(), inside(view, 'button').getAttribute('aria-label')]).toEqual(['Bekijken', 'Rookmelder keuken bekijken']);
  expect(s.bar()!.querySelector('mh-icon')!.getAttribute('name')).toBe('warning');
  let composed = false;
  s.element.addEventListener('open-device', (event) => { composed = event.bubbles && event.composed; });
  view.click();
  expect([opened, composed]).toEqual([[{ id: 'keuken' }], true]);

  await s.give({ alarms: [alarm('keuken', { room: null })] });
  expect(s.lines()).toEqual(['Rook', 'Rookmelder keuken · nu']);
  await s.give({ t: createTranslate('en'), alarms: [alarm('keuken')] });
  expect(s.lines()).toEqual(['Rook in Keuken', 'Rookmelder keuken · now']);
});

test('after a minute it says since when, and only the device when nobody knows', async () => {
  const line = async (since: number | null) => {
    const s = await setup([alarm('keuken', { since })]);
    return s.lines()[1];
  };
  expect(await line(NOW.getTime() - 59_999)).toBe('Rookmelder keuken · nu');
  expect(await line(NOW.getTime() - 60_000)).toBe('Rookmelder keuken · sinds 20:07');
  expect(await line(minutesAgo(125))).toBe('Rookmelder keuken · sinds 18:03');
  // a clock that is a little behind that of the home
  expect(await line(minutesAgo(-2))).toBe('Rookmelder keuken · nu');
  // not of today: the time alone would say today
  expect(await line(minutesAgo(24 * 60))).toBe('Rookmelder keuken · sinds 20 december 20:08');
  expect(await line(null)).toBe('Rookmelder keuken');
});

test('of more alarms the newest stands there, with how many more there are', async () => {
  const s = await setup([alarm('zolder', { room: 'Zolder' }), alarm('keuken', { since: minutesAgo(3) }), alarm('hal', { since: null })]);
  expect(s.lines()[0]).toBe('Rook in Zolder');
  const more = s.bar()!.querySelector('.more')!;
  expect([...more.children].map((one) => [one.textContent!.trim(), one.getAttribute('aria-hidden'), one.classList.contains('unseen')])).toEqual([['+2', 'true', false], ['en nog 2 alarmen', null, true]]);
  await s.give({ alarms: [alarm('zolder'), alarm('keuken')] });
  expect(s.bar()!.querySelector('.more .unseen')!.textContent).toBe('en nog 1 alarm');
  await s.give({ alarms: [alarm('zolder')] });
  expect(s.bar()!.querySelector('.more')).toBeNull();
});

test('the line is around the whole screen, lets every tap through and is not read', async () => {
  const s = await setup([alarm('keuken')]);
  expect(s.ring()!.getAttribute('aria-hidden')).toBe('true');
  expect(ruleOf('.ring')).toMatch(/position: fixed; inset: 0; z-index: var\(--layer-nav-bar\);.*pointer-events: none;/);
  expect(ruleOf('.ring')).toContain('border: var(--full-alarm-ring-width) solid var(--full-alarm-bar-bg)');
  expect(ruleOf('.ring::after')).toContain('solid var(--full-alarm-ring)');
  // beside the bar the taps are for the widget
  expect([ruleOf('.top'), ruleOf('.bar')].map((rule) => /pointer-events: (\w+)/.exec(rule)?.[1])).toEqual(['none', 'auto']);
  expect(ruleOf('.bar')).toMatch(/background: var\(--full-alarm-bar-bg\); color: var\(--full-alarm-bar-fg\)/);
});

test('it beats calmly, never faster than once in two seconds, always red, and not at all with less motion', () => {
  const beat = /animation: beat calc\(([\d.]+) \* var\(--([\w-]+)\)\) var\(--easing-pulse\) infinite/.exec(ruleOf('.ring::after'))!;
  expect(Number(beat[1]) * Number.parseFloat(rustigExpressive.system[beat[2]!]!)).toBeGreaterThanOrEqual(2);
  // under what fades stands a line in a darker red, that does not
  expect(ruleOf('.ring')).not.toContain('animation');
  expect(css).toMatch(/@keyframes beat \{ 50% \{ opacity: 0; \} \}/);
  expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ transition: none !important; animation: none !important; \}/);
});

test('each alarm is said once: not again as time goes on, but one that comes to it is, and one that was gone and is back', async () => {
  const s = await setup([alarm('keuken')]);
  // what speaks is there first, and empty: something that comes in with its text already is not read everywhere
  expect(s.said()).toEqual([]);
  const speaker = s.speaker();
  await s.later();
  expect(s.said()).toEqual(['Rook in Keuken, Rookmelder keuken']);
  const first = s.speaker().firstElementChild;
  await s.give({ now: new Date(NOW.getTime() + 60_000), alarms: [alarm('keuken')] });
  await s.give({ alarms: [alarm('keuken', { device: 'Rookmelder boven' })] });
  expect([s.said(), s.speaker().firstElementChild === first]).toEqual([['Rook in Keuken, Rookmelder keuken'], true]);
  // only the new one: what is read is all that stands there
  await s.give({ alarms: [alarm('hal', { room: null }), alarm('zolder', { room: 'Zolder' }), alarm('keuken')] });
  expect(s.said()).toEqual(['Rook, Rookmelder hal', 'Rook in Zolder, Rookmelder zolder']);
  const kept = s.speaker().lastElementChild;
  await s.give({ alarms: [alarm('zolder'), alarm('keuken')] });
  expect([s.said(), s.speaker().lastElementChild === kept]).toEqual([['Rook in Zolder, Rookmelder zolder'], true]);
  await s.give({ alarms: [] });
  expect(s.said()).toEqual([]);
  await s.give({ alarms: [alarm('keuken')] });
  expect(s.said()).toEqual(['Rook in Keuken, Rookmelder keuken']);
  expect([s.speaker() === speaker, s.element.shadowRoot!.querySelectorAll('[role="alert"], [aria-live]').length]).toEqual([true, 1]);
});

test('it tells how far what stands at the top reaches, also what is put there, and again when that changes', async () => {
  const s = await setup([], {}, '<p slot="strip">Geen verbinding</p>');
  expect(s.heights()).toEqual([0]);
  const slot = inside<HTMLSlotElement>(s.element, '.top > slot[name="strip"]');
  expect(slot.nextElementSibling).toBeNull();
  bottom = 60;
  for (const tell of sizes) tell();
  expect(s.heights()).toEqual([0, 60]);
  await s.give({ alarms: [alarm('keuken')] });
  // the same height is nothing new
  expect(s.heights()).toEqual([0, 60]);
  bottom = 150.5;
  for (const tell of sizes) tell();
  expect(s.heights()).toEqual([0, 60, 150.5]);
  bottom = 0;
  await s.give({ alarms: [] });
  expect(s.heights()).toEqual([0, 60, 150.5, 0]);
  s.element.remove();
  expect(sizes).toEqual([]);
  // whoever hears it anew is told anew
  document.body.append(s.element);
  await settle(s.element);
  await settle(s.element);
  expect([s.heights(), sizes.length]).toEqual([[0, 60, 150.5, 0, 0], 1]);
});

test('it tells it again when the window changes, also where it only moves: the bar of a phone that comes or goes makes it no larger', async () => {
  bottom = 78;
  const s = await setup([alarm('keuken')]);
  expect(s.heights()).toEqual([78]);
  bottom = 125;
  window.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('resize'));
  expect(s.heights()).toEqual([78, 125]);
  s.element.remove();
  bottom = 78;
  window.dispatchEvent(new Event('resize'));
  expect(s.heights()).toEqual([78, 125]);
});

test('a browser that cannot follow a size measures once it stands there, and when something new does', async () => {
  vi.stubGlobal('ResizeObserver', undefined);
  bottom = 78;
  const s = await setup([alarm('keuken')]);
  expect(s.heights()).toEqual([78]);
  bottom = 140;
  inside(s.element, 'slot[name="strip"]').dispatchEvent(new Event('slotchange'));
  expect(s.heights()).toEqual([78, 140]);
});

test('it keeps clear of the edges of the screen and of the button in its corner', async () => {
  const s = await setup([alarm('keuken')], { corner: 'tr' });
  expect(s.element.getAttribute('corner')).toBe('tr');
  await s.give({ corner: null });
  expect(s.element.hasAttribute('corner')).toBe(false);
  const top = ruleOf('.top');
  expect(top).toContain('top: calc(env(safe-area-inset-top) + var(--full-alarm-ring-width) + var(--space-8))');
  for (const side of ['left', 'right']) {
    expect(top).toContain(`${side}: max(var(--full-alarm-ring-width) + var(--space-8), env(safe-area-inset-${side}))`);
    expect(ruleOf(`:host([corner='t${side[0]}']) .top`)).toBe(`${side}: calc(max(var(--corner-button-gap), env(safe-area-inset-${side})) + var(--corner-button-size) + var(--corner-button-gap));`);
  }
  // a long name takes a second line, and the button goes under it before the text is squeezed
  expect(ruleOf('.bar')).toContain('flex-wrap: wrap');
  expect(ruleOf('.text')).toMatch(/flex: 1 1 calc\(.*overflow-wrap: anywhere/);
});

test('own CSS has no name for any of it, and its letters are those of the app', async () => {
  const s = await setup([alarm('zolder'), alarm('keuken')]);
  await s.later();
  const all = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((one) => [one, ...(one.shadowRoot ? all(one.shadowRoot) : [])]);
  const pieces = all(s.element.shadowRoot!);
  expect(pieces.length).toBeGreaterThan(12);
  expect(pieces.filter((piece) => ['part', 'exportparts', 'style'].some((name) => piece.hasAttribute(name)))).toEqual([]);
  expect(css).toContain('font-family: var(--font-family-control, inherit)');
});
