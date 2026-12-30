import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { CHOICE, complete, completeCondition, tagAt, type Completion, type CompletionItem } from '../../value-text/complete';
import { readWhen } from '../../value-text/condition';
import { checkComparisons, checkLength, checkNames, placed, sayError, type TextProblem } from '../../value-text/errors';
import { fillText } from '../../value-text/evaluate';
import { CHOICE_WORD, parseValueText, tagsOf, type Parsed, type Place } from '../../value-text/parse';
import type { ValueScope } from '../../value-text/scope';
import type { ValuePlace } from '../../value-text/types';
import type { IconName } from '../icons/icons';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/icon';

/** How long a value can be in the making before it counts as a mistake. */
const PATIENCE_MS = 1000;

/** A condition as a text that is only its choice, with its places as they are in the condition. */
function conditionIn(text: string): Parsed {
  const read = readWhen(text);
  if (!read.ok) return read;
  return { ok: true, plain: null, names: [...read.names], nodes: [{ type: 'choice', branches: [{ when: read.when, then: [] }], at: { from: 0, to: text.length } }] };
}

const pixels = (length: number): string => `${Math.round(length)}px`;

/** What is used most, for a button of its own where the text can have it. */
const TOOLS: readonly string[] = ['greeting', 'time', 'date'];

/** How it works, with seven examples that are the same in every language. */
const HELP: readonly (readonly [MessageKey, readonly string[]])[] = [
  ['valueText.help.value', ['{time}', '{net}']],
  ['valueText.help.format', ['{net:number}', '{day:upper}']],
  ['valueText.help.choice', ['{if hour < 12}{day}{else}{time}{end}']],
  ['valueText.help.reach', ['{if lamp.onoff}{lamp}{end}']],
  ['valueText.help.brace', ['{{day}}']],
];

/** How the list to fill in from looks, which lies over the text in whatever is around it. */
export const listStyles = css`
  .list {
    position: absolute; z-index: var(--layer-menu); left: var(--_x, 0); top: var(--_y, 100%); width: min(var(--field-list-width), 100%); margin-top: var(--space-4); padding: var(--space-6) 0; overflow: hidden;
    border-radius: var(--field-list-radius); background: var(--field-list-bg); color: var(--c-on-surface); box-shadow: var(--shadow-overlay);
  }
  .heading { padding: var(--space-6) var(--space-14) var(--space-4); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); font-weight: var(--weight-strong); color: var(--c-on-surface-variant); overflow-wrap: anywhere; }
  .rows { --_row: max(var(--field-list-row-height), var(--target-min)); max-height: calc(var(--_row) * 5.5); overflow: auto; overscroll-behavior: contain; }
  .row { cursor: pointer; display: flex; align-items: center; gap: var(--space-10); min-height: var(--_row); padding: var(--space-4) var(--space-14); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
  .row:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
  .row[aria-selected="true"] { background: var(--field-list-selected-bg); color: var(--field-list-selected-fg); }
  .what { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--space-10); }
  .now { flex: none; max-width: 50%; text-align: end; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); overflow-wrap: anywhere; color: var(--c-on-surface-variant); }
  .row[aria-selected="true"] .now { color: inherit; }
  code { font-family: var(--share-code-font); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); overflow-wrap: anywhere; }
`;

/** The list with what can be filled in. Its id is `list`, and that of the one Enter takes `option-` with its number. */
export function renderList(found: Completion, active: number, take: (item: CompletionItem) => void): TemplateResult {
  // the focus stays in the text, also with a finger
  const keep = (event: Event): void => event.preventDefault();
  return html`<div class="list" @pointerdown=${keep} @mousedown=${keep}>
      <div class="heading" aria-hidden="true">${found.heading}</div>
      <div class="rows" id="list" role="listbox" aria-label=${found.heading}>${found.items.map((item, i) => html`
        <div class="row" id=${`option-${i}`} role="option" aria-selected=${i === active ? 'true' : 'false'} @click=${() => take(item)}>
          <span class="what">${item.action ? item.label : html`<code>${item.label}</code>`} <span>${item.about}</span></span> <span class="now">${item.now}</span>
        </div>`)}</div>
    </div>`;
}

