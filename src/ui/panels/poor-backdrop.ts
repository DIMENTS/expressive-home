import { html, nothing } from 'lit';
import type { Translate } from '../../i18n';
import '../parts/button';
import '../parts/note';

/** The open dashboard whose photo has a veil that is too weak in the look shown now; `reachable`: its window can be opened from here. */
export interface PoorBackdrop { name: string; reachable: boolean }

/** The line that says so in the windows of a theme. The photo is of the dashboard, so no theme mends it: the button asks for its window with `open-backdrop`. */
export const poorBackdropNote = (poor: PoorBackdrop | null, t: Translate) => (poor === null ? nothing : html`<mh-note icon="wallpaper">${t('backdrop.poor', { name: poor.name })}
  ${poor.reachable ? html`<mh-button class="to-backdrop" variant="text" @click=${(event: Event) => {
    event.currentTarget!.dispatchEvent(new CustomEvent('open-backdrop', { detail: { kind: 'board' }, bubbles: true, composed: true }));
  }}>${t('backdrop.goTo')}</mh-button>` : nothing}</mh-note>`);
