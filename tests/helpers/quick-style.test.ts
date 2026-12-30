// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest';
import { busyFor } from './busy-for';

// The quick way of these tests to set a value on an element, beside the way of the page itself.

const holder = (): CSSStyleDeclaration => {
  let style: object = document.createElement('div').style;
  while (!Object.hasOwn(style, 'setProperty')) style = Object.getPrototypeOf(style) as object;
  return style as CSSStyleDeclaration;
};
const { setProperty: slow } = holder();
await import('./quick-style');
const { setProperty: quick } = holder();

type Act = (el: HTMLElement, set: (name: string, value: string | null, priority?: string) => void) => void;
/** What an element is after some acts, with the one way and with the other. */
function both(...acts: Act[]) {
  return [slow, quick].map((way) => {
    const el = document.body.appendChild(document.createElement('div'));
    const steps = acts.map((act) => {
      act(el, (name, value, priority) => way.call(el.style, name, value, priority));
      return el.getAttribute('style');
    });
    const values = Array.from({ length: el.style.length }, (_, at) => el.style.item(at)).map((name) => [name, el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]);
    const answer = { steps, values, text: el.style.cssText, html: el.outerHTML };
    el.remove();
    return answer;
  });
}

test('the way of the page itself was replaced', () => { expect(quick).not.toBe(slow); });

test.each<[string, Act[]]>([
  ['values of our own, one after another', [(_, set) => set('--a', '1px'), (_, set) => set('--b', ' var( --a ) '), (_, set) => set('--c', 'a; b')]],
  ['a value that is there, the same and another', [(_, set) => { set('--a', '1'); set('--b', '2'); }, (_, set) => set('--a', '1'), (_, set) => set('--a', ' 1 '), (_, set) => set('--a', '3')]],
  ['one that is taken away and comes back', [(_, set) => { set('--a', '1'); set('--b', '2'); set('--c', '3'); }, (el) => el.style.removeProperty('--a'), (_, set) => set('--a', '1'), (_, set) => set('--b', ''), (_, set) => set('--b', '4')]],
  ['nothing', [(_, set) => set('--a', ''), (_, set) => set('--a', '1'), (_, set) => set('--a', null), (_, set) => set('--a', '  ')]],
  ['one that is important', [(_, set) => set('--a', '1', 'important'), (_, set) => set('--b', '1'), (_, set) => set('--a', '1'), (_, set) => set('--c', '1', 'nonsense'), (_, set) => set('--d', '1', '')]],
  ['beside values of the page', [(_, set) => set('--a', '1'), (_, set) => set('margin', '1px 2px'), (_, set) => set('--b', '2'), (el) => { el.style.color = 'red'; }, (_, set) => set('--c', '3'), (el) => { el.style.removeProperty('margin-top'); }, (_, set) => set('--d', '4')]],
  ['a value of the page after some of our own', [(_, set) => { set('--a', '1'); set('--b', '2'); }, (_, set) => set('margin', '1px 2px'), (el) => el.style.removeProperty('margin-top'), (_, set) => set('--c', '3')]],
  ['behind a text that somebody else gave', [(el) => el.setAttribute('style', 'color:red;--z:1'), (_, set) => set('--a', '1'), (el) => el.setAttribute('style', '--y:2'), (_, set) => set('--a', '1'), (el) => el.removeAttribute('style'), (_, set) => set('--a', '1'), (_, set) => set('--b', '1'), (el) => { el.style.cssText = '--x: 1; margin: 0'; }, (_, set) => set('--c', '1')]],
])('the outcome is the same: %s', (_, acts) => {
  const [as, now] = both(...acts);
  expect(now).toEqual(as);
});

test('hundreds of values in any order', () => {
  let seed = 7;
  const next = (below: number): number => { seed = (seed * 48_271) % 2_147_483_647; return seed % below; };
  const names = [...Array.from({ length: 60 }, (_, at) => `--t-${at}`), 'color', 'margin', 'margin-left', 'border-width', 'width', 'display'];
  const values: Record<string, string> = { color: 'red', margin: '1px', 'margin-left': '4px', 'border-width': '2px', width: '10px', display: 'none' };
  for (let round = 0; round < 40; round += 1) {
    // half of the rounds with values of our own alone, as a theme has them
    const most = round % 2 ? 60 : names.length;
    const acts = Array.from({ length: 60 }, (): Act => {
      const name = names[next(most)]!;
      const value = values[name] ?? `${next(3)}px`;
      return next(8) === 0 ? (el) => { el.style.removeProperty(name); } : (_, set) => set(name, value);
    });
    const [as, now] = both(...acts);
    expect(now).toEqual(as);
  }
});

test('who watches the attribute hears of every value that changed', async () => {
  const el = document.body.appendChild(document.createElement('div'));
  const heard = vi.fn();
  const watcher = new MutationObserver((changes) => { heard(changes.length); });
  watcher.observe(el, { attributes: true, attributeFilter: ['style'] });
  for (const name of ['--a', '--b', '--c']) el.style.setProperty(name, '1');
  await vi.waitFor(() => { expect(heard.mock.calls).toEqual([[3]]); });
  watcher.disconnect();
});

test('a theme of eight hundred values is there in no time', () => {
  const theme = (): void => { const el = document.createElement('div'); for (let at = 0; at < 800; at += 1) el.style.setProperty(`--t-${at}`, `${at}px`); };
  expect(busyFor(theme, 50)).toBeLessThan(50);
});
