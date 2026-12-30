// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { BY_HAND, setInert } from '../../src/ui/inert';
import { deepActiveElement } from '../../src/ui/parts/focus-trap';
import { MhOwnWidget } from '../../src/ui/tiles/own-widget';
import '../helpers/shadow-focus';

afterEach(() => { document.body.replaceChildren(); });

const button = (name: string, parent: ParentNode = document.body): HTMLButtonElement => {
  const element = document.createElement('button');
  element.id = name;
  parent.append(element);
  return element;
};
const focused = (): string => deepActiveElement()?.id ?? '';
const said = (element: Element): string => element.outerHTML;

test('a browser that knows inert is told only that, and told when it is over', () => {
  const element = button('box');
  const before = said(element);
  setInert(element, true);
  expect([element.inert, element.tabIndex, element.hasAttribute('aria-hidden'), element.className]).toEqual([true, 0, false, '']);
  setInert(element, false);
  expect([element.inert, said(element)]).toEqual([false, before]);
});

describe('a browser that does not know inert', () => {
  const known = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'inert')!;
  beforeEach(() => { Reflect.deleteProperty(HTMLElement.prototype, 'inert'); });
  afterEach(() => { Object.defineProperty(HTMLElement.prototype, 'inert', known); });

  /** Three buttons in a row, the one in the middle of which nothing is to be heard. */
  const row = () => {
    const [before, box, after] = [button('before'), button('box'), button('after')];
    setInert(box!, true);
    return { before: before!, box: box!, after: after! };
  };
  const tab = (from: Element, shiftKey = false) => from.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, composed: true }));

  test('Tab passes it by, a screen reader does not find it, and no finger or mouse reaches it', () => {
    const { box } = row();
    expect([box.getAttribute('tabindex'), box.getAttribute('aria-hidden'), box.classList.contains(BY_HAND)]).toEqual(['-1', 'true', true]);
  });

  test('the frame of an own widget lets a finger and a mouse through then', () => {
    expect([MhOwnWidget.styles].flat(3).map(String).join('')).toMatch(new RegExp(`iframe\\.${BY_HAND} \\{ pointer-events: none; \\}`));
  });

  test('when it is over exactly what was there is there again', () => {
    for (const markup of [{}, { tabindex: '0', 'aria-hidden': 'false', class: 'frame wide' }, { tabindex: '-1', class: '' }] as Record<string, string>[]) {
      const element = button('box');
      for (const [name, value] of Object.entries(markup)) element.setAttribute(name, value);
      const before = said(element);
      setInert(element, true);
      expect(said(element)).not.toBe(before);
      setInert(element, false);
      expect(said(element)).toBe(before);
      element.remove();
    }
  });

  test('a class it got in the meantime stays', () => {
    const { box } = row();
    box.classList.add('late');
    setInert(box, false);
    expect(box.className).toBe('late');
  });

  test('twice does nothing more', () => {
    const box = button('box');
    box.tabIndex = 0;
    const [before, listen] = [said(box), vi.spyOn(box, 'addEventListener')];
    setInert(box, true);
    const during = said(box);
    setInert(box, true);
    expect([said(box), listen.mock.calls.length]).toEqual([during, 1]);
    setInert(box, false);
    setInert(box, false);
    expect(said(box)).toBe(before);
    button('other').focus();
    box.focus();
    expect(focused()).toBe('box');
  });

  test('one that was never inert stays as it is', () => {
    const box = button('box');
    const before = said(box);
    setInert(box, false);
    expect(said(box)).toBe(before);
  });

  test('when it gets the focus all the same, that goes back to where it came from', () => {
    const { after, box } = row();
    after.focus();
    box.focus();
    expect(focused()).toBe('after');
  });

  test('when nothing had the focus, or what had it is gone, it goes to what comes next', () => {
    const { before, box } = row();
    box.focus();
    expect(focused()).toBe('after');
    before.focus();
    before.remove();
    box.focus();
    expect(focused()).toBe('after');
  });

  test('somebody who tabs is not sent back but on, so nobody stays caught in front of it', () => {
    const { before, box, after } = row();
    before.focus();
    tab(before);
    box.focus();
    expect(focused()).toBe('after');
    tab(after, true);
    box.focus();
    expect(focused()).toBe('before');
    // letting go can come before the focus does
    tab(before);
    before.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true, composed: true }));
    box.focus();
    expect(focused()).toBe('after');
  });

  test('a key of a while ago, or another one since, is no tabbing any more', () => {
    const { before, box } = row();
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    before.focus();
    tab(before);
    now.mockReturnValue(2000);
    box.focus();
    expect(focused()).toBe('before');
    tab(before);
    before.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, composed: true }));
    box.focus();
    expect(focused()).toBe('before');
    now.mockRestore();
  });

  test('with nothing after it the focus goes to nothing rather than staying in it', () => {
    const [before, box] = [button('before'), button('box')];
    setInert(box, true);
    before.focus();
    tab(before);
    box.focus();
    expect(focused()).toBe('');
  });

  test('beside others in the shadow of an element', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    const [inside, box] = [button('inside', root), button('box', root)];
    button('outside');
    setInert(box, true);
    inside.focus();
    box.focus();
    expect(focused()).toBe('inside');
    tab(inside);
    box.focus();
    expect(focused()).toBe('outside');
  });

  test('what has the focus when it begins loses it', () => {
    const box = button('box');
    box.focus();
    setInert(box, true);
    expect(focused()).toBe('');
  });

  test('a frame that takes the focus is told of by the window alone', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    const [before, frame] = [button('before'), document.createElement('iframe')];
    frame.id = 'frame';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    root.append(frame);
    setInert(frame, true);
    before.focus();
    // the page in the frame has the focus: the browser says so of the element, without an event there
    before.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
    frame.dispatchEvent = () => true;
    frame.focus();
    Reflect.deleteProperty(frame, 'dispatchEvent');
    expect(focused()).toBe('frame');
    window.dispatchEvent(new Event('blur'));
    await new Promise((done) => setTimeout(done));
    expect(focused()).toBe('before');
  });

  test('the window that loses the focus to another program changes nothing', async () => {
    const { after } = row();
    after.focus();
    window.dispatchEvent(new Event('blur'));
    await new Promise((done) => setTimeout(done));
    expect(focused()).toBe('after');
  });
});
