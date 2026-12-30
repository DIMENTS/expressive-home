import { css, html, nothing, type PropertyValues } from 'lit';
import type { MessageKey } from '../../i18n';
import { assetName } from '../../files/resolve';
import { LETTER_STACKS, ownFamily } from '../../theme/letters';
import { BUNDLED_LETTERS, type BundledLetter } from '../../theme/picks';
import type { FilesContext } from '../app/context';
import { createOwnLetters, MOST_LETTERS, type OwnLetters } from '../own-letters';
import './button';
import { CardChoice, cardStyles } from './card-choice';
import type { ChoiceOption } from './choice-group';
import './icon';
import { watchNear } from './photo';
import { sharedStyles } from './shared-styles';

/** The names of the six, as their makers gave them. */
const MADE_AS: Partial<Record<BundledLetter, string>> = {
  classic: 'Fraunces', mono: 'JetBrains Mono', sleek: 'Outfit', legible: 'Atkinson Hyperlegible Next', rounded: 'Nunito', narrow: 'Oswald',
};
/** The card for headings that says they have the letter of the text. */
export const SAME = 'same';

const isBundled = (id: string): id is BundledLetter => (BUNDLED_LETTERS as readonly string[]).includes(id);

/**
 * The letters to choose from, each with a few words in it: those that come with the app, and those of the house that are in
 * `own`. A card asks for its letter once it is in sight. With `compact` there are only the names, with `same` the first one
 * is that of the text. Reports `change` with { value }: a letter of the app, 'asset:name' or 'same'; and `pick-own` when
 * another one of the house is asked for.
 */
export class MhLetterCards extends CardChoice {
  static override properties = {
    ...CardChoice.properties,
    own: { attribute: false },
    files: { attribute: false },
    behind: { type: String },
    same: { type: Boolean },
    compact: { type: Boolean, reflect: true },
    seen: { state: true },
  };

  /** Letters of the house, as 'asset:name'. */
  declare own: readonly string[];
  /** The files of the house; without them there is nothing to choose from there. */
  declare files: FilesContext | undefined;
  /** The name of the letter that shows where one of the house cannot. */
  declare behind: string;
  declare same: boolean;
  declare compact: boolean;
  /** The cards that were in sight. */
  private declare seen: ReadonlySet<string>;
  private letters: OwnLetters | null = null;
  /** The letters of the house, by the name of their file, that this page has or waits for. */
  private asked: readonly string[] = [];
  /** Tells when a sample gets wider or narrower, as it does once its letter is there. */
  private sizes: ResizeObserver | null = null;
  private readonly watching = new Map<HTMLElement, () => void>();

  constructor() {
    super();
    this.own = [];
    this.files = undefined;
    this.behind = '';
    this.same = false;
    this.compact = false;
    this.seen = new Set();
  }