/** What a screen reader hears of a list that opened. */
export const sayFound = (found: Completion | null, t: Translate): string =>
  (found ? t(found.items.length === 1 ? 'valueText.choicesCountOne' : 'valueText.choicesCount', { count: found.items.length }) : '');

/** Lays the list under the line of the caret, where `.mark` is, and never wider than the `.box` it is in; a window that scrolls shows all of it. */
export function placeList(root: ShadowRoot): void {
  const list = root.querySelector<HTMLElement>('.list');
  const box = root.querySelector('.box')?.getBoundingClientRect();
  const mark = root.querySelector('.mark')?.getBoundingClientRect();
  if (!list || !box || !mark) return;
  list.style.setProperty('--_x', pixels(Math.max(0, Math.min(mark.left - box.left, box.width - list.offsetWidth))));
  list.style.setProperty('--_y', pixels(mark.bottom - box.top));
  list.scrollIntoView({ block: 'nearest' });
}

/**
 * A field for a text with values between braces. It colours them, says under it what is wrong and where, and fills in: a
 * list opens after a brace, with the button under the field and with Alt+↓. The letters are those of an ordinary text
 * area, so typing works as everywhere; the colours lie behind it.
 * Reports `input` { text }, `submit` on Enter unless it has paragraphs, `pick-device` { at } for a device that has to
 * come at that piece of the text, and `check` { blocks } when it becomes a text that cannot be stored, or no longer is.
 */
export class MhValueTextField extends LitElement {
  static override properties = {
    label: { type: String },
    hideLabel: { type: Boolean },
    icon: { type: String },
    text: { attribute: false },
    scope: { attribute: false },
    place: { type: String },
    paragraphs: { type: Boolean },
    condition: { type: Boolean },
    placeholder: { type: String },
    help: { type: String },
    plainMax: { type: Number },
    direct: { type: Boolean },
    t: { attribute: false },
    found: { state: true },
    active: { state: true },
    making: { state: true },
  };

  declare label: string;
  /** Without a visible label, such as under a heading that says the same; the label is still its name. */
  declare hideLabel: boolean;
  /** Before the first line. */
  declare icon: IconName | '';
  declare text: string;
  /** What the text knows where it stands; without it there is nothing to fill in from. */
  declare scope: ValueScope | null;
  /** What the text is for, which says how long it can be; empty when it is part of something that has a length itself. */
  declare place: ValuePlace | '';
  /** Enter makes a new line instead of being done. */
  declare paragraphs: boolean;
  /** The text is a condition by itself: what goes between the braces of a choice, without them. */
  declare condition: boolean;
  declare placeholder: string;
  /** A line under the field. */
  declare help: string;
  /** At most this many characters for a text without values; 0 when it has no limit of its own. */
  declare plainMax: number;
  /** Every letter is stored as it is typed, so the field says when that waits. */
  declare direct: boolean;
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  /** The list that is open. */
  declare found: Completion | null;
  /** Which one of the list Enter takes. */
  declare active: number;
  /** The value that is being typed: what is wrong in it can wait. */
  declare making: Place | null;

  /** The caret was in the field, so that its place says something. */
  private entered = false;
  /** The list was asked for, so it is there outside the braces too. */
  private asked = false;
  /** The list has to come into sight: it just opened, or another one was chosen in it. */
  private unseen = false;
  /** The list was closed while this value is typed. */
  private dismissed = false;
  /** The text as the field itself left it. */
  private typed = '';
  /** The first thing that is wrong with the text, and whether the window around the field knows that it cannot be stored. */
  private problem: TextProblem | null = null;
  private blocked = false;
  private patience: ReturnType<typeof setTimeout> | null = null;
  private readonly onOutside = (event: Event): void => { if (!event.composedPath().includes(this)) this.close(); };

  constructor() {
    super();
    this.label = '';
    this.hideLabel = false;
    this.icon = '';
    this.text = '';
    this.scope = null;
    this.place = 'note';
    this.paragraphs = false;
    this.condition = false;
    this.placeholder = '';
    this.help = '';
    this.plainMax = 0;
    this.direct = false;
    this.t = dutch;
    this.found = null;
    this.active = 0;
    this.making = null;
  }

