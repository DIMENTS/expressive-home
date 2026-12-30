import { css, html, nothing, type TemplateResult } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import type { IconName } from '../icons/icons';
import { ChoiceBase, type ChoiceOption } from '../parts/choice-group';
import '../parts/icon';
import '../parts/note';
import { sharedStyles } from '../parts/shared-styles';

/** `widget`: drawn by code of its own, and a choice of the house instead of the theme. */
export interface FaceOption extends ChoiceOption { widget?: true }

/**
 * What the tiles of a kind are drawn with, when there is an own widget that can: one group of radio buttons under two
 * headings, what belongs to the theme and what the house has with every theme. `notes` say what holds for the widgets, and
 * why one cannot be chosen; they belong to the group.
 */
export class MhFaceList extends ChoiceBase {
  static override properties = { ...ChoiceBase.properties, t: { attribute: false }, notes: { attribute: false } };

  declare t: Translate;
  declare options: FaceOption[];
  declare notes: readonly { icon: IconName; text: string }[];

  constructor() {
    super();
    this.t = dutch;
    this.notes = [];
  }

  static override styles = [sharedStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .heading { margin: var(--space-12) 0 var(--space-4); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); color: var(--c-primary); }
    .option {
      cursor: pointer; display: flex; align-items: center; gap: var(--space-12); min-height: var(--radio-height);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); border-radius: var(--shape-sm);
      --icon-size: var(--icon-l);
    }
    .words { min-width: 0; overflow-wrap: anywhere; }
    .option > mh-icon { flex: none; color: var(--c-outline); }
    .option[aria-checked="true"] > mh-icon { color: var(--c-primary); }
    .option[aria-disabled="true"] { cursor: default; opacity: var(--state-disabled-content); }
    .drawn { padding: var(--space-6) 0; }
    small { display: block; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .badge { display: inline-flex; align-items: center; gap: var(--space-6); margin: var(--space-4) 0; padding: var(--space-4) var(--space-12); border-radius: var(--shape-lg);
      background: var(--c-tertiary-container); color: var(--c-on-tertiary-container); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); --icon-size: var(--icon-s); }
    .badge mh-icon { flex: none; }
  `];

  private renderPart(part: 'theme' | 'own', heading: string): TemplateResult {
    const { t } = this;
    // what every widget has in common is said once to who hears it, and stands with each of them for who sees it
    return html`<div role="group" aria-labelledby=${part} aria-describedby=${part === 'own' ? 'help' : nothing}><p class="heading" id=${part}>${heading}</p>${this.options.map((option, index) => {
      if ((option.widget === true) !== (part === 'own')) return nothing;
      const icon = html`<mh-icon name=${option.id === this.value ? 'radio_button_checked' : 'radio_button_unchecked'}></mh-icon>`;
      return this.renderOption(option, index, option.widget ? html`${icon}<span class="words drawn">${option.label}<small>${t('tileWidget.help')}</small>
        <span class="badge"><mh-icon name="code"></mh-icon><span>${t('tileWidget.badge')}</span></span></span>` : html`${icon}<span class="words">${option.label}</span>`);
    })}</div>`;
  }

  override render() {
    const { t, notes } = this;
    return html`<div role="radiogroup" aria-label=${this.label} aria-describedby=${notes.length > 0 ? notes.map((_, at) => `note-${at}`).join(' ') : nothing}>
        ${this.renderPart('theme', t('tileWidget.fromTheme'))}${this.renderPart('own', t('tileWidget.heading'))}</div>
      <span id="help" hidden>${t('tileWidget.help')}. ${t('tileWidget.badge')}</span>
      ${notes.map(({ icon, text }, at) => html`<mh-note id=${`note-${at}`} icon=${icon}>${text}</mh-note>`)}`;
  }
}

if (!customElements.get('mh-face-list')) customElements.define('mh-face-list', MhFaceList);

declare global {
  interface HTMLElementTagNameMap { 'mh-face-list': MhFaceList }
}
