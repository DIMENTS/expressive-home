import { LitElement, css, html, nothing } from 'lit';
import { assetName } from '../../files/resolve';
import { t as dutch, type Translate } from '../../i18n';
import { shownSeed, type LookRole } from '../../theme/choose';
import { BUILT_IN, type ThemeFile } from '../../theme/look';
import type { Mode } from '../../theme/types';
import type { FilesContext } from '../app/context';
import { themeName, themeNote } from '../model/look-view';
import { photoFile } from '../model/photo-file';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles } from './panel-styles';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/look-picker';
import '../parts/sheet';

/**
 * The look of one dashboard: like the house, or a theme of its own for every device that opens it, and the photo behind it.
 * Reports `board-theme` with { theme: an id, or null for like the house }, and `open-backdrop` { kind: 'board' } for that photo.
 */
export class MhBoardLookPanel extends LitElement {
  static override properties = {
    t: { attribute: false },
    open: { type: Boolean },
    name: { type: String },
    theme: { attribute: false },
    themes: { attribute: false },
    role: { type: String },
    seed: { type: String },
    mode: { type: String },
    files: { attribute: false },
    backdrop: { attribute: false },
    reachable: { attribute: false },
  };

  declare t: Translate;
  declare open: boolean;
  declare name: string;
  /** The theme of this dashboard; null: like the house. */
  declare theme: string | null;
  declare themes: readonly ThemeFile[];
  declare role: LookRole;
  declare seed: string;
  declare mode: Mode;
  /** The files of the house, for the photos of the themes and for the one behind the dashboard; undefined where nothing is known of them. */
  declare files: FilesContext | undefined;
  /** The photo that was chosen behind the dashboard, or behind all of them, by the name of its file; null: none. */
  declare backdrop: string | null;
  /** Whether the window of that photo can be opened from here. */
  declare reachable: boolean;

  constructor() {
    super();
    this.t = dutch;
    this.open = false;
    this.name = '';
    this.theme = null;
    this.themes = BUILT_IN;
    this.role = 'edit';
    this.seed = '';
    this.mode = 'light';
    this.backdrop = null;
    this.reachable = true;
  }

  static override styles = [sharedStyles, panelStyles, css`
    .stack { display: grid; gap: var(--space-20); }
    .line { margin: var(--space-8) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .row > mh-icon { flex: none; color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .row > .label { overflow-wrap: anywhere; }
  `];

  /** What the cards draw the photos of the themes from: nothing while nobody sees them, for the panel is always there. */
  private get shownFiles(): FilesContext | undefined {
    return this.open ? this.files : undefined;
  }

  private tell(theme: string | null): void {
    this.dispatchEvent(new CustomEvent('board-theme', { detail: { theme }, bubbles: true, composed: true }));
  }

  /** Which photo lies behind the dashboard, and the way to its window where there is one; nothing on a page without files. */
  private renderBackdrop() {
    const { t, files, backdrop } = this;
    if (!files || files.source.where === 'none') return nothing;
    const title = t('backdrop.title');
    return html`<section class="backdrop"><h3>${title}</h3><div class="row"><mh-icon name="wallpaper"></mh-icon>
      <span class="label">${backdrop === null ? t('backdrop.noPhoto') : photoFile(files, backdrop)?.name ?? assetName(backdrop)}</span>
      ${this.reachable ? html`<mh-button variant="tonal" small label=${t('valueSlots.changeOf', { name: title })}
        @click=${() => { this.dispatchEvent(new CustomEvent('open-backdrop', { detail: { kind: 'board' }, bubbles: true, composed: true })); }}>${t('tileSettings.change')}</mh-button>` : nothing}</div></section>`;
  }

  override render() {
    const t = this.t;
    const like = this.role === 'own' ? t('boardLook.likeOthers') : t('boardLook.likeHouse');
    return html`<mh-sheet .t=${t} ?open=${this.open} heading=${t('boardLook.title', { name: this.name })} icon="palette"
      @close=${(e: Event) => { e.stopPropagation(); this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })); }}>
      <div class="stack"><section><h3>${t('boardLook.look')}</h3>
        <mh-choice-group label=${t('boardLook.look')} .value=${this.theme === null ? 'house' : 'own'}
          .options=${[{ id: 'house', label: like, icon: 'home' as const }, { id: 'own', label: t('boardLook.own'), icon: 'palette' as const }]}
          @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.tell(e.detail.value === 'house' ? null : this.theme ?? 'rustig'); }}></mh-choice-group>
        <p class="line">${t(this.role === 'own' ? 'boardLook.helpOwn' : 'boardLook.help')}</p></section>
      ${this.theme === null ? nothing : html`<section><h3>${t('theme.style')}</h3>
        <mh-look-picker label=${t('theme.style')} .value=${this.theme} .files=${this.shownFiles}
          .options=${this.themes.map((file) => ({ id: file.id, label: themeName(file, t), note: themeNote(file, this.role, t), file, seed: shownSeed(file, this.seed) ?? this.seed, mode: this.mode }))}
          @change=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.tell(e.detail.value); }}></mh-look-picker></section>`}
      ${this.renderBackdrop()}
      </div></mh-sheet>`;
  }
}

if (!customElements.get('mh-board-look-panel')) customElements.define('mh-board-look-panel', MhBoardLookPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-board-look-panel': MhBoardLookPanel }
}
