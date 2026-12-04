import { LitElement, css, html } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/button';
import '../parts/icon';

/**
 * The bar at the top of a dashboard on a phone while tiles are made wider or narrower: what a tap does, and "Klaar"
 * (`sizing-done`). It stays in view while scrolling, as the bar of the edit mode.
 */
export class MhSizingBar extends LitElement {
  static override properties = { t: { attribute: false } };

  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;

  constructor() {
    super();
    this.t = dutch;
  }

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    .bar {
      position: sticky; top: var(--space-8); z-index: var(--layer-edit-bar); display: flex; align-items: center; gap: var(--space-12);
      min-height: var(--edit-bar-height); margin: 0 0 var(--space-16); padding: var(--space-8) var(--space-8) var(--space-8) var(--space-16);
      border-radius: var(--edit-bar-radius); background: var(--edit-bar-bg); color: var(--edit-bar-fg); box-shadow: var(--shadow-overlay);
      --icon-size: var(--icon-l);
      --button-text-fg: var(--edit-bar-fg);
    }
    .title { flex: 1 1 0; min-width: 0; display: grid; outline: none; }
    .title b { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; }
    .title span { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    mh-button { flex: none; }
  `];

  /** The focus goes to what the bar says, so a screen reader reads it. */
  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector<HTMLElement>('.title')?.focus(options);
  }

  /**
   * The room the page keeps at its top while the bar is there: the bar with the gap above and below it, and the
   * padding above a tile (the first of its values), so a tile whose button has the focus stays wholly below it.
   */
  room(): number {
    const bar = this.shadowRoot?.querySelector<HTMLElement>('.bar');
    if (!bar) return 0;
    const style = getComputedStyle(bar);
    const px = (value: string): number => parseFloat(value) || 0;
    return px(style.top) + bar.getBoundingClientRect().height + px(style.marginBottom) + px(style.getPropertyValue('--tile-pad'));
  }

  override render() {
    const { t } = this;
    return html`<div class="bar" role="toolbar" aria-label=${t('sizing.title')}>
      <mh-icon name="fit_width"></mh-icon>
      <div class="title" tabindex="-1"><b>${t('sizing.title')}</b><span>${t('sizing.hint')}</span></div>
      <mh-button @click=${() => this.dispatchEvent(new CustomEvent('sizing-done', { bubbles: true, composed: true }))}>${t('edit.done')}</mh-button>
    </div>`;
  }
}

if (!customElements.get('mh-sizing-bar')) customElements.define('mh-sizing-bar', MhSizingBar);

declare global {
  interface HTMLElementTagNameMap { 'mh-sizing-bar': MhSizingBar }
}
