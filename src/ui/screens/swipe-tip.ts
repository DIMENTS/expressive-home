import { LitElement, css, html } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import { sharedStyles } from '../parts/shared-styles';
import { pixels } from '../pixels';
import '../parts/button';
import '../parts/icon';

/**
 * Says on a phone that a finger across the page opens another dashboard. It lies above the bar at the bottom until
 * "Begrepen" (`swipe-tip-ok`); whoever shows it takes it away and does not show it again. It is not read by itself: with a
 * screen reader such a finger does something else. The page ends as much later as it is high, so that nothing stays under
 * it, and `swipe-tip-height` { height } says how high that is. A finger can do on the tip what it says, but not on its button.
 */
export class MhSwipeTip extends LitElement {
  static override properties = { t: { attribute: false } };

  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  private measured: ResizeObserver | null = null;

  constructor() {
    super();
    this.t = dutch;
  }

  static override styles = [sharedStyles, css`
    :host { display: block; }
    /* above the bar, as a short message, which lies over it */
    .tip {
      position: fixed; z-index: var(--layer-swipe-tip); bottom: calc(var(--nav-bar-height) + env(safe-area-inset-bottom) + var(--space-12));
      left: calc(env(safe-area-inset-left) + var(--page-pad)); right: calc(env(safe-area-inset-right) + var(--page-pad));
      display: flex; flex-wrap: wrap; align-items: center; padding: var(--space-10) var(--space-8) var(--space-10) var(--space-16);
      border-radius: var(--snackbar-radius); background: var(--snackbar-bg); color: var(--snackbar-fg); box-shadow: var(--shadow-overlay);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); --icon-size: var(--icon-l);
      animation: come var(--motion-spatial);
    }
    @keyframes come { from { opacity: 0; transform: translateY(var(--onboarding-rise)); } }
    /* with large letters the button goes under the text, before that is squeezed */
    .say { flex: 1 1 calc(10 * var(--type-label-m-size)); min-width: 0; display: flex; align-items: center; gap: var(--space-12); }
    .say > span { min-width: 0; overflow-wrap: anywhere; }
    mh-button {
      flex: none; margin-inline-start: auto; --button-text-fg: var(--snackbar-action);
      /* seen on this ground, and clear of the text beside it */
      --focus-color: var(--snackbar-action); --focus-offset: calc(-1 * var(--focus-width));
    }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    void this.updateComplete.then(() => this.follow());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.measured?.disconnect();
    this.measured = null;
  }

  private follow(): void {
    const tip = this.shadowRoot?.querySelector('.tip');
    if (!tip || !this.isConnected) return;
    const tell = () => {
      const { height } = tip.getBoundingClientRect();
      this.style.setProperty('height', pixels(height));
      this.dispatchEvent(new CustomEvent('swipe-tip-height', { detail: { height }, bubbles: true, composed: true }));
    };
    tell();
    this.measured?.disconnect();
    if (typeof ResizeObserver === 'undefined') return;
    this.measured = new ResizeObserver(tell);
    this.measured.observe(tip, { box: 'border-box' });
  }

  override render() {
    const { t } = this;
    return html`<div class="tip" role="note" data-swipes-too>
      <div class="say"><mh-icon name="swipe"></mh-icon><span>${t('swipe.tip')}</span></div>
      <mh-button variant="text" data-own-swipe @click=${() => this.dispatchEvent(new CustomEvent('swipe-tip-ok', { bubbles: true, composed: true }))}>${t('swipe.tipOk')}</mh-button>
    </div>`;
  }
}

if (!customElements.get('mh-swipe-tip')) customElements.define('mh-swipe-tip', MhSwipeTip);

declare global {
  interface HTMLElementTagNameMap { 'mh-swipe-tip': MhSwipeTip }
}
