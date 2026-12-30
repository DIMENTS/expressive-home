// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import type { MhSeedPicker } from '../../../src/ui/parts/seed-picker';
import '../../../src/ui/parts/seed-picker';
import { key, mount, record, settle } from '../../helpers/mount';

afterEach(() => { document.body.replaceChildren(); });

const SEEDS = ['#533a7e', '#d68571', '#dfae61'];
async function picker(value = '') {
  const element = await mount<MhSeedPicker>('mh-seed-picker', { label: 'Kleur uit deze foto', seeds: SEEDS, value });
  return { element, options: () => [...element.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')], changed: record(element, 'change') };
}

test('every colour is a card with its code, in letters that read on it', async () => {
  const s = await picker('#d68571');
  expect(s.element.shadowRoot!.querySelector('[role="radiogroup"]')!.getAttribute('aria-label')).toBe('Kleur uit deze foto');
  expect(s.options().map((option) => [option.textContent!.trim(), option.getAttribute('aria-label'), option.getAttribute('aria-checked'), option.tabIndex])).toEqual([
    ['#533a7e', '#533a7e', 'false', -1], ['#d68571', '#d68571', 'true', 0], ['#dfae61', '#dfae61', 'false', -1],
  ]);
  expect(s.options().map(({ style }) => [style.getPropertyValue('--_seed'), style.getPropertyValue('--_ink')])).toEqual([['#533a7e', '#ffffff'], ['#d68571', '#000000'], ['#dfae61', '#000000']]);
  // chosen is not only a colour round it
  expect(s.options().map((option) => option.querySelector('mh-icon') !== null)).toEqual([false, true, false]);
  s.element.seeds = ['#111111'];
  await settle(s.element);
  expect(s.options().map(({ style }) => [style.getPropertyValue('--_seed'), style.getPropertyValue('--_ink')])).toEqual([['#111111', '#ffffff']]);
});

test('a tap and the arrow keys choose one, and the one that is chosen can be tapped to see it again', async () => {
  const s = await picker(SEEDS[0]);
  s.options()[1]!.click();
  await settle(s.element);
  key(s.options()[1]!, 'ArrowRight');
  await settle(s.element);
  s.options()[2]!.click();
  key(s.options()[2]!, ' ');
  expect(s.changed).toEqual([SEEDS[1], SEEDS[2], SEEDS[2], SEEDS[2]].map((seed) => ({ seed })));
  expect(s.element.value).toBe(SEEDS[2]);
});