  static override styles = [sharedStyles, cardStyles, css`
    .sample { font-family: var(--_letter, inherit); font-size: calc(var(--style-sample-size) * var(--_fit, 1)); line-height: var(--type-title-line); overflow: hidden; white-space: nowrap; }
    .words { display: inline-block; vertical-align: top; }
    :host([compact]) .group { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    :host([compact]) .option {
      display: inline-flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); padding: var(--space-4) var(--space-16);
      border-radius: var(--shape-lg); --icon-size: var(--icon-m);
    }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.letters = createOwnLetters(document, () => this.files);
    if (typeof ResizeObserver !== 'undefined') this.sizes = new ResizeObserver((all) => { for (const { target } of all) this.fit(target as HTMLElement); });
    this.letters.onChange(() => this.requestUpdate());
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.sizes?.disconnect();
    this.sizes = null;
    this.letters?.stop();
    this.letters = null;
    for (const stop of this.watching.values()) stop();
    this.watching.clear();
    this.seen = new Set();
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('own') || changed.has('same') || changed.has('t')) {
      this.options = [...(this.same ? [SAME] : []), ...BUNDLED_LETTERS, ...this.own].map((id) => ({ id, label: this.nameOf(id) }));
    }
    this.asked = this.toAsk();
    this.letters?.want(this.asked);
  }

  /** Of those that were in sight no more than a page can hold: the chosen one, then the last ones seen. One that is not there takes no room. */
  private toAsk(): string[] {
    const refs = new Set([this.value, ...[...this.seen].reverse()].filter((ref) => this.own.includes(ref) && this.seen.has(ref)));
    let room = MOST_LETTERS;
    return [...refs].map((ref) => assetName(ref) ?? ref).filter((name) => !this.files?.find(name, 'font') || (room -= 1) >= 0);
  }

  private nameOf(id: string): string {
    return id === SAME ? this.t('style.same') : isBundled(id) ? this.t(`style.letter.${id}` as MessageKey) : assetName(id) ?? id;
  }

  /** What is wrong with a letter of the house; '' while nothing is, or while there is no room to see it. */
  private wrong(ref: string): string {
    const name = assetName(ref);
    const state = name !== null && this.asked.includes(name) ? this.letters?.state(name) : undefined;
    return state === 'broken' ? this.t('style.fontBroken') : state === 'missing' ? this.t('style.fontMissing', { name: name!, letter: this.behind }) : '';
  }

  private noteOf(id: string): string {
    if (id === SAME) return '';
    if (isBundled(id)) return this.compact ? '' : MADE_AS[id] ?? this.t('style.asNow');
    return this.wrong(id) || this.t('style.fromFiles');
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    for (const card of this.renderRoot.querySelectorAll<HTMLElement>('.option')) {
      const id = card.dataset['id']!;
      const near = this.seen.has(id);
      if (near) this.look(card, false);
      else if (this.isConnected && !this.watching.has(card)) this.look(card, true);
      // through the CSSOM, for the page allows no style attributes; naming a letter is what makes the browser fetch it
      const letter = !near ? '' : isBundled(id) ? LETTER_STACKS[id] : `"${ownFamily(assetName(id) ?? '')}", ${LETTER_STACKS.sans}`;
      const sample = card.querySelector<HTMLElement>('.sample');
      sample?.style.setProperty('--_letter', letter);
      if (sample) this.sizes?.observe(sample.firstElementChild!);
    }
  }

  /** A sample too wide for its card is as much smaller as that takes; on two lines it says nothing of the letter. */
  private fit(words: HTMLElement): void {
    const sample = words.parentElement!;
    const was = Number(sample.style.getPropertyValue('--_fit') || 1);
    const whole = words.offsetWidth / was;
    if (whole === 0) return;
    // a pixel to spare: a width is told in whole ones
    const now = Math.min(1, (sample.clientWidth - 1) / whole);
    if (Math.abs(now - was) > 0.01) sample.style.setProperty('--_fit', String(now));
  }

  protected override spread(): void {
    super.spread();
    for (const words of this.renderRoot.querySelectorAll<HTMLElement>('.words')) this.fit(words);
  }

  /** Whether a card is in sight counts until it is; from then on it stays: what goes out of sight and comes back is not asked for again. */
  private look(card: HTMLElement, on: boolean): void {
    if (on) this.watching.set(card, watchNear(card, (near) => { if (near) this.seen = new Set([...this.seen, card.dataset['id']!]); }));
    else {
      this.watching.get(card)?.();
      this.watching.delete(card);
    }
  }

  private renderCard(option: ChoiceOption, index: number) {
    const note = this.noteOf(option.id);
    const label = note ? `${option.label}, ${note}` : option.label;
    return this.renderOption({ ...option, label }, index, this.compact
      ? html`${option.id === this.value ? html`<mh-icon name="check"></mh-icon>` : nothing}<span class="title">${option.label}</span>${note ? html`<span class="note">${note}</span>` : nothing}`
      : html`<span class="sample" aria-hidden="true"><span class="words">${this.t('style.sample')}</span></span><span class="title">${option.label}</span><span class="note">${note}</span>`);
  }

  override render() {
    return html`<div class="group" role="radiogroup" aria-label=${this.label}>${this.options.map((option, index) => this.renderCard(option, index))}</div>
      ${this.files ? html`<mh-button class="pick-own" variant="text" @click=${() => this.tell('pick-own')}>${this.t('style.pickFont')}</mh-button>` : nothing}`;
  }
}

if (!customElements.get('mh-letter-cards')) customElements.define('mh-letter-cards', MhLetterCards);

declare global {
  interface HTMLElementTagNameMap { 'mh-letter-cards': MhLetterCards }
}
