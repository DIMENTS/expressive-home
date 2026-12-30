// @vitest-environment happy-dom
import type { CSSResultGroup } from 'lit';
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/parts/fold-row';
import { MhFoldRow } from '../../../src/ui/parts/fold-row';
import { inside, mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const row = (props: Record<string, unknown> = {}) => mount<MhFoldRow>('mh-fold-row', { icon: 'meeting_room', heading: 'Woonkamer', sub: '7 apparaten', label: 'Kamer', ...props }, '<p id="what">erin</p>');
const text = (element: Element): string => (element.textContent ?? '').replace(/\s+/g, ' ').trim();
const cssOf = (styles: CSSResultGroup | undefined): string => [styles].flat(9).map((one) => (one as { cssText?: string }).cssText ?? '').join('\n').replace(/\s+/g, ' ');

test('one row of what a browser folds by itself: a real details, with what it is about, what is chosen and a line on it', async () => {
  const element = await row();
  const details = inside<HTMLDetailsElement>(element, 'details');
  const summary = inside(element, 'details > summary');
  expect(details.open).toBe(false);
  expect(text(summary)).toBe('Kamer: Woonkamer 7 apparaten');
  // what it is about stands above the row already: only who hears it gets it once more
  expect(text(inside(element, '.unseen'))).toBe('Kamer:');
  expect(summary.querySelector('mh-icon')!.getAttribute('name')).toBe('meeting_room');
  // the browser says whether it is open and hears the keys: nothing of that is made here
  for (const one of ['role', 'tabindex', 'aria-expanded']) expect(summary.hasAttribute(one), one).toBe(false);
  expect(inside(element, 'details > .inside slot')).toBeDefined();
});

test('without a line, or without what it is about, nothing stands there in its place', async () => {
  const element = await row({ sub: '', label: '' });
  expect(text(inside(element, 'summary'))).toBe('Woonkamer');
  expect(element.shadowRoot!.querySelector('small, .unseen')).toBeNull();
});

test('between rows with a name it stands as they do: the same letters, and as much room around it', async () => {
  const css = cssOf(MhFoldRow.styles);
  expect(css).toContain(':host([named]) .text { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }');
  expect(css).toContain(':host([named]) small { font-weight: var(--weight-regular); }');
  expect(css).toContain(':host([named]) summary { gap: var(--space-12); padding-block: var(--space-10); }');
  expect((await row()).hasAttribute('named')).toBe(false);
  expect((await row({ named: true })).hasAttribute('named')).toBe(true);
});

test('a tap opens and folds it, each told once', async () => {
  const element = await row();
  const told = record<{ open: boolean }>(element, 'toggle');
  const details = inside<HTMLDetailsElement>(element, 'details');
  inside(element, 'summary').click();
  await settle(element);
  expect([details.open, element.open, element.hasAttribute('open')]).toEqual([true, true, true]);
  inside(element, 'summary').click();
  await settle(element);
  expect([details.open, element.open]).toEqual([false, false]);
  expect(told).toEqual([{ open: true }, { open: false }]);
});

test('whoever put it there can open and fold it, which is no news', async () => {
  const element = await row({ open: true });
  const told = record(element, 'toggle');
  expect(inside<HTMLDetailsElement>(element, 'details').open).toBe(true);
  element.open = false;
  await settle(element);
  expect(inside<HTMLDetailsElement>(element, 'details').open).toBe(false);
  expect(told).toEqual([]);
});

test('the focus goes to the row', async () => {
  const element = await row();
  element.focus();
  expect(element.shadowRoot!.activeElement).toBe(inside(element, 'summary'));
});

test('it is large enough for a finger, and its arrow does not move for who asked for that', () => {
  const css = cssOf(MhFoldRow.styles);
  expect(css).toMatch(/summary \{[^}]*min-height: max\(var\(--target-min\), var\(--sheet-row-height\)\)/);
  // a details stands between its parts and the rest: they do not hear how the page measures a box
  expect(css).toMatch(/summary, \.inside \{ box-sizing: border-box; \}/);
  expect(css).toMatch(/\.arrow \{[^}]*transition: transform var\(--motion-spatial\)/);
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{ transition: none !important; animation: none !important; \} \}/);
});

test('the row has the corners of its box itself: from the box it cannot inherit them, and pointed at it would stick out there', () => {
  const css = cssOf(MhFoldRow.styles);
  expect(/ summary \{[^}]*border-radius: ([^;]+);/.exec(css)?.[1]).toBe('var(--sheet-row-radius)');
});
