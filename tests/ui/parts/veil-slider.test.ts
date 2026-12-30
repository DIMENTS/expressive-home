// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import type { Mode } from '../../../src/theme/types';
import type { MhSlider } from '../../../src/ui/parts/slider';
import { MhVeilSlider } from '../../../src/ui/parts/veil-slider';
import { deepAll, renderedText } from '../../helpers/deep';
import { inside, key, mount, record, settle } from '../../helpers/mount';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

type Least = Partial<Record<Mode, number | null>>;
async function veil(props: { value: number | null; least: Least; mode?: Mode; idle?: boolean; t?: ReturnType<typeof createTranslate> }) {
  const element = await mount<MhVeilSlider>('mh-veil-slider', { mode: 'light', ...props });
  const slider = inside<MhSlider>(element, 'mh-slider');
  await slider.updateComplete;
  const handle = () => inside(slider, '[role="slider"]');
  return {
    element, slider, handle, says: () => handle().getAttribute('aria-valuetext'), text: () => renderedText(element).replace(/\s+/g, ' ').trim(),
    fix: () => deepAll(element, 'mh-button')[0], hatch: () => element.shadowRoot!.querySelector<HTMLElement>('.weak'),
  };
}

test('it goes from 0 to 90 and stands at the number somebody chose', async () => {
  const s = await veil({ value: 45, least: { light: 30, dark: 40 } });
  expect([s.slider.fraction, s.slider.label, s.says()]).toEqual([0.5, 'Sluier', '45%, goed leesbaar']);
  expect(s.text()).toContain('45%');
  const [slid, kept] = [record(s.element, 'slide'), record(s.element, 'commit')];
  key(s.handle(), 'End');
  key(s.handle(), 'ArrowLeft');
  vi.advanceTimersByTime(1000);
  expect(slid[0]).toEqual({ value: 90 });
  expect(kept).toEqual([{ value: 89 }]);
  await settle(s.element);
  await s.slider.updateComplete;
  expect(s.says()).toBe('89%, goed leesbaar');
  key(s.handle(), 'Home');
  vi.advanceTimersByTime(1000);
  expect(kept.at(-1)).toEqual({ value: 0 });
});

test('one step of a key is one percent', async () => {
  const s = await veil({ value: 64, least: { light: 60, dark: 60 } });
  const kept = record(s.element, 'commit');
  for (const name of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) { key(s.handle(), name); vi.advanceTimersByTime(1000); }
  expect(kept).toEqual([65, 66, 67, 66].map((value) => ({ value })));
});

test('while nobody chose, it stands where the photo is drawn now: a little above what was measured', async () => {
  const s = await veil({ value: null, least: { light: 64, dark: 80 } });
  expect(s.says()).toBe('68%, goed leesbaar');
  expect(s.slider.fraction).toBeCloseTo(68 / 90);
  // what is measured is enough by day and by night, each with its own
  expect([s.text().includes('nodig'), s.fix()]).toEqual([false, undefined]);
  s.element.mode = 'dark';
  await settle(s.element);
  await s.slider.updateComplete;
  expect(s.says()).toBe('84%, goed leesbaar');
});

test('up to what was measured it is hatched, with a line there, and that catches no finger', async () => {
  const s = await veil({ value: 68, least: { light: 45, dark: 45 } });
  expect([s.hatch()!.style.getPropertyValue('--_least'), s.hatch()!.getAttribute('aria-hidden')]).toEqual(['50', 'true']);
  expect(s.text()).toContain('Onder 45%: tekst op de foto slecht te lezen');
  const css = String((MhVeilSlider.styles as { cssText: string }[]).map((sheet) => sheet.cssText).join('\n')).replace(/\s+/g, ' ');
  expect(css).toMatch(/\.weak \{[^}]*pointer-events: none/);
  expect(css).toMatch(/\.weak \{[^}]*background: var\(--veil-hatch\), var\(--veil-hatch-edge\);/);
  // nothing is too weak where even no veil at all is enough
  s.element.least = { light: 0, dark: 0 };
  await settle(s.element);
  expect([s.hatch(), s.text().includes('Onder')]).toEqual([null, false]);
});

