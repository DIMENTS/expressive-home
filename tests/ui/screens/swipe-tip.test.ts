// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/screens/swipe-tip';
import { createTranslate } from '../../../src/i18n';
import type { MhSwipeTip } from '../../../src/ui/screens/swipe-tip';
import { deepText } from '../../helpers/deep';
import { inside, mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const button = (host: Element) => inside(host, 'mh-button').shadowRoot!.querySelector('button')!;

test('it says what a finger can do, with a button to have done with it, in both languages', async () => {
  const host = await mount<MhSwipeTip>('mh-swipe-tip');
  const note = inside(host, '[role="note"]');
  expect(note.querySelector('mh-icon')!.name).toBe('swipe');
  expect(deepText(host)).toMatch(/Veeg naar links of rechts voor een ander dashboard\.\s*Begrepen/);
  host.t = createTranslate('en');
  await settle(host);
  expect(deepText(host)).toMatch(/Swipe left or right for another dashboard\.\s*Got it/);
});

test('the button tells it once, also with the keyboard', async () => {
  const host = await mount<MhSwipeTip>('mh-swipe-tip');
  const done = record(document.body, 'swipe-tip-ok');
  // a button of the browser itself: Enter and the space bar are a click on it
  expect([button(host).localName, button(host).disabled, button(host).tabIndex]).toEqual(['button', false, 0]);
  button(host).click();
  expect(done).toHaveLength(1);
});

test('it is not read by itself: swiping is something else with a screen reader', async () => {
  const host = await mount<MhSwipeTip>('mh-swipe-tip');
  expect([...host.shadowRoot!.querySelectorAll('[aria-live], [role="status"], [role="alert"], output')]).toEqual([]);
  expect(document.activeElement).toBe(document.body);
});

test('the page ends as much later as it is high, and hears how high that is, also when it changes', async () => {
  const observers: { callback: ResizeObserverCallback; targets: Set<Element> }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private readonly entry: { callback: ResizeObserverCallback; targets: Set<Element> };
    constructor(callback: ResizeObserverCallback) { observers.push(this.entry = { callback, targets: new Set() }); }
    observe(target: Element) { this.entry.targets.add(target); }
    unobserve(target: Element) { this.entry.targets.delete(target); }
    disconnect() { this.entry.targets.clear(); }
  });
  let height = 70;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { height: this.getAttribute('role') === 'note' ? height : 0 } as DOMRect;
  });
  const heard = record<{ height: number }>(document.body, 'swipe-tip-height');
  const host = await mount<MhSwipeTip>('mh-swipe-tip');
  const note = inside(host, '[role="note"]');
  const resize = (to: number) => {
    height = to;
    for (const o of observers) if (o.targets.has(note)) o.callback([], {} as ResizeObserver);
  };
  expect([host.style.height, heard]).toEqual(['70px', [{ height: 70 }]]);
  // letters twice as large
  resize(118.5);
  expect([host.style.height, heard.at(-1)]).toEqual(['118.5px', { height: 118.5 }]);
  host.remove();
  resize(40);
  expect(heard).toHaveLength(2);
  // and once more when it comes back
  document.body.append(host);
  await settle(host);
  expect([host.style.height, heard.at(-1)]).toEqual(['40px', { height: 40 }]);
});
