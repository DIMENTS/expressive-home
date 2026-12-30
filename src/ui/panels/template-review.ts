import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import { readTemplate, type ReadTemplate } from '../../templates/check';
import { fixedTexts, stateWordsOf } from '../../templates/fixed-texts';
import type { ForKind, TemplateSlot } from '../../templates/types';
import '../parts/button';
import '../parts/icon';
import '../parts/note';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles, tickRowStyles } from './panel-styles';

export { fixedTexts };

/** Words after each other, as the language of the app does that. */
export const listed = (words: readonly string[], t: Translate): string => new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(words);
/** Kinds of tiles by their names; '' when it is any of them. */
export const kindWords = (kinds: readonly ForKind[], t: Translate): string =>
  (kinds.includes('any') ? '' : listed(kinds.map((kind) => t(`css.kind.${kind as Exclude<ForKind, 'any'>}`)), t));

/** The warning about the words for a state or an alarm that a template says itself, all of them in one; null when there are none. */
export function saysState(name: string, read: ReadTemplate, t: Translate): string | null {
  const words = stateWordsOf(read);
  return words.length === 0 ? null : t('pack.in.says', { name, words: listed(words.map((word) => `‘${word}’`), t) });
}

/**
 * What is in a template of somebody else, for whoever has to say yes to it: what it says itself, with a warning where
 * that is a word of a state or an alarm, the devices it asks for, its whole text, and whether its CSS may do everything
 * on this device. All of it is shown as text alone. Reports
 * `template-yes` { css }, `template-css` { on } where nothing is asked any more, and `template-open` for the editor.
 */
export class MhTemplateReview extends LitElement {
  static override properties = {
    t: { attribute: false },
    text: { attribute: false },
    stand: { type: String },
    here: { type: Boolean },
    changed: { type: Boolean },
    allowed: { attribute: false },
    editor: { type: Boolean },
    ticked: { state: true },
  };

  declare t: Translate;
  /** The template as it is written. */
  declare text: string;
  /** `ask`: a yes can be given; `away`: only at home; `look`: none is needed. */
  declare stand: 'ask' | 'away' | 'look';
  /** It works on this device already, which kept it away from home. */
  declare here: boolean;
  /** It is another text than the one that was shown before. */
  declare changed: boolean;
  /** Whether its CSS may do everything on this device; null where nobody says so. Only for who looks: a question begins without. */
  declare allowed: boolean | null;
  /** There is an editor to open it in. */
  declare editor: boolean;
  private declare ticked: boolean;

  constructor() {
    super();
    this.t = dutch;
    this.text = '';
    this.stand = 'ask';
    this.here = false;
    this.changed = false;
    this.allowed = null;
    this.editor = false;
    this.ticked = false;
  }

  static override styles = [sharedStyles, panelStyles, tickRowStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); min-width: 0; }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    ul { display: grid; gap: var(--space-4); margin: 0; padding: 0; list-style: none; }
    li, pre { margin: 0; padding: var(--space-10) var(--space-14); border-radius: var(--sheet-cell-radius); background: var(--sheet-row-bg); overflow-wrap: anywhere; }
    li { font-size: var(--type-label-m-size); line-height: var(--type-body-l-line); }
    li small { font-size: var(--type-body-s-size); color: var(--c-on-surface-variant); }
    pre { font-family: var(--share-code-font); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); white-space: pre-wrap; }
    .warn { margin-top: var(--space-8); --note-bg: var(--pack-mark-ask-bg); --note-fg: var(--pack-mark-ask-fg); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--space-8); }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    // it is for one text
    if (changed.has('text')) this.ticked = false;
  }

  private emit(type: string, detail: unknown = null): void {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  private tick(on: boolean): void {
    if (this.stand === 'look') this.emit('template-css', { on });
    else this.ticked = on;
  }

  override render() {
    const { t, text, stand, here, changed } = this;
    const read = readTemplate(text);
    const texts = fixedTexts(read);
    const { name = '', slots = [], css: own = '' } = read.draft ?? {};
    const said = saysState(name || t('templates.newName'), read, t);
    const asks = stand === 'ask' || (stand === 'look' && this.allowed !== null);
    return html`${changed ? html`<mh-note icon="warning" tone="error" role="alert">${t('templates.review.changed')}</mh-note>` : nothing}
      ${stand === 'look' ? nothing : html`<p>${t('templates.review')}</p>`}
      ${read.template ? nothing : html`<mh-note icon="error" tone="error">${t('templates.broken')}</mh-note>`}
      ${texts.length > 0 ? html`<section><h3>${t('templates.review.texts')}</h3><ul class="texts" role="list">${texts.map((one) => html`<li>${one}</li>`)}</ul>
        ${said === null ? nothing : html`<mh-note class="warn" icon="warning">${said}</mh-note>`}</section>` : nothing}
      ${slots.length > 0 ? html`<section><h3>${t('templates.review.slots')}</h3><ul class="slots" role="list">${slots.map((slot) => this.renderSlot(slot))}</ul></section>` : nothing}
      <section><h3>${t('templates.review.text')}</h3><pre>${text}</pre></section>
      ${asks && own.trim() !== '' ? this.renderCss(stand === 'look' ? this.allowed === true : this.ticked) : nothing}
      ${stand === 'away' ? html`<mh-note icon="home">${here ? html`${t('templates.here')} ` : nothing}${t('templates.waitingAway')}</mh-note>` : nothing}
      ${stand === 'ask' || this.editor ? this.renderActions() : nothing}`;
  }

  private renderSlot({ label, name, kinds, optional }: TemplateSlot) {
    const { t } = this;
    const about = [kindWords(kinds, t), optional ? t('template.slot.optional') : ''].filter(Boolean);
    return html`<li>${label || name}${about.length > 0 ? html` <small>${about.join(' · ')}</small>` : nothing}</li>`;
  }

  private renderCss(on: boolean) {
    const { t } = this;
    return html`<button class="row check" role="checkbox" aria-checked=${on ? 'true' : 'false'} @click=${() => { this.tick(!on); }}>
      <mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon><span class="label">${t('templates.allowCss')} <small>${t('templates.allowCssHelp')}</small></span></button>`;
  }

  private renderActions() {
    const { t, stand, editor } = this;
    return html`<div class="actions">${stand === 'ask' ? html`<mh-button class="yes" @click=${() => { this.emit('template-yes', { css: this.ticked }); }}><mh-icon name="check"></mh-icon>${t('templates.allow')}</mh-button>` : nothing}
      ${editor ? html`<mh-button variant=${stand === 'ask' ? 'text' : 'tonal'} @click=${() => { this.emit('template-open'); }}><mh-icon name="edit"></mh-icon>${t('templates.pasteOpen')}</mh-button>` : nothing}</div>`;
  }
}

if (!customElements.get('mh-template-review')) customElements.define('mh-template-review', MhTemplateReview);

declare global {
  interface HTMLElementTagNameMap { 'mh-template-review': MhTemplateReview }
}
