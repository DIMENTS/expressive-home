import { LitElement, css, html, nothing } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/button';
import '../parts/dialog';

/**
 * Asked once on a small square screen, where there are dashboards for a small panel: which of those it is, or none.
 * Reports `panel-chosen` { id }, null for the usual view.
 */
export class MhPanelAsk extends LitElement {
  static override properties = { open: { type: Boolean }, panels: { attribute: false }, t: { attribute: false } };
  declare open: boolean;
  declare panels: readonly { id: string; name: string }[];
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;

  constructor() {
    super();
    this.open = false;
    this.panels = [];
    this.t = dutch;
  }

  static override styles = [sharedStyles, css`
    .choices { display: grid; gap: var(--space-8); margin-top: var(--space-16); --button-height: var(--target-min); }
  `];

  private choose(id: string | null): void {
    this.dispatchEvent(new CustomEvent('panel-chosen', { detail: { id }, bubbles: true, composed: true }));
  }

  override render() {
    const { t } = this;
    return html`<mh-dialog form ?open=${this.open} heading=${t('pages.ask')} @cancel=${(e: Event) => { e.stopPropagation(); this.choose(null); }}>${this.open || this.hasUpdated ? html`${t('pages.askText')}
      <div class="choices">${this.panels.map(({ id, name }) => html`<mh-button variant="tonal" @click=${() => this.choose(id)}>${name}</mh-button>`)}
        <mh-button variant="text" data-autofocus @click=${() => this.choose(null)}>${t('pages.usual')}</mh-button></div>` : nothing}</mh-dialog>`;
  }
}

if (!customElements.get('mh-panel-ask')) customElements.define('mh-panel-ask', MhPanelAsk);

declare global {
  interface HTMLElementTagNameMap { 'mh-panel-ask': MhPanelAsk }
}
