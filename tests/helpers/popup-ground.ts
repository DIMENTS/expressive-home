import { TEXT_PAIRS, legibility, type Pair } from '../../src/theme/legible';
import type { ThemeFile } from '../../src/theme/look';
import { computeLook, sectionLook, styleOf } from '../../src/theme/styles';
import '../../src/ui/parts/popup';

// A theme chooses its letters to go with its own page and sections. A pop-up is a window: it has the ground of a window
// under what it shows, also where a theme makes the page dark in light mode. What cannot be read there is found here.

const css = (): string => {
  const flat = (styles: unknown): string => (Array.isArray(styles) ? styles.map(flat).join('\n') : String((styles as { cssText?: string }).cssText ?? ''));
  return flat((customElements.get('mh-popup') as unknown as { styles: unknown }).styles).replace(/\/\*[\s\S]*?\*\//g, '');
};
/** The custom properties that the rules with exactly this selector set. */
const set = (selector: string): Record<string, string> => Object.fromEntries([...css().matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((rule) => rule[1]!.trim() === selector)
  .flatMap((rule) => [...rule[2]!.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((line) => [line[1]!, line[2]!.replace(/\s*!important$/, '').trim()])));

/** A percentage from a token filled in, as only the browser itself works that out. */
const filled = (value: string, tokens: Record<string, string>): string => value.replace(/var\((--[\w-]+)\)/g, (whole, name: string) => (/^\d+%$/.test(tokens[name] ?? '') ? tokens[name]! : whole));

const FRAMELESS = 'slot:not([name])::slotted(mh-section[frameless])';
const GROUND = '--ground';

/** What of these cannot be read, in light and dark, with and without a colour of the section. */
function poor(themes: readonly ThemeFile[], pairs: readonly Pair[], frameless: boolean): string[] {
  const failures: string[] = [];
  for (const file of themes) {
    for (const mode of ['light', 'dark'] as const) {
      for (const own of [null, '#1d4ed8', '#b5452b']) {
        const style = styleOf(file);
        const page = computeLook(style, { seed: file.seed ?? '#3b6939', mode, density: 'comfortable' }, false);
        const tokens = {
          ...page,
          // of the window, so never in the colour of the section
          [GROUND]: set(':host')['--_bg']!.replace(/^var\((.*)\)$/, (_, name: string) => page[name]!),
          ...(own === null ? {} : sectionLook(style, own, mode)),
          ...(frameless ? Object.fromEntries(Object.entries(set(FRAMELESS)).map(([name, value]) => [name, filled(value, page)])) : {}),
        };
        for (const { id, ratio, ok } of legibility(tokens, pairs)) if (!ok) failures.push(`${file.name} ${mode} ${own ?? '-'} ${id} ${ratio}`);
      }
    }
  }
  return failures;
}

/** What a section without a frame puts straight on the window. */
export const poorHeads = (themes: readonly ThemeFile[]): string[] => poor(themes, [
  { id: 'title', fg: '--section-fg', stack: [GROUND], min: 4.5 },
  { id: 'count', fg: '--section-count-fg', stack: [GROUND], min: 4.5 },
], true);

/** A tile that cannot be reached, through which its ground is seen, in such a section. */
export const poorUnreachable = (themes: readonly ThemeFile[]): string[] => poor(themes, [
  { id: 'name', fg: '--tile-fg', stack: ['--tile-unavailable-bg', GROUND], min: 4.5 },
  { id: 'state', fg: '--tile-state-fg', stack: ['--tile-unavailable-bg', GROUND], min: 4.5 },
], true);

/** The pairs of the page with something of a section in them, on the ground of the window. */
export const inPopup: readonly Pair[] = TEXT_PAIRS.filter((pair) => pair.stack.includes('--page-bg') && pair.stack.some((name) => name.startsWith('--section')))
  .map((pair) => ({ ...pair, stack: pair.stack.map((name) => (name === '--page-bg' ? GROUND : name)) }));

/** Sections with a frame, tiles and the hero; and tiles without the frame, which have the ground of a section of their own. */
export const poorRest = (themes: readonly ThemeFile[]): string[] => [...poor(themes, inPopup, false), ...poor(themes, [
  { id: 'tile', fg: '--tile-fg', stack: ['--tile-frameless-bg', GROUND], min: 4.5 },
  { id: 'tile-state', fg: '--tile-state-fg', stack: ['--tile-frameless-bg', GROUND], min: 4.5 },
], true)];
