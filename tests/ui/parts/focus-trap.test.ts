// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import '../../helpers/shadow-focus';
import { deepActiveElement, focusables, trapFocus, wayBack } from '../../../src/ui/parts/focus-trap';
import { key } from '../../helpers/mount';

let stop: (() => void) | null = null;
afterEach(() => { stop?.(); stop = null; document.body.replaceChildren(); });

// ----- where Tab goes -----

/** A trap around these buttons, each by its id. */
function trap(buttons: string): (id: string) => HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = buttons;
  document.body.append(host);
  stop = trapFocus(host, host);
  return (id) => host.querySelector<HTMLElement>(`#${id}`)!;
}
/** Where Tab goes from there: null when the trap leaves it to the browser. */
function tabFrom(from: HTMLElement, shiftKey = false): string | null {
  from.focus();
  expect(deepActiveElement()).toBe(from);
  return key(from, 'Tab', { shiftKey }).defaultPrevented ? deepActiveElement()!.id : null;
}

describe('a button that says it is off but keeps the focus', () => {
  test('is passed like any other, in both directions', () => {
    const at = trap('<button id="a">a</button><button id="off" aria-disabled="true">b</button><button id="c">c</button><button id="off2" aria-disabled="true">d</button><button id="e">e</button>');
    expect(['a', 'off', 'c', 'off2'].map((id) => tabFrom(at(id)))).toEqual([null, null, null, null]);
    expect(['e', 'off2', 'c', 'off'].map((id) => tabFrom(at(id), true))).toEqual([null, null, null, null]);
    expect([tabFrom(at('e')), tabFrom(at('a'), true)]).toEqual(['a', 'e']);
  });

  test('is where it turns around when it is the first or the last', () => {
    const at = trap('<button id="first" aria-disabled="true">a</button><button id="b">b</button><button id="last" aria-disabled="true">c</button>');
    expect([tabFrom(at('last')), tabFrom(at('first'), true), tabFrom(at('b')), tabFrom(at('b'), true)]).toEqual(['first', 'last', null, null]);
  });
});

test('what cannot have the focus is no stop', () => {
  const at = trap('<button id="a">a</button><button id="shut" disabled>b</button><button id="c">c</button><button id="roving" tabindex="-1">d</button><button id="gone" hidden>e</button>');
  expect(focusables(document.body).map(({ id }) => id)).toEqual(['a', 'c']);
  expect([tabFrom(at('c')), tabFrom(at('a'), true)]).toEqual(['a', 'c']);
});

// ----- where the focus goes when a window closes -----

/** An element with a button in its shadow, which can be told to take the focus when it is a place to go back to. */
function place(inside: ParentNode, takes: boolean): HTMLElement & { button: HTMLButtonElement; focusContent?: () => void } {
  const host = document.createElement('div');
  const button = document.createElement('button');
  host.attachShadow({ mode: 'open' }).append(button);
  inside.append(host);
  return Object.assign(host, { button, ...(takes ? { focusContent: () => { button.focus(); } } : {}) });
}

/** A window over the page: opened from what has the focus now. */
function openWindow(): { close: () => void; button: HTMLButtonElement } {
  const host = place(document.body, false);
  const close = trapFocus(host.shadowRoot!, host);
  host.button.focus();
  return { close, button: host.button };
}

/** A page with a section with a tile in it, each in the shadow of the one before. */
function page() {
  const board = place(document.body, true);
  const section = place(board.shadowRoot!, true);
  const tile = place(section.shadowRoot!, false);
  tile.button.focus();
  return { board, section, tile };
}

test('what opened a window has the focus back when it closes', () => {
  const { tile } = page();
  openWindow().close();
  expect(deepActiveElement()).toBe(tile.button);
});

test('when what opened it is gone, the focus goes to what that stood in, as near as there is', () => {
  const { board, section, tile } = page();
  const first = openWindow();
  tile.remove();
  first.close();
  expect(deepActiveElement()).toBe(section.button);
  const second = openWindow();
  section.hidden = true;
  section.button.remove();
  second.close();
  expect(deepActiveElement()).toBe(board.button);
});

test('a window closed under another hands on where to go back to, also when that is gone by then', () => {
  const { section, tile } = page();
  const under = openWindow();
  const over = openWindow();
  under.close();
  expect(deepActiveElement()).toBe(over.button);
  tile.remove();
  over.close();
  expect(deepActiveElement()).toBe(section.button);
});

test('what holds the window that closes too is no place to go back to: another window can be open in it', () => {
  const app = place(document.body, true);
  const panel = place(app.shadowRoot!, false);
  const asked = place(panel.shadowRoot!, false);
  asked.button.focus();
  const question = place(app.shadowRoot!, false);
  const close = trapFocus(question.shadowRoot!, question);
  question.button.focus();
  asked.remove();
  close();
  expect(deepActiveElement()).not.toBe(app.button);
});

test('a window that opens over another while nothing has the focus gives it to that one when it closes', () => {
  const { tile } = page();
  const under = place(document.body, true);
  const closeUnder = trapFocus(under.shadowRoot!, under);
  const asked = place(under.shadowRoot!, false);
  asked.button.focus();
  asked.remove();
  const over = openWindow();
  over.close();
  expect(deepActiveElement()).toBe(under.button);
  // closed by then as well, it goes back to where that one came from
  under.button.blur();
  const again = openWindow();
  closeUnder();
  again.close();
  expect(deepActiveElement()).toBe(tile.button);
});

test('what is gone from an open window gives the focus to that window, not to what holds both and puts it behind the window', () => {
  const app = place(document.body, true);
  const under = place(app.shadowRoot!, true);
  stop = trapFocus(under.shadowRoot!, under);
  const asked = document.createElement('button');
  under.append(asked);
  const back = wayBack(asked);
  asked.remove();
  back();
  expect(deepActiveElement()).toBe(under.button);
});
