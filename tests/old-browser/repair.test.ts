import { beforeEach, expect, test, vi } from 'vitest';
import { repair } from '../../src/old-browser/repair';

const NOTHING = { mix: false, dvh: false, lh: false, subgrid: false };
const turn = () => new Promise((done) => setTimeout(done));

/** A page of its own each time: what is put in its place stays there. */
class Style {
  values = new Map<string, string>();
  setProperty(name: string, value: string | null): void { this.values.set(name, String(value)); }
  getPropertyValue(name: string): string { return this.values.get(name) ?? ''; }
  removeProperty(name: string): string { const was = this.getPropertyValue(name); this.values.delete(name); return was; }
}
class Sheet { text = ''; replaceSync(css: string): void { this.text = css; } }
let page: { CSSStyleSheet: typeof Sheet; CSSStyleDeclaration: typeof Style };
beforeEach(() => { page = { CSSStyleSheet: class extends Sheet {}, CSSStyleDeclaration: class extends Style {} }; });
// each class has methods of its own to change
const start = (knows = NOTHING) => {
  for (const one of [page.CSSStyleSheet, page.CSSStyleDeclaration]) for (const name of ['setProperty', 'getPropertyValue', 'removeProperty', 'replaceSync']) {
    const own = (one.prototype as unknown as Record<string, unknown>)[name];
    if (own) Object.defineProperty(one.prototype, name, { value: own, writable: true, configurable: true });
  }
  repair(page as unknown as Parameters<typeof repair>[0], knows);
};
const sheet = (css: string): Sheet => { const made = new page.CSSStyleSheet(); made.replaceSync(css); return made; };

test('a token with a mix is worked out, also when what it is of comes after it', async () => {
  start();
  const style = new page.CSSStyleDeclaration();
  style.setProperty('--track', 'color-mix(in srgb, var(--c-primary) 24%, transparent)');
  style.setProperty('--c-primary', '#3b6939');
  await turn();
  expect(style.getPropertyValue('--track')).toBe('rgba(59, 105, 57, 0.24)');
  style.setProperty('--c-primary', '#000000');
  await turn();
  expect(style.getPropertyValue('--track')).toBe('rgba(0, 0, 0, 0.24)');
});

test('a style asks the theme for its mix, also a style that comes later', async () => {
  start();
  const style = new page.CSSStyleDeclaration();
  style.setProperty('--c-primary', '#3b6939');
  await turn();
  expect(sheet('a { color: color-mix(in srgb, var(--c-primary) 50%, #fff); }').text).toBe('a { color: var(--old-mix-0, var(--c-primary)); }');
  await turn();
  expect(style.getPropertyValue('--old-mix-0')).toBe('rgba(157, 180, 156, 1)');
});

test('a token that is no mix any more stays what it became', async () => {
  start();
  const style = new page.CSSStyleDeclaration();
  style.setProperty('--c-primary', '#3b6939');
  style.setProperty('--bg', 'color-mix(in srgb, var(--c-primary) 50%, #fff)');
  style.setProperty('--bg', '#123456');
  await turn();
  expect(style.getPropertyValue('--bg')).toBe('#123456');
  style.setProperty('--bg', 'color-mix(in srgb, var(--c-primary) 50%, #fff)');
  style.removeProperty('--bg');
  await turn();
  expect(style.getPropertyValue('--bg')).toBe('');
});

test('units that it does not know get the one before them', () => {
  start();
  expect(sheet('a { height: calc(100dvh - 2lh); }').text).toBe('a { height: calc(100vh - 2.8em); }');
});

test('what the browser knows is left alone', async () => {
  start({ mix: true, dvh: true, lh: true, subgrid: false });
  const css = 'a { color: color-mix(in srgb, currentColor 8%, transparent); height: 1dvh; }';
  expect(sheet(css).text).toBe(css);
  const spy = vi.spyOn(globalThis, 'queueMicrotask');
  new page.CSSStyleDeclaration().setProperty('--c-primary', '#3b6939');
  expect(spy).not.toHaveBeenCalled();
  spy.mockRestore();
});
