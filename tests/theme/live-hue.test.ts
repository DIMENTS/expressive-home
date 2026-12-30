import { expect, test } from 'vitest';
import { coloursOf, dangerStandsOut, legibility, over, warnStandsOut } from '../../src/theme/legible';
import { lampSeed, liveStep, seedBetween, type LiveStep, type StepInput } from '../../src/theme/live';
import { SKY_FILLED } from '../../src/theme/live-file';
import { BUILT_IN, type ThemeFile } from '../../src/theme/look';
import { labOf } from '../../src/theme/oklab';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { skyTurn } from '../../src/theme/sky';
import { SKY_THEME } from '../../src/theme/starters';
import { computeLook, styleOf } from '../../src/theme/styles';

type Tokens = Record<string, string>;
const leeg: ThemeFile = { ...BUILT_IN[0]!, format: 2, id: 't-leeg000000000000', base: 'leeg' };
const BASES = [...rustigExpressive.color.presets.map(({ seed }) => seed), SKY_THEME.file.seed!];
const HUES = Array.from({ length: 24 }, (_, i) => i * 15);
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

const hexOf = (tokens: Tokens, name: string): string => {
  const seen = over(coloursOf(tokens[name]!, tokens)![0]!, WHITE);
  return `#${[seen.r, seen.g, seen.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
};
const hueOf = (hex: string): number => (Math.atan2(labOf(hex)[2], labOf(hex)[1]) * 180) / Math.PI;
const fullness = (hex: string): number => Math.hypot(labOf(hex)[1], labOf(hex)[2]);
const turned = (a: string, b: string): number => Math.abs(((hueOf(a) - hueOf(b) + 540) % 360) - 180);
const beside = (tokens: Tokens, tile: string): Tokens => ({ ...tokens, '--tile-bg': tokens[tile]! });
const input = (file: ThemeFile, seed: string, mode: 'light' | 'dark', live: StepInput['live'], lamp = true): StepInput =>
  ({ style: styleOf(file), settings: { seed, mode, density: 'comfortable' }, dark: false, live, lamp });

/** What is wrong with a step that follows a colour, held against the look that has that colour whole. */
function wrong(asked: StepInput, step: LiveStep | null): string[] {
  if (!step) return ['nothing followed'];
  const fixed = computeLook(asked.style, asked.settings, false);
  const whole = computeLook(asked.style, asked.settings, false, asked.live);
  const [seen, meant] = [hexOf(step.tokens, '--tile-on-bg'), hexOf(whole, '--tile-on-bg')];
  const found: string[] = [];
  if (fullness(seen) > 0.012 && fullness(meant) > 0.012 && turned(seen, meant) > 42) found.push(`${seen} for ${meant}`);
  // a tile that is on is not made grey either
  if (fullness(meant) > 0.03 && fullness(seen) < 0.02) found.push(`${seen} is grey for ${meant}`);
  // the empty base has the colour itself for what is strong: that may be lighter or darker
  const [strong, asWhole] = [step.tokens['--c-primary']!, whole['--c-primary']!];
  if (asked.style.base === 'leeg' ? turned(strong, asWhole) > 20 : strong !== asWhole) found.push(`main colour ${step.tokens['--c-primary']} for ${whole['--c-primary']}`);
  for (const [what, standsOut] of [['alarm', dangerStandsOut], ['warning', warnStandsOut]] as const) {
    if (!standsOut(step.tokens)) found.push(`${what} beside a tile`);
    for (const tile of ['--tile-on-bg', '--flow-bg']) if (standsOut(beside(fixed, tile)) && !standsOut(beside(step.tokens, tile))) found.push(`${what} beside ${tile}`);
  }
  const before = new Map(legibility(fixed).map(({ id, ratio }) => [id, ratio]));
  for (const { id, ratio, ok } of legibility(step.tokens)) if (!ok && ratio < before.get(id)!) found.push(`${id} ${ratio}`);
  return found;
}

for (const file of [...BUILT_IN, leeg]) for (const mode of ['light', 'dark'] as const) {
  test(`whatever colour a lamp has, ${file.base} in ${mode} follows it in that colour or one right beside it, over every base colour`, () => {
    const found = BASES.flatMap((seed) => HUES.flatMap((hue) => ([0, 1, 2] as const).flatMap((strength) => {
      const asked = input(file, seed, mode, { seed: lampSeed({ hue, strength }) });
      return wrong(asked, liveStep(asked)).map((what) => `${seed}, ${hue} ${strength}: ${what}`);
    })));
    expect(found).toEqual([]);
  }, 60_000);
}

test('an orange lamp gives peach, a red and a pink one pink, a yellow one yellow: over every base colour, and nothing olive or brown', () => {
  const tile = (seed: string, hue: number): string => hexOf(liveStep(input(BUILT_IN[0]!, seed, 'light', { seed: lampSeed({ hue, strength: 2 }) }))!.tokens, '--tile-on-bg');
  for (const seed of BASES) {
    for (const [hue, least, most] of [[0, -20, 10], [330, -20, 10], [15, 40, 65], [30, 40, 65], [45, 65, 100]] as const) {
      const seen = tile(seed, hue);
      expect(hueOf(seen), `${seed} ${hue} ${seen}`).toBeGreaterThan(least);
      expect(hueOf(seen), `${seed} ${hue} ${seen}`).toBeLessThan(most);
      expect(fullness(seen), `${seed} ${hue} ${seen}`).toBeGreaterThan(0.035);
    }
  }
});

test('the morning of the sky is peach, in what is filled in beforehand and in the theme to begin with', () => {
  const morning = { from: 'morning', to: 'morning', share: 0 } as const;
  for (const [file, colours, seeds] of [[BUILT_IN[0]!, SKY_FILLED, BASES], [SKY_THEME.file, SKY_THEME.live.seed!, [SKY_THEME.file.seed!]]] as const) for (const seed of seeds) {
    const seen = hexOf(liveStep(input(file, seed, 'light', { seed: seedBetween(colours, morning) }, false))!.tokens, '--tile-on-bg');
    expect(hueOf(seen), `${seed} ${seen}`).toBeGreaterThan(40);
    expect(hueOf(seen), `${seed} ${seen}`).toBeLessThan(65);
    expect(fullness(seen), `${seed} ${seen}`).toBeGreaterThan(0.035);
  }
});

test('over every base colour a whole sunrise and sunset goes in small steps, also where the grounds keep clear of an alarm', () => {
  const lab = (hex: string): number[] => [...labOf(hex)];
  for (const seed of BASES) for (const colours of [SKY_FILLED, SKY_THEME.live.seed!]) for (const to of ['day', 'night'] as const) {
    let before: Tokens | null = null;
    for (const [i, { stand }] of skyTurn({ at: 0, to }).entries()) {
      const asked = input(BUILT_IN[0]!, seed, 'light', { seed: seedBetween(colours, stand) }, false);
      const tokens = liveStep(asked)?.tokens ?? computeLook(asked.style, asked.settings, false);
      for (const name of ['--tile-bg', '--tile-on-bg', '--flow-bg', '--c-surface', '--c-primary']) {
        if (!before) continue;
        const [now, old] = [lab(hexOf(tokens, name)), lab(hexOf(before, name))];
        expect(Math.hypot(...now.map((v, n) => v - old[n]!)), `${seed} to ${to}, step ${i}: ${name} ${hexOf(before, name)} ${hexOf(tokens, name)}`).toBeLessThan(0.05);
      }
      before = tokens;
    }
  }
}, 60_000);
