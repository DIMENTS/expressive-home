// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import type { CSSResult } from 'lit';

// Keyframes belong to the shadow root they are in: an element that animates by a name has to bring those keyframes along.

type Styled = { elementStyles?: (CSSResult | CSSStyleSheet)[]; finalize?: () => void; name: string };

test('every element that animates by a name holds the keyframes of that name', async () => {
  const modules = import.meta.glob<Record<string, unknown>>('../../src/ui/**/*.ts');
  const missing: string[] = [];
  let seen = 0;
  for (const load of Object.values(modules)) {
    for (const value of Object.values(await load())) {
      const element = value as Styled;
      if (typeof value !== 'function' || typeof element.finalize !== 'function') continue;
      element.finalize();
      const css = (element.elementStyles ?? []).map((style) => ('cssText' in style ? style.cssText : '')).join('\n');
      seen += 1;
      for (const [, name] of css.matchAll(/animation:\s*([a-z-]+)\s/g)) {
        if (name === 'none' || new RegExp(`@keyframes\\s+${name}\\b`).test(css)) continue;
        missing.push(`${element.name}: ${name}`);
      }
    }
  }
  expect(seen).toBeGreaterThan(20);
  expect([...new Set(missing)]).toEqual([]);
});
