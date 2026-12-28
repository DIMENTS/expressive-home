// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { leftText, type MhWallMessage } from '../../../src/ui/parts/wall-message';
import type { ShownMessage } from '../../../src/wall/message';
import { mount, record } from '../../helpers/mount';

// A message from a flow on the hub, as a wall tablet shows it: over the dashboard, or on the rest screen.

const NOW = new Date('2026-11-23T14:02:00').getTime();
beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const nl = createTranslate('nl');
const shown = (text: string, seconds: number | null): ShownMessage => ({ text, at: NOW, until: seconds === null ? null : NOW + seconds * 1000 });

async function setup(message: ShownMessage | null, look: 'over' | 'rest' | 'night' = 'over') {
  const element = await mount<MhWallMessage>('mh-wall-message', { t: nl, message, look });
  const done = record(element, 'message-ok');
  const root = element.shadowRoot!;
  const status = () => root.querySelector('[role="status"]')!;
  const card = () => root.querySelector<HTMLElement>('.card, .unseen')!;
  const left = () => root.querySelector('.left')?.textContent?.trim() ?? null;
  const ok = () => root.querySelector<HTMLElement>('mh-button')!;
  const tick = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await element.updateComplete; };
  return { element, done, status, card, left, ok, tick };
}

test('what it says, from when, how long it stays, and OK', async () => {
  const s = await setup(shown('De wasmachine is klaar.', 60));
  expect([...s.status().querySelectorAll('p')].map((line) => line.textContent)).toEqual(['Bericht van een flow · 14:02', 'De wasmachine is klaar.']);
  expect(s.left()).toBe('Verdwijnt over 1 min');
  expect(s.ok().textContent!.trim()).toBe('Oké');
  expect(s.card().getAttribute('part')).toBe('wall-message');
  // a bell beside it, for the eye only
  expect(s.card().querySelector('mh-icon')!.closest('[aria-hidden="true"]')).not.toBeNull();
});

test('the time that is left counts down, outside of what is read out', async () => {
  const s = await setup(shown('De deur', 90));
  expect(s.left()).toBe('Verdwijnt over 2 min');
  await s.tick(30_000);
  expect(s.left()).toBe('Verdwijnt over 1 min');
  await s.tick(1000);
  expect(s.left()).toBe('Verdwijnt over 59 s');
  await s.tick(58_000);
  expect(s.left()).toBe('Verdwijnt over 1 s');
  // what is read out says nothing of it
  expect(s.status().textContent).not.toMatch(/Verdwijnt/);
  expect(s.status().contains(s.element.shadowRoot!.querySelector('.left'))).toBe(false);
  // until somebody taps OK
  s.element.message = shown('De deur', null);
  await s.element.updateComplete;
  expect(s.left()).toBe('Tot iemand Oké tikt');
});

test('in English too, and in whole steps', () => {
  const en = createTranslate('en');
  expect([leftText(30, en), leftText(60, en), leftText(61, en), leftText(300, en), leftText(null, en)])
    .toEqual(['Goes in 30 s', 'Goes in 1 min', 'Goes in 2 min', 'Goes in 5 min', 'Until someone taps OK']);
  expect(leftText(59, nl)).toBe('Verdwijnt over 59 s');
});

test('over the dashboard only OK closes it; on the rest screen a tap on the card does too', async () => {
  const s = await setup(shown('De deur', 30));
  s.element.shadowRoot!.querySelector<HTMLElement>('.text')!.click();
  expect(s.done).toHaveLength(0);
  s.ok().click();
  expect(s.done).toHaveLength(1);
  for (const look of ['rest', 'night'] as const) {
    const rest = await setup(shown('De deur', 30), look);
    rest.element.shadowRoot!.querySelector<HTMLElement>('.text')!.click();
    rest.ok().click();
    expect([look, rest.done.length]).toEqual([look, 2]);
  }
});

test('at night OK is a text button; by day a filled one', async () => {
  expect((await setup(shown('De deur', 30), 'night')).ok().getAttribute('variant')).toBe('text');
  expect((await setup(shown('De deur', 30), 'rest')).ok().getAttribute('variant')).toBe('filled');
});

test('the text of a flow is text, never markup, and whole for a screen reader however long', async () => {
  const long = `<b>Let op</b> ${'heel lang '.repeat(19)}`.trim();
  const s = await setup(shown(long, 30));
  expect(s.element.shadowRoot!.querySelector('b')).toBeNull();
  expect(s.status().textContent).toContain(long);
});

test('without a message nothing is seen, and what will be read out is there already', async () => {
  const s = await setup(null);
  expect(s.status().textContent!.trim()).toBe('');
  expect(s.card().className).toBe('unseen');
  expect(s.card().hasAttribute('part')).toBe(false);
  expect(s.element.shadowRoot!.querySelector('mh-button')).toBeNull();
  const region = s.status();
  s.element.message = shown('De deur', 30);
  await s.element.updateComplete;
  // the same region, so it is read out
  expect(s.status()).toBe(region);
  expect(s.status().textContent).toContain('De deur');
  expect(s.card().className).toBe('card');
});

test('a message that goes stops its clock', async () => {
  const s = await setup(shown('De deur', 30));
  s.element.remove();
  expect(vi.getTimerCount()).toBe(0);
});

test('it can be read in every colour of the house, light and dark; at night faint, but the text itself readable', async () => {
  const { colorTokens } = await import('../../../src/theme/engine');
  const { rustigExpressive } = await import('../../../src/theme/rustig-expressive');
  const luminance = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const contrast = (a: string, b: string) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };
  const { components, system } = rustigExpressive;
  const failures: string[] = [];
  for (const preset of rustigExpressive.color.presets) {
    for (const mode of ['light', 'dark'] as const) {
      const tokens = colorTokens(preset.seed, mode, 0);
      const colour = (name: string): string => tokens[/^var\((--c-[\w-]+)\)$/.exec(components[name]!)![1]!]!;
      for (const [fg, bg] of [['wall-message-fg', 'wall-message-bg'], ['wall-message-muted', 'wall-message-bg'], ['wall-message-icon-fg', 'wall-message-icon-bg']] as const) {
        const ratio = contrast(colour(fg), colour(bg));
        if (ratio < 4.5) failures.push(`${preset.id} ${mode} ${fg}: ${ratio.toFixed(2)}`);
      }
    }
  }
  expect(failures).toEqual([]);
  expect(contrast(components['rest-night-message-fg']!, components['rest-night-message-bg']!)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(components['rest-night-message-muted']!, components['rest-night-message-bg']!)).toBeGreaterThanOrEqual(3);
  // it is no alarm: none of its colours
  for (const name of ['wall-message-bg', 'wall-message-icon-bg']) expect(components[name]).not.toMatch(/error/);
  // above a window of a device, under every question
  expect(Number(system['layer-wall-message'])).toBeGreaterThan(Number(system['layer-sheet']));
  expect(Number(system['layer-wall-message'])).toBeLessThan(Number(system['layer-dialog-scrim']));
});