test('too weak: it says so, and one tap has it measured again', async () => {
  const s = await veil({ value: 40, least: { light: 64, dark: 20 } });
  expect(s.says()).toBe('40%, slecht te lezen');
  expect(s.text()).toContain('Slecht te lezen');
  const auto = record(s.element, 'auto');
  expect(s.fix()!.textContent).toBe('Leesbaar maken');
  s.fix()!.click();
  expect(auto).toHaveLength(1);
  // the button goes with what it was for: whoever tapped it with the keyboard goes on at the slider
  s.fix()!.focus();
  s.fix()!.click();
  s.element.value = null;
  await settle(s.element);
  await s.slider.updateComplete;
  expect([s.says(), s.fix(), s.slider.shadowRoot!.activeElement]).toEqual(['68%, goed leesbaar', undefined, s.handle()]);
  // precisely what was measured is enough
  s.element.value = 64;
  await settle(s.element);
  expect([s.fix(), s.text().includes('Goed leesbaar')]).toEqual([undefined, true]);
});

test('enough now, but not in the dark: a line says what that needs, and it is mended in one tap as well', async () => {
  const s = await veil({ value: 50, least: { light: 30, dark: 72 } });
  expect([s.says(), s.text().includes('In het donker is 72% nodig.')]).toEqual(['50%, goed leesbaar', true]);
  expect(s.fix()).toBeDefined();
  s.element.mode = 'dark';
  s.element.least = { light: 66, dark: 30 };
  await settle(s.element);
  expect(s.text()).toContain('In het licht is 66% nodig.');
});

test('even the strongest is not enough: it says so, without a button that cannot help', async () => {
  const s = await veil({ value: null, least: { light: null, dark: 20 } });
  expect([s.says(), s.slider.fraction, s.fix()]).toEqual(['90%, slecht te lezen', 1, undefined]);
  expect(s.text()).toContain('Ook met 90% is tekst op deze foto niet overal te lezen: de kleuren van dit thema liggen te dicht bij elkaar. Kies andere kleuren of een andere foto.');
  expect(s.hatch()!.style.getPropertyValue('--_least')).toBe('100');
  // the same when that is so in the other mode
  s.element.mode = 'dark';
  await settle(s.element);
  await s.slider.updateComplete;
  expect(s.says()).toBe('24%, goed leesbaar');
  expect(s.text()).toContain('Kies andere kleuren of een andere foto.');
  // but a veil that somebody made too weak in this mode can still be mended for this mode
  s.element.value = 5;
  await settle(s.element);
  expect(s.fix()).toBeDefined();
});

test('what was not measured yet is not judged', async () => {
  const s = await veil({ value: 30, least: {} });
  expect([s.says(), s.hatch(), s.fix()]).toEqual(['30%', null, undefined]);
  expect(s.text()).toContain('De foto wordt gemeten…');
  const auto = await veil({ value: null, least: {} });
  expect(auto.says()).toBe('90%');
});

test('a veil that is over no photo says its number alone, or that it goes by itself: nothing is measured, and nothing judged', async () => {
  const s = await veil({ value: 30, least: {}, idle: true });
  expect([s.says(), s.text(), s.hatch(), s.fix()]).toEqual(['30%', '30%', null, undefined]);
  s.element.value = null;
  await settle(s.element);
  await s.slider.updateComplete;
  expect([s.says(), s.text()]).toEqual(['Vanzelf', 'Vanzelf']);
});

test('while it is dragged the words go along, and nothing of the slider inside gets out by itself', async () => {
  const s = await veil({ value: 80, least: { light: 60, dark: 60 } });
  const out = record<{ value?: number }>(document, 'slide');
  s.slider.dispatchEvent(new CustomEvent('slide', { detail: { fraction: 0.5 }, bubbles: true, composed: true }));
  await settle(s.element);
  await s.slider.updateComplete;
  expect(out).toEqual([{ value: 45 }]);
  expect(s.says()).toBe('45%, slecht te lezen');
});

test('in English', async () => {
  const s = await veil({ value: 40, least: { light: 64, dark: 64 }, t: createTranslate('en') });
  expect(s.slider.label).toBe('Veil');
  expect(s.says()).toMatch(/^40%, [a-z]/);
});
