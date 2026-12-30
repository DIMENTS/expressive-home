// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest';
import { warnRoles } from '../../src/theme/engine';
import * as liveModule from '../../src/theme/live';
import { dangerStandsOut, legibility, warnStandsOut } from '../../src/theme/legible';
import { BUILT_IN } from '../../src/theme/look';
import { computeLook, dangerRoles, styleOf } from '../../src/theme/styles';
import { applyThemeTo } from '../../src/ui/apply-theme';
import { isSafeAddress, safeLook } from '../../src/ui/safe-look';

vi.mock(import('../../src/theme/styles'), async (original) => {
  const styles = await original();
  return { ...styles, computeLook: vi.fn(styles.computeLook) };
});
vi.mock('../../src/theme/live', async (real) => {
  const all = await real<typeof liveModule>();
  return { ...all, liveStep: vi.fn(all.liveStep) };
});

const settings = { seed: '#3a5ba9', mode: 'dark', density: 'comfortable' } as const;

test('the danger question and the theme panel draw with Rustig, whatever the page shows', () => {
  for (const file of BUILT_IN) {
    const root = document.createElement('div');
    const dialog = document.createElement('mh-dialog');
    root.append(dialog);
    applyThemeTo(root, settings, false, styleOf(file));
    safeLook(dialog, settings, false);
    const rustig = computeLook(styleOf(BUILT_IN[0]!), settings, false);
    for (const name of ['--dialog-bg', '--section-bg', '--tile-on-bg', '--font-family', '--weight-strong', '--shape-xl', '--c-primary', '--page-bg']) {
      expect([file.id, name, dialog.style.getPropertyValue(name)]).toEqual([file.id, name, rustig[name]]);
    }
  }
});

test('a window has its own letter, whichever the page is written in and whichever that keeps to', () => {
  const page = document.body.appendChild(document.createElement('div'));
  page.style.setProperty('font-family', 'Georgia');
  page.style.setProperty('--font-family-control', 'Georgia');
  const dialog = page.appendChild(document.createElement('mh-dialog'));
  safeLook(dialog, settings, false);
  // a name alone does not write anything: what is in the window takes over the letter of the window itself
  expect(dialog.style.getPropertyValue('font-family')).toBe('var(--font-family)');
  expect(dialog.style.getPropertyValue('--font-family')).toBe(computeLook(styleOf(BUILT_IN[0]!), settings, false)['--font-family']);
  expect(dialog.style.getPropertyValue('--font-family-control')).toBe('initial');
  page.remove();
});

test('windows that open with the same colour, light or dark and density are worked out once', () => {
  const box = () => document.createElement('div');
  const [theme, files, later, dark] = [box(), box(), box(), box()];
  const green = { ...settings, seed: '#2e6b3f', mode: 'light' } as const;
  vi.mocked(computeLook).mockClear();
  safeLook(theme, green, false);
  safeLook(files, { ...green }, true);
  expect(computeLook).toHaveBeenCalledTimes(1);
  expect(files.style.cssText).toBe(theme.style.cssText);
  safeLook(dark, { ...green, mode: 'auto' }, true);
  safeLook(later, { ...green, mode: 'auto' }, false);
  expect(dark.style.getPropertyValue('--c-surface')).not.toBe(theme.style.getPropertyValue('--c-surface'));
  expect(later.style.cssText).toBe(theme.style.cssText);
  safeLook(theme, { ...green, seed: '#3a5ba9' }, false);
  expect(theme.style.getPropertyValue('--c-primary')).not.toBe(later.style.getPropertyValue('--c-primary'));
});

describe('while the base colour follows something', () => {
  const drawn = (more: Partial<typeof fixed>, live: string | null): Record<string, string> => {
    const host = document.createElement('mh-dialog');
    safeLook(host, { ...fixed, ...more }, false, live);
    return Object.fromEntries(Object.keys(computeLook(RUSTIG, fixed, false)).map((name) => [name, host.style.getPropertyValue(name)]));
  };
  const fixed: { seed: string; mode: 'light' | 'dark'; density: 'comfortable' } = { ...settings };
  const RUSTIG = styleOf(BUILT_IN[0]!);
  const DANGER = Object.keys({ ...dangerRoles('#3a5ba9', 'light', 0), ...warnRoles('#3a5ba9', 'light', 0) });

  test('the danger question and the theme panel go along, with the same red and amber in every colour', () => {
    for (const mode of ['light', 'dark'] as const) {
      const before = drawn({ mode }, null);
      expect(before).toEqual(computeLook(RUSTIG, { ...fixed, mode }, false));
      for (const live of ['#2b4c8c', '#e08a4f', '#c02020', '#5aa9e6']) {
        const now = drawn({ mode }, live);
        expect([mode, live, now['--c-primary'] === before['--c-primary']]).toEqual([mode, live, false]);
        expect(DANGER.map((name) => [name, now[name]])).toEqual(DANGER.map((name) => [name, before[name]]));
        expect(legibility(now).filter(({ ok }) => !ok)).toEqual([]);
        expect([mode, live, dangerStandsOut(now), warnStandsOut(now)]).toEqual([mode, live, true, true]);
      }
    }
  });

  test('back on the fixed colour it is what it was, and what is no colour is not followed', () => {
    const host = document.createElement('mh-dialog');
    safeLook(host, fixed, false, '#e08a4f');
    safeLook(host, fixed, false);
    expect(host.style.getPropertyValue('--c-primary')).toBe(computeLook(RUSTIG, fixed, false)['--c-primary']);
    expect(drawn({}, 'nonsense')).toEqual(drawn({}, null));
  });

  test('is worked out once for all that draw with it, and anew for another colour, base colour, mode or density', () => {
    const worked = () => vi.mocked(liveModule.liveStep).mock.calls.length;
    const all = [fixed, { ...fixed, seed: '#3b6939' }, { ...fixed, mode: 'light' as const }, { ...fixed, density: 'compact' as const }];
    for (const [now, dark, live] of [...all.map((one) => [one, false, '#a4588c'] as const), [{ ...fixed, mode: 'auto' as const }, false, '#a4588c'] as const, [{ ...fixed, mode: 'auto' as const }, true, '#a4588c'] as const, [fixed, false, '#2b4c8c'] as const]) {
      const before = worked();
      const [one, other] = [document.createElement('mh-dialog'), document.createElement('mh-theme-panel')];
      for (const host of [one, other]) safeLook(host, now, dark, live);
      expect(worked()).toBe(before + 1);
      expect(other.style.cssText).toBe(one.style.cssText);
    }
  });
});

test('#veilig in the address opens the dashboard in Rustig, once', () => {
  expect(isSafeAddress('#veilig')).toBe(true);
  expect(isSafeAddress('#VEILIG')).toBe(true);
  expect(isSafeAddress('#safe')).toBe(true);
  expect(isSafeAddress('')).toBe(false);
  expect(isSafeAddress('#veiligheid')).toBe(false);
});
