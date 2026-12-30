import { css, html, nothing } from 'lit';
import type { MessageKey, Translate } from '../../i18n';
import { coloursOf } from '../../theme/legible';
import { SETTABLE_ROLES } from '../../theme/values/kinds';
import '../parts/slider';
import '../parts/text-field';

// Choosing one colour of a theme: a colour role, or a colour of its own with how much of it there is. For a fixed value
// and for the colour of one moment alike.

const ROLE_WORDS = new Map(SETTABLE_ROLES.map((role) => [`c-${role}`, `values.role.c-${role}`]));

/** A colour as the browser reads it, for the little swatch: the first colour a value can show. */
export function swatchOf(value: string | undefined, tokens: Record<string, string>): string {
  const colour = value === undefined ? null : coloursOf(value, tokens)?.[0];
  if (!colour) return 'transparent';
  const channel = (v: number): number => Math.round(v * 255);
  return `rgb(${channel(colour.r)} ${channel(colour.g)} ${channel(colour.b)} / ${Math.round(colour.a * 1000) / 1000})`;
}

/** The colour of each swatch through the CSSOM: the page allows no style attributes. */
export function paintSwatches(root: ParentNode): void {
  for (const swatch of root.querySelectorAll<HTMLElement>('i[data-colour]')) swatch.style.setProperty('--swatch', swatch.dataset['colour'] ?? 'transparent');
}

/** The first colour of a value in six digits, without how much of it there is. */
function hexOf(shown: string, tokens: Record<string, string>): string {
  const written = /^#[0-9a-f]{6}/i.exec(shown)?.[0];
  if (written) return written;
  const colour = coloursOf(shown, tokens)?.[0];
  return colour ? `#${[colour.r, colour.g, colour.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}` : '#000000';
}

/** A hex colour with see-through: fully solid stays six digits. */
function withAlpha(hex: string, alpha: number): string {
  const share = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
  return share === 255 ? hex.toLowerCase() : `${hex.toLowerCase()}${share.toString(16).padStart(2, '0')}`;
}

export interface ColourPick {
  t: Translate;
  /** What the colour is of, in front of the name of each field. */
  label: string;
  shown: string;
  tokens: Record<string, string>;
  /** Only a colour of its own: a role cannot be another role. */
  plain: boolean;
  /** What is being typed as its code; null shows the colour. */
  typing: string | null;
  choose(raw: string): void;
  type(text: string): void;
}

export function renderColourPick({ t, label, shown, tokens, plain, typing, choose, type }: ColourPick) {
  const hex = hexOf(shown, tokens);
  const alpha = /^#[0-9a-f]{8}$/i.test(shown) ? parseInt(shown.slice(7, 9), 16) / 255 : 1;
  return html`<div class="picker">
      ${plain ? nothing : html`<h3>${t('values.roles')}</h3><div class="roles" role="group" aria-label=${t('values.roles')}>
        ${SETTABLE_ROLES.map((role) => `c-${role}`).map((role) => html`<button class="role" aria-pressed=${shown === `var(--${role})` ? 'true' : 'false'}
          @click=${() => choose(`var(--${role})`)}><i data-colour=${swatchOf(tokens[`--${role}`], tokens)}></i>${t(ROLE_WORDS.get(role) as MessageKey)}</button>`)}</div>`}
      <h3>${t('values.own')}</h3>
      <mh-text-field label=${`${label}: ${t('values.hex')}`} help=${t('values.hexHelp')} .value=${typing ?? hex} maxlength=${9}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); type(e.detail?.value ?? ''); }}></mh-text-field>
      <mh-slider label=${`${label}: ${t('values.alpha')}`} .fraction=${alpha} valueText=${`${Math.round(alpha * 100)}%`}
        @commit=${(e: CustomEvent<{ fraction: number }>) => { e.stopPropagation(); choose(withAlpha(hex, e.detail.fraction)); }}></mh-slider>
    </div>`;
}

export const colourPickStyles = css`
  .role:focus-visible, .option:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  .role i { display: block; width: var(--icon-l); height: var(--icon-l); border-radius: var(--shape-full); background: var(--swatch, transparent); box-shadow: inset 0 0 0 var(--section-menu-divider) var(--c-outline-variant); }
  .picker { flex: 1 1 100%; display: grid; gap: var(--space-12); padding: var(--space-14); border-radius: var(--sheet-cell-radius); background: var(--c-surface-container-highest); }
  .roles, .options { display: flex; flex-wrap: wrap; gap: var(--space-8); }
  .role, .option {
    all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); padding: 0 var(--space-12) 0 var(--space-8);
    border-radius: var(--shape-full); background: var(--sheet-bg); cursor: pointer; font-size: var(--type-label-m-size); font-weight: var(--weight-strong);
  }
  .option { padding: 0 var(--space-14); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .role[aria-pressed="true"], .option[aria-pressed="true"] { background: var(--choice-on-bg); color: var(--choice-on-fg); }
`;
