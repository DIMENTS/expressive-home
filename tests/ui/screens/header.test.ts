// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/screens/header';
import { MhHeader } from '../../../src/ui/screens/header';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import type { ValueText } from '../../../src/value-text/types';
import { cap, device } from '../../helpers/build';
import { inside, mount, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 24, 17, 58, 20)); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const OUT = { out: { deviceId: 'yard' } };

async function setup(props: { greeting?: ValueText | null; phone?: boolean } = {}) {
  const fake = fakeContext([device({ id: 'yard', name: 'Buitensensor', caps: [cap('measure_temperature', { units: '°C', value: 11.43 })] })]);
  const element = await mount<MhHeader>('mh-header', { ctx: fake.ctx, chips: [{ kind: 'route', route: 'local', connecting: false }], ...props });
  const heading = () => inside(element, 'h1');
  return { ...fake, element, heading };
}
/** The page as it is written, without the marks of the parts that change. */
const written = (element: MhHeader) => element.shadowRoot!.innerHTML.replace(/<!--.*?-->/g, '');

test('without a greeting of its own the header is written as it always was', async () => {
  const chip = '<mh-chip part="chip" icon="home" tone="neutral">Lokaal verbonden</mh-chip>';
  for (const greeting of [undefined, null]) {
    const s = await setup(greeting === undefined ? {} : { greeting });
    expect(written(s.element)).toBe(`<header part="header"><div><p part="date">Dinsdag 24 november · 17:58</p><h1 part="greeting">Goedemiddag</h1></div><div class="chips">${chip}</div></header>`);
  }
});

test('a greeting of its own stands there whole, in the same heading, and is not read out by itself when it changes', async () => {
  const text = 'Goedenavond. Buiten {out:number}°, en binnen is het behaaglijk genoeg om nog even te blijven zitten';
  for (const phone of [false, true]) {
    const s = await setup({ greeting: { text, slots: OUT }, phone });
    expect(s.heading().textContent).toBe('Goedenavond. Buiten 11,4°, en binnen is het behaaglijk genoeg om nog even te blijven zitten');
    expect([s.heading().className, s.heading().getAttribute('part')]).toEqual(['own', 'greeting']);
    expect(s.element.shadowRoot!.querySelector('[aria-live], [role="status"], [role="alert"], [role="log"]')).toBeNull();
  }
});

test('a greeting of its own follows its devices and the minute', async () => {
  const s = await setup({ greeting: { text: '{greeting}, {time}. Buiten {out}', slots: OUT } });
  expect(s.heading().textContent).toBe('Goedemiddag, 17:58. Buiten 11,4 °C');
  s.store.apply({ type: 'capability', deviceId: 'yard', capabilityId: 'measure_temperature', value: 9.8, at: null });
  s.flush();
  await settle(s.element);
  expect(s.heading().textContent).toBe('Goedemiddag, 17:58. Buiten 9,8 °C');
  vi.advanceTimersByTime(40_000);
  await settle(s.element);
  expect(s.heading().textContent).toBe('Goedemiddag, 17:59. Buiten 9,8 °C');
  vi.advanceTimersByTime(60_000);
  await settle(s.element);
  expect(s.heading().textContent).toBe('Goedenavond, 18:00. Buiten 9,8 °C');
  expect(inside(s.element, 'p').textContent).toBe('Dinsdag 24 november · 18:00');
  // one clock, that of the header
  expect(vi.getTimerCount()).toBe(1);
});

test('a greeting that says nothing now, or cannot be read, is the usual one and looks like it', async () => {
  for (const text of ['{if out > 30}Warm!{end}', 'Buiten {out', '{greeting}']) {
    const s = await setup({ greeting: { text, slots: OUT } });
    expect([text, s.heading().outerHTML.replace(/<!--.*?-->/g, '')]).toEqual([text, '<h1 part="greeting">Goedemiddag</h1>']);
  }
});

test('the accents of a line that is left out do not show under a greeting of its own, and the usual one keeps its lines', () => {
  const css = MhHeader.styles.map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
  const rule = (selector: string) => css.slice(css.indexOf(`${selector} {`), css.indexOf('}', css.indexOf(`${selector} {`)));
  expect(rule('h1')).toContain('line-height: var(--type-greeting-line);');
  expect(rule('h1.own')).toContain('--greeting-line: max(var(--type-greeting-line), var(--header-greeting-line));');
  expect(rule('h1.own')).toContain('line-height: var(--greeting-line);');

  // the bundled letter, in parts of its size: how high it makes a line by itself, and how far a ring and a tail reach
  const [above, below, ring, tail] = [0.966, 0.286, 0.984, 0.25];
  const line = Number(rustigExpressive.components['header-greeting-line']);
  const cut = Number.parseFloat(rustigExpressive.components['header-greeting-bleed']!) * Number(/clip-path: inset\(0 0 calc\(var\(--header-greeting-bleed\) \* ([\d.]+)\)\)/.exec(rule('h1.own'))?.[1]);
  const base = (line - above - below) / 2 + above;
  expect(line - cut).toBeGreaterThanOrEqual(base + tail - 0.005);
  expect(line - cut).toBeLessThanOrEqual(line + base - ring);
});

test('over a photo its date and its greeting stand on a small ground of their own; anywhere else it is written and drawn as it always was', async () => {
  const s = await setup();
  const before = written(s.element);
  s.element.overPhoto = true;
  await settle(s.element);
  expect([s.element.hasAttribute('over-photo'), written(s.element)]).toEqual([true, before]);
  const css = MhHeader.styles.flat().map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\s+/g, ' ');
  expect(css).toMatch(/:host\(\[over-photo\]\) header > div:first-child \{ [^}]*background: var\(--photo-text-bg\); box-shadow: inset 0 0 0 var\(--photo-edge-width\) var\(--photo-edge\);/);
});
