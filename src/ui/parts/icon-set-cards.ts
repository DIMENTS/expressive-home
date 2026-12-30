import { css, html, type PropertyValues } from 'lit';
import { ICON_SETS, type IconSet } from '../../theme/picks';
import { iconSetState, onIcons } from '../icons/active';
import { ICONS, type IconName } from '../icons/icons';
import { SET_COUNTS } from '../icons/sets/index';
import { CardChoice, cardStyles } from './card-choice';
import './icon';
import { sharedStyles } from './shared-styles';

export const MATERIAL = 'material';
type SetChoice = IconSet | typeof MATERIAL;
/** The sets under the names they have themselves. */
const NAMES: Readonly<Record<SetChoice, string>> = { material: 'Material', phosphor: 'Phosphor', lucide: 'Lucide', tabler: 'Tabler' };
const EXAMPLES: readonly IconName[] = ['lightbulb', 'mode_fan', 'thermostat', 'lock', 'local_laundry_service', 'power'];
const TOTAL = Object.keys(ICONS).length;

/** The sets of icons to choose from, each with six of its icons and how many of ours it has. Reports `change` with { value }: 'material' or a set. */
export class MhIconSetCards extends CardChoice {
  private stop: (() => void) | null = null;

  static override styles = [sharedStyles, cardStyles, css`
    .icons { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-8); justify-items: center; padding-bottom: var(--space-4); --icon-size: var(--icon-l); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.stop = onIcons(() => this.requestUpdate());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop?.();
    this.stop = null;
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (this.options.length === 0 || changed.has('t')) this.options = [MATERIAL, ...ICON_SETS].map((id) => ({ id, label: NAMES[id as SetChoice] }));
  }

  private noteOf(set: SetChoice): string {
    if (set === MATERIAL) return this.t('style.asNow');
    const state = iconSetState(set);
    // nobody asked for it until its own icons are drawn, which is about now
    if (state === 'broken') return this.t('style.iconsFailed');
    return state === 'ready' ? this.t('style.iconsCount', { count: SET_COUNTS[set], total: TOTAL }) : this.t('style.iconsWait');
  }

  override render() {
    return html`<div class="group" role="radiogroup" aria-label=${this.label}>${this.options.map((option, index) => {
      const note = this.noteOf(option.id as SetChoice);
      return this.renderOption({ ...option, label: `${option.label}, ${note}` }, index, html`<span class="icons">${EXAMPLES.map((name) => html`<mh-icon name=${name} set=${option.id}></mh-icon>`)}</span>
        <span class="title">${option.label}</span><span class="note">${note}</span>`);
    })}</div>`;
  }
}

if (!customElements.get('mh-icon-set-cards')) customElements.define('mh-icon-set-cards', MhIconSetCards);

declare global {
  interface HTMLElementTagNameMap { 'mh-icon-set-cards': MhIconSetCards }
}
