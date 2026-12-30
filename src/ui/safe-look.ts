import { applyTokens, resolveMode } from '../theme/engine';
import { liveStep } from '../theme/live';
import { computeLook } from '../theme/styles';
import type { ShownSettings } from '../theme/types';
import { RUSTIG_STYLE } from './apply-theme';

/** Worked out last: the windows and parts of the page that are there together all have the same. */
let last: { key: string; tokens: Record<string, string> } | null = null;

/**
 * Rustig's values on one element and all within it: the danger question, the pairing screen and the theme panel
 * always look and work the same, whatever theme the page shows. Same colour and light or dark as the page. `live`: the base
 * colour the page has at this moment, when that follows something; as much of it as can be read here, and danger and
 * attention stay in the fixed one. The letter is said on the element itself as well: without that it would take over the one
 * of the page it stands in, for that is handed down as it was worked out there.
 */
export function safeLook(host: HTMLElement, settings: ShownSettings, systemPrefersDark: boolean, live: string | null = null): void {
  const key = `${settings.seed} ${resolveMode(settings.mode, systemPrefersDark)} ${settings.density} ${live}`;
  if (last?.key !== key) {
    const followed = live === null ? null : liveStep({ style: RUSTIG_STYLE, settings, dark: systemPrefersDark, live: { seed: live } });
    last = { key, tokens: followed?.tokens ?? computeLook(RUSTIG_STYLE, settings, systemPrefersDark) };
  }
  applyTokens(host, { ...last.tokens, 'font-family': 'var(--font-family)' });
}

/** `#veilig` (or `#safe`) after the address: this time the dashboard opens in Rustig, so a theme can be changed back. */
export function isSafeAddress(hash: string): boolean {
  return /^#(veilig|safe)$/i.test(hash);
}
