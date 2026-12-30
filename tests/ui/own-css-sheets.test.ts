// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { NO_CSS, ownCssSheets, type OwnCss } from '../../src/ui/own-css';

// The sheets of own CSS on the document. What was written is read back from the calls: happy-dom keeps no rules with ::part().

let written: Map<CSSStyleSheet, string>;
beforeEach(() => {
  written = new Map();
  vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementation(function put(this: CSSStyleSheet, text: string) { written.set(this, text); });
});
afterEach(() => { document.adoptedStyleSheets = []; vi.restoreAllMocks(); });

const shown = (): string[] => document.adoptedStyleSheets.map((sheet) => written.get(sheet) ?? '');
const one: OwnCss = { ...NO_CSS, dashboard: 'd1', rest: 'r1', version: 1, key: 'one' };
const two: OwnCss = { ...one, version: 2, effects: { dashboard: 'ed', rest: 'er' }, plain: { dashboard: 'pd', rest: 'pr' }, key: 'two', heavy: true };

test('without effects there are two sheets, after those the document had, whether it draws sparingly or not', () => {
  const page = new CSSStyleSheet();
  document.adoptedStyleSheets = [page];
  const put = ownCssSheets(document);
  expect(document.adoptedStyleSheets).toHaveLength(3);
  for (const calm of [false, true]) {
    put(one, calm);
    expect([document.adoptedStyleSheets[0] === page, ...shown()]).toEqual([true, '', 'd1', 'r1']);
  }
  put(NO_CSS, false);
  expect(shown()).toEqual(['', '', '']);
});

test('the effects come last, so they stand over what they add to; drawn sparingly, what takes their place does', () => {
  const put = ownCssSheets(document);
  put(two, false);
  expect(shown()).toEqual(['d1', 'r1', 'ed\ner']);
  put(two, true);
  expect(shown()).toEqual(['d1', 'r1', 'pd\npr']);
  put(two, false);
  expect(shown()).toEqual(['d1', 'r1', 'ed\ner']);
  put(one, false);
  expect(shown()).toEqual(['d1', 'r1']);
});

test('stepping over to drawing sparingly and back writes nothing anew, and the same CSS leaves the document alone', () => {
  const put = ownCssSheets(document);
  put(two, false);
  put(two, true);
  const calls = vi.mocked(CSSStyleSheet.prototype.replaceSync).mock.calls.length;
  put(two, false);
  put(two, true);
  const list = vi.spyOn(document, 'adoptedStyleSheets', 'set');
  put({ ...two }, true);
  expect(list).not.toHaveBeenCalled();
  expect(vi.mocked(CSSStyleSheet.prototype.replaceSync).mock.calls).toHaveLength(calls);
});

test('effects of the dashboard alone, or of the rest screen alone, are enough; a sheet that came in later keeps its place', () => {
  const put = ownCssSheets(document);
  const page = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, page];
  put({ ...two, effects: { dashboard: 'ed', rest: '' }, plain: NO_CSS.plain }, false);
  expect(shown()).toEqual(['d1', 'r1', 'ed', '']);
  expect(document.adoptedStyleSheets[3]).toBe(page);
  put({ ...two, effects: { dashboard: '', rest: 'er' }, plain: NO_CSS.plain }, false);
  expect(shown()).toEqual(['d1', 'r1', 'er', '']);
  // nothing to take their place: then nothing does
  put({ ...two, effects: { dashboard: '', rest: 'er' }, plain: NO_CSS.plain }, true);
  expect(shown()).toEqual(['d1', 'r1', '']);
});