  static override styles = [sharedStyles, listStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-6); }
    label { margin-left: var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-strong); color: var(--field-label-fg); }
    .box {
      position: relative; display: grid; grid-template-columns: minmax(0, 1fr); padding: 0 var(--space-16); border-radius: var(--field-radius);
      background: var(--field-bg); color: var(--field-fg); box-shadow: inset 0 0 0 var(--field-outline-width) transparent;
      transition: box-shadow var(--motion-effects);
    }
    .box:focus-within { box-shadow: inset 0 0 0 var(--field-outline-width) var(--field-focus); }
    .box.wrong { box-shadow: inset 0 0 0 var(--field-outline-width) var(--field-error); }
    .box.led { grid-template-columns: auto minmax(0, 1fr); column-gap: var(--space-10); }
    .box > mh-icon { margin-top: calc((var(--field-height) - var(--icon-m)) / 2); align-self: start; color: var(--field-label-fg); --icon-size: var(--icon-m); }
    textarea { all: unset; cursor: text; overflow: hidden; }
    textarea:focus-visible { outline: none; }
    textarea::placeholder { color: var(--field-label-fg); }
    /* the letters of the one lie on those of the other: whatever moves a letter is the same for both */
    textarea, .layer {
      box-sizing: border-box; grid-area: 1 / 1; min-width: 0; margin: 0; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); letter-spacing: normal; text-align: start;
      white-space: pre-wrap; overflow-wrap: anywhere; font-kerning: none; font-variant-ligatures: none;
      padding: max(var(--space-4), calc((var(--field-height) - var(--type-body-l-size) * var(--type-body-l-line)) / 2)) 0;
    }
    .led textarea, .led .layer { grid-column: 2; }
    .layer { color: transparent; pointer-events: none; user-select: none; }
    /* a line without a letter has its height too, and so has the example while nothing is typed */
    .layer::after { content: attr(data-behind) "\\200b"; }
    .layer .value { background: var(--field-value-bg); border-radius: var(--field-value-radius); box-decoration-break: clone; -webkit-box-decoration-break: clone; }
    .paragraphs textarea, .paragraphs .layer { padding: var(--space-14) 0; min-height: calc(var(--field-height) * 2 + var(--space-14) * 2); }

    .note { margin-left: var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--field-label-fg); }
    /* it stays there to be read out as soon as there is something, without taking room */
    .note:empty { margin-top: calc(-1 * var(--space-6)); }
    #problem { display: flex; gap: var(--space-6); overflow-wrap: anywhere; --icon-size: var(--icon-xs); }
    #problem.wrong { color: var(--field-error); }
    .tools { display: flex; flex-wrap: wrap; gap: calc(var(--target-min) - var(--chip-height)) var(--space-8); padding: calc((var(--target-min) - var(--chip-height)) / 2) 0; }
    .tools button {
      all: unset; box-sizing: border-box; cursor: pointer; position: relative; display: inline-flex; align-items: center; gap: var(--space-6); min-height: var(--chip-height); padding: 0 var(--space-12);
      border-radius: var(--chip-radius); background: var(--_bg); color: var(--_fg); --_bg: var(--chip-bg); --_fg: var(--chip-fg); --icon-size: var(--icon-s);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong);
    }
    .tools button.main { --_bg: var(--button-tonal-bg); --_fg: var(--button-tonal-fg); }
    .tools button:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--_bg)); }
    .tools button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    kbd { font: inherit; font-weight: var(--weight-regular); }
    /* a touch screen has no such keys */
    @media (hover: none) { kbd { display: none; } }

    summary {
      position: relative; cursor: pointer; list-style: none; display: flex; align-items: center; gap: var(--space-4); min-height: var(--target-min); margin-left: var(--space-4);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); color: var(--c-on-surface-variant); --icon-size: var(--icon-m);
    }
    summary::-webkit-details-marker { display: none; }
    summary mh-icon { transition: transform var(--motion-spatial); }
    details[open] summary mh-icon { transform: rotate(90deg); }
    .examples { display: grid; gap: var(--space-8); margin-left: var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    p, ul { margin: 0; padding: 0; }
    ul { list-style: none; }
    li { display: flex; flex-wrap: wrap; column-gap: var(--space-10); }
    li code { color: var(--c-on-surface); }
  `];

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.wait(null);
    this.close();
  }

  override focus(options?: FocusOptions): void {
    this.area?.focus(options);
  }

  /** Goes on with typing at that place in the text. */
  focusAt(caret: number): void {
    const { area } = this;
    if (!area) return;
    area.focus();
    area.setSelectionRange(caret, caret);
    this.entered = true;
  }

  /** Where something chosen beside the text comes: where the caret was, behind the value it was in, or instead of a value that was only begun. */
  get spot(): Place {
    const { caret, text } = this;
    const tag = tagAt(text, caret);
    if (tag?.closed) return { from: tag.to, to: tag.to };
    return { from: tag && !CHOICE_WORD.test(text.slice(tag.from + 1, caret)) ? tag.from : caret, to: caret };
  }

  private get area(): HTMLTextAreaElement | null {
    return this.shadowRoot?.querySelector('textarea') ?? null;
  }

  /** The braces around a place in the text, which are not there around a condition. */
  private tagHere(text: string, caret: number): (Place & { closed: boolean }) | null {
    return this.condition ? { from: -1, to: text.length + 1, closed: true } : tagAt(text, caret);
  }

  /** Where the caret is; at the end for as long as it was nowhere. */
  private get caret(): number {
    return this.entered ? this.area?.selectionEnd ?? this.text.length : this.text.length;
  }

  // --- the list ---------------------------------------------------------------------------------------------------------

  private open(found: Completion | null): void {
    this.found = found;
    this.active = 0;
    this.unseen = true;
    document.removeEventListener('pointerdown', this.onOutside);
    if (found) document.addEventListener('pointerdown', this.onOutside);
  }

  private close(): void {
    this.open(null);
  }

  /** What can be filled in at the caret; `asked` when that is not only for what is being typed. */
  private seek(asked = false): void {
    this.asked = asked;
    const find = this.condition ? completeCondition : complete;
    this.open(this.scope && this.isConnected ? find(this.text, this.caret, this.scope, this.t, asked) : null);
  }

  private choose(index: number): void {
    this.active = index;
    this.unseen = true;
  }

  /** The caret went somewhere else: the list goes along, or closes. */
  private follow(): void {
    if (this.found) this.seek();
  }

  private take(item: CompletionItem): void {
    const { found } = this;
    if (!found) return;
    this.close();
    if (item.action === 'pick-device') {
      this.emit('pick-device', { at: { from: found.from, to: found.to } });
      return;
    }
    this.put(found, item);
  }

  /** Puts something in the text, with the caret behind it, and goes on when there is more to come and nothing of it is there. */
  private put(at: Place, { insert, caret = insert.length }: Pick<CompletionItem, 'insert' | 'caret'>): void {
    const { area } = this;
    if (!area) return;
    const text = this.text.slice(0, at.from) + insert + this.text.slice(at.to);
    const to = at.from + caret;
    area.value = text;
    area.focus();
    area.setSelectionRange(to, to);
    this.entered = true;
    this.changed(text);
    const tag = this.tagHere(text, to);
    if (text[to - 1] === ' ' && !(tag?.closed && text.slice(to, tag.to - 1).trim() !== '')) this.seek();
  }

  private insert(item: Pick<CompletionItem, 'insert' | 'caret'>): void {
    const { spot } = this;
    this.close();
    this.put(spot, item);
  }

  // --- typing -----------------------------------------------------------------------------------------------------------

  private emit(name: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private changed(text: string): void {
    this.text = text;
    this.typed = text;
    this.wait(this.tagHere(text, this.caret));
    this.emit('input', { text });
  }

  /** Leaves what is being typed alone for a moment. */
  private wait(making: Place | null): void {
    if (this.patience !== null) clearTimeout(this.patience);
    this.patience = making && this.isConnected ? setTimeout(() => { this.making = null; }, PATIENCE_MS) : null;
    this.making = making;
  }

  private onInput(event: Event): void {
    // the native event would also leave the shadow root; report one event with the text instead
    event.stopPropagation();
    const area = event.target as HTMLTextAreaElement;
    this.entered = true;
    if (!this.paragraphs && /[\r\n]/.test(area.value)) {
      const { selectionEnd } = area;
      area.value = area.value.replace(/\r\n|[\r\n]/g, ' ');
      area.setSelectionRange(selectionEnd, selectionEnd);
    }
    this.changed(area.value);
    if (area.value[this.caret - 1] === '{') this.dismissed = false;
    this.seek();
    // a list that was closed stays away for as long as the same value is typed
    if (!this.found) this.dismissed = false;
    else if (this.dismissed) this.close();
  }

  private onKey(event: KeyboardEvent): void {
    // while letters are put together the keys are for that
    if (event.isComposing) return;
    const { found } = this;
    if (event.key === 'ArrowDown' && event.altKey) {
      event.preventDefault();
      this.dismissed = false;
      this.entered = true;
      this.seek(true);
      return;
    }
    if (!found) {
      if (event.key !== 'Enter' || this.paragraphs) return;
      event.preventDefault();
      this.emit('submit');
      return;
    }
    const { length } = found.items;
    switch (event.key) {
      case 'ArrowDown': this.choose((this.active + 1) % length); break;
      case 'ArrowUp': this.choose((this.active + length - 1) % length); break;
      case 'Enter': this.take(found.items[this.active]!); break;
      case 'Escape':
        // it is about the list, not about the window around the field
        event.stopPropagation();
        this.dismissed = true;
        this.close();
        break;
      case 'Tab': this.close(); return;
      default: return;
    }
    event.preventDefault();
  }

  private onKeyUp(event: KeyboardEvent): void {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) this.follow();
  }

  private onBlur(): void {
    this.close();
    this.wait(null);
  }

  // --- what is wrong ----------------------------------------------------------------------------------------------------

  /** A text that cannot be read comes first, then one that is too long, and then a name that is not there. */
  private judge(): TextProblem | null {
    const { text, scope, place, t } = this;
    if (this.condition && text.trim() === '') return null;
    const parsed = this.condition ? conditionIn(text) : parseValueText(text);
    if (!parsed.ok) return sayError(text, parsed.error, t);
    return (place === '' ? null : checkLength(text, place, this.plainMax, t)) ?? (scope ? checkNames(parsed, scope, text, t)[0] ?? checkComparisons(parsed, scope, text, t)[0] ?? null : null);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    this.problem = this.judge();
    if (changed.has('text') && this.text !== this.typed) {
      // another text came from outside
      this.typed = this.text;
      this.close();
      this.wait(null);
    } else if (changed.has('scope') && this.found) {
      // the same list, with what its values are now
      const { active, found, unseen } = this;
      this.seek(this.asked);
      if (this.found?.items.length !== found.items.length) return;
      this.active = active;
      this.unseen = unseen;
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    const blocks = this.problem?.blocks ?? false;
    if (blocks !== this.blocked) {
      this.blocked = blocks;
      this.emit('check', { blocks });
    }
    if (!this.found || !this.unseen) return;
    this.unseen = false;
    if (changed.has('found')) placeList(this.shadowRoot!);
    this.shadowRoot!.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  // --- drawing ----------------------------------------------------------------------------------------------------------

  /** The text once more, with the values in it marked, and where the caret is while there is a list to put there. */
  private renderLayer(): TemplateResult {
    const { text, found } = this;
    const mark = found ? this.caret : -1;
    const piece = (from: number, to: number) => (mark < from || mark >= to ? text.slice(from, to) : html`${text.slice(from, mark)}<span class="mark"></span>${text.slice(mark, to)}`);
    const pieces: unknown[] = [];
    let done = 0;
    for (const { from, to, closed } of tagsOf(text)) {
      if (!closed) continue;
      pieces.push(piece(done, from), html`<span class="value">${piece(from, to)}</span>`);
      done = to;
    }
    pieces.push(piece(done, text.length));
    if (mark === text.length) pieces.push(html`<span class="mark"></span>`);
    return html`<div class="layer" aria-hidden="true" data-behind=${text === '' ? this.placeholder : ''}>${pieces}</div>`;
  }

  private renderTools(): TemplateResult | typeof nothing {
    const { scope, t } = this;
    if (!scope) return nothing;
    const names = scope.names().map(({ name }) => name);
    const keep = (event: Event): void => event.preventDefault();
    return html`<div class="tools" role="group" aria-label=${this.label} @mousedown=${keep}>
      <button type="button" class="main hit" @click=${() => { this.area?.focus(); this.dismissed = false; this.seek(true); }}><mh-icon name="playlist_add"></mh-icon>${t('valueText.complete')} <kbd>${t('valueText.completeKeys')}</kbd></button>
      ${this.condition ? nothing : html`${TOOLS.filter((name) => names.includes(name)).map((name) => html`<button type="button" class="hit" aria-label=${t('valueText.insert', { word: `{${name}}` })} @click=${() => this.insert({ insert: `{${name}}` })}>{${name}}</button>`)}
      <button type="button" class="hit" aria-label=${`${t('valueText.insertChoice')}: {if …}…{end}`} @click=${() => this.insert(CHOICE)}>{if …}…{end}</button>`}
    </div>`;
  }

  private renderHelp(): TemplateResult | typeof nothing {
    const { scope, t } = this;
    if (this.condition) return nothing;
    const says = (example: string): string => { const parsed = parseValueText(example); return scope && parsed.ok ? fillText(parsed, scope) : ''; };
    return html`<details><summary><mh-icon name="chevron_right"></mh-icon>${t('valueText.help')}</summary>
      <div class="examples">${HELP.map(([about, examples]) => html`<div><p>${t(about)}</p><ul>${examples.map((example) => html`<li><code>${example}</code> <span>${says(example)}</span></li>`)}</ul></div>`)}</div></details>`;
  }

  override render() {
    const { t, found, making, problem, text } = this;
    // what is wrong in the value that is being typed may still come right
    const said = problem && making && problem.at.from < making.to && problem.at.to > making.from ? null : problem;
    const wrong = said?.blocks === true;
    const hasCondition = tagsOf(text).some(({ from, to }) => ['if', 'elif'].includes(CHOICE_WORD.exec(text.slice(from + 1, to))?.[1] ?? ''));
    return html`
      ${this.hideLabel ? nothing : html`<label for="text">${this.label}</label>`}
      <div class="box ${this.icon ? 'led' : ''} ${this.paragraphs ? 'paragraphs' : ''} ${wrong ? 'wrong' : ''}">
        ${this.icon ? html`<mh-icon name=${this.icon}></mh-icon>` : nothing}
        ${this.renderLayer()}
        <textarea id="text" rows="1" .value=${live(text)} placeholder=${this.placeholder || nothing} spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" aria-label=${this.hideLabel ? this.label : nothing}
          aria-describedby="problem help" aria-invalid=${wrong ? 'true' : 'false'} aria-autocomplete="list" aria-haspopup="listbox" aria-expanded=${found ? 'true' : 'false'}
          aria-controls=${found ? 'list' : nothing} aria-activedescendant=${found ? `option-${this.active}` : nothing}
          @focus=${() => { this.entered = true; }} @blur=${() => this.onBlur()} @click=${() => this.follow()}
          @input=${(event: Event) => this.onInput(event)} @keydown=${(event: KeyboardEvent) => this.onKey(event)} @keyup=${(event: KeyboardEvent) => this.onKeyUp(event)}></textarea>
        ${found ? renderList(found, this.active, (item) => this.take(item)) : nothing}
      </div>
      <span class="unseen" role="status">${sayFound(found, t)}</span>
      <div class="note ${wrong ? 'wrong' : ''}" id="problem" aria-live="polite">${said ? html`<mh-icon name=${wrong ? 'error' : 'info'}></mh-icon><span>${placed(said, t)}${wrong && this.direct ? ` ${t('valueText.notSaved')}` : ''}</span>` : nothing}</div>
      ${hasCondition ? html`<div class="note unknown">${t('valueText.unknown')}</div>` : nothing}
      ${this.renderTools()}
      <div class="note" id="help">${this.help}</div>
      ${this.renderHelp()}`;
  }
}

if (!customElements.get('mh-value-text-field')) customElements.define('mh-value-text-field', MhValueTextField);

declare global {
  interface HTMLElementTagNameMap { 'mh-value-text-field': MhValueTextField }
}
