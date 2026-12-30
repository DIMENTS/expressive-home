import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { classMap } from 'lit/directives/class-map.js';
import type { FileKind } from '../../files/types';
import { t as dutch, type Translate } from '../../i18n';
import { checkOn, type OnDevice } from '../../templates/check';
import { completeTemplate, isInProp, type TemplateFacts } from '../../templates/complete';
import type { TemplateEditor } from '../../templates/edit';
import type { TagNode } from '../../templates/markup';
import { placeOf, sayProblem, type TemplateProblem } from '../../templates/problems';
import { tint, type TintPiece } from '../../templates/tint';
import { TEMPLATE_LIMITS } from '../../templates/types';
import { putSlot, type Completion, type CompletionItem } from '../../value-text/complete';
import { suggestSlotName } from '../../value-text/fields';
import type { Place } from '../../value-text/parse';
import type { ValueScope } from '../../value-text/scope';
import type { UiContext } from '../app/context';
import { sharedStyles } from '../parts/shared-styles';
import { pixels } from '../pixels';
import { deviceWord, propOf, type ShownOn } from './block-props';
import { listStyles, placeList, renderList, sayFound } from './value-text-field';
import '../parts/icon';

/** How long somebody rests before what is wrong is said, and before what is typed next is another step to undo. */
const REST_MS = 1000;

/** The tile a template is shown on, and what is known of the devices and of the history it can have there. */
export type TextShownOn = (NonNullable<ShownOn> & Partial<Pick<OnDevice, 'slots' | 'history'>>) | null;

/** The piece that is another one in the second text: `from` until `to` in the first, and so much longer. */
function changeBetween(before: string, after: string): Place & { by: number } {
  const most = Math.min(before.length, after.length);
  let from = 0;
  while (from < most && before[from] === after[from]) from += 1;
  let end = 0;
  while (end < most - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return { from, to: before.length - end, by: after.length - before.length };
}

/** What was wrong with a text, where it stands in the next one; without what was changed itself. */
function carried(problems: readonly TemplateProblem[], before: string, after: string): TemplateProblem[] {
  const { from, to, by } = changeBetween(before, after);
  const moved = (place: Place): Place | null => (place.to < from ? place : place.from >= to ? { from: place.from + by, to: place.to + by } : null);
  return problems.flatMap(({ fix, ...problem }) => {
    const at = moved(problem.at);
    const there = fix && moved(fix.at);
    return at ? [{ ...problem, at, ...placeOf(after, at), ...(there ? { fix: { ...fix, at: there } } : {}) }] : [];
  });
}

const slotsIn = (root: TagNode | null): TagNode[] => root?.children.filter((child): child is TagNode => child.type === 'tag' && child.tag === 'slot') ?? [];

/**
 * A template as its text: an ordinary text area, with the same text behind it in colours, the numbers of its lines beside
 * it, and under it what is wrong, with the way to it and what puts it right. A list to fill in from opens by itself after
 * a sign for it, with the button and with Alt+↓. What is typed comes in the template once for every picture that is
 * drawn; what is wrong with it is said when somebody rests.
 */
export class MhTemplateText extends LitElement {
  static override properties = {
    editor: { attribute: false }, ctx: { attribute: false }, scope: { attribute: false }, device: { attribute: false }, tiles: { type: Number },
    problems: { state: true }, found: { state: true }, active: { state: true },
  };

  declare editor: TemplateEditor;
  declare ctx: UiContext;
  /** What a text with values knows on the tile it is shown on; without it there is nothing to fill in from. */
  declare scope: ValueScope | null;
  declare device: TextShownOn;
  /** How many tiles of the dashboard are drawn with it. */
  declare tiles: number;
  /** What is wrong, as far as it is said. */
  private declare problems: readonly TemplateProblem[];
  /** The list that is open. */
  private declare found: Completion | null;
  /** Which one of the list Enter takes. */
  private declare active: number;

  private stop: (() => void) | null = null;
  /** What stands in the field and is not in the template yet, and when it comes there. */
  private typed: string | null = null;
  private frame = 0;
  private own = false;
  private rest: ReturnType<typeof setTimeout> | null = null;
  /** So many times somebody rested: what is typed without resting is one step. */
  private rests = 0;
  /** The list was asked for, so it is there without a sign for it too. */
  private asked = false;
  /** The list has to come into sight. */
  private unseen = false;
  /** The list was closed while this is typed. */
  private dismissed = false;

  constructor() {
    super();
    this.scope = null;
    this.device = null;
    this.tiles = 0;
    this.problems = [];
    this.found = null;
    this.active = 0;
  }

  static override styles = [sharedStyles, listStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-12); --_size: var(--code-font-size); --_line: var(--code-line-height); }
    @media (pointer: coarse) { :host { --_size: var(--code-font-size-touch); --_line: var(--code-line-height-touch); } }
    .box { position: relative; }
    /* as high as its lines, up to so many; from there on the text scrolls in it */
    .code {
      position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); min-height: calc(var(--_line) * 8); max-height: calc(var(--_line) * 20.5); overflow: hidden;
      border-radius: var(--field-radius); background: var(--code-bg); color: var(--code-fg);
      font-family: var(--share-code-font); font-size: var(--_size); line-height: var(--_line);
    }
    /* over the lines, which have a colour of their own up to the edge */
    .code::after {
      content: ""; position: absolute; inset: 0; border-radius: var(--field-radius); pointer-events: none;
      box-shadow: inset 0 0 0 var(--field-outline-width) transparent; transition: box-shadow var(--motion-effects);
    }
    .box:focus-within .code::after { box-shadow: inset 0 0 0 var(--field-outline-width) var(--field-focus); }
    .numbers { grid-area: 1 / 1; padding: var(--space-12) 0; text-align: end; color: var(--code-number-fg); transform: translateY(var(--_y, 0)); user-select: none; -webkit-user-select: none; }
    .numbers > * { height: var(--_line); padding: 0 var(--space-10) 0 var(--space-14); }
    .layer { grid-area: 1 / 2; min-width: 0; min-height: 0; overflow: hidden; pointer-events: none; user-select: none; -webkit-user-select: none; }
    .lines { position: relative; width: max-content; min-width: 100%; transform: translate(var(--_x, 0), var(--_y, 0)); }
    .line { height: var(--_line); padding: 0 var(--space-14) 0 var(--space-4); }
    .error { background: var(--code-mark-bg); }
    .numbers .error { color: var(--field-error); font-weight: var(--weight-strong); }
    .warning { background: var(--c-warn-container); }
    .numbers .warning { color: var(--c-on-warn-container); font-weight: var(--weight-strong); }
    /* the letters of the one lie on those of the other: whatever moves a letter is the same for both */
    textarea { all: unset; grid-area: 1 / 2; min-width: 0; min-height: 0; cursor: text; overflow: auto; overscroll-behavior-x: contain; color: transparent; caret-color: var(--code-fg); }
    textarea, .lines { box-sizing: border-box; padding: var(--space-12) 0 var(--_line); white-space: pre; letter-spacing: normal; font-kerning: none; font-variant-ligatures: none; tab-size: 2; text-align: start; }
    textarea { padding-inline: var(--space-4) var(--space-14); }
    textarea:focus-visible { outline: none; }
    .tag { color: var(--code-word); }
    .prop { color: var(--code-name); }
    .string { color: var(--code-text); }
    .comment { color: var(--code-comment); }
    .value { background: var(--field-value-bg); border-radius: var(--field-value-radius); }
    .under { text-decoration: underline wavy var(--field-error); text-decoration-skip-ink: none; }
    .warning .under { text-decoration-color: var(--c-warn); }

    .plain { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .plain:empty { display: none; }
    ul { display: grid; gap: var(--space-8); margin: 0; padding: 0; list-style: none; outline-offset: var(--focus-offset); }
    p { margin: 0; }
    .none { font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--c-on-surface-variant); }
    li {
      display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--space-12); padding: var(--space-12) var(--space-16) var(--space-4); border-radius: var(--note-radius);
      background: var(--banner-bg); color: var(--banner-fg); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); --icon-size: var(--icon-m);
    }
    li.warning { background: var(--c-warn-container); color: var(--c-on-warn-container); }
    .said { overflow-wrap: anywhere; }
    .ways { grid-column: 2; display: flex; flex-wrap: wrap; column-gap: var(--space-16); }
    .ways button, .tools button { all: unset; box-sizing: border-box; cursor: pointer; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); }
    .ways button { min-height: var(--target-min); display: inline-flex; align-items: center; text-decoration: underline; text-underline-offset: var(--space-4); }
    .ways button:focus-visible, .tools button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); border-radius: var(--shape-sm); }
    .ways button:focus-visible { outline-color: currentColor; outline-offset: calc(-1 * var(--focus-width)); }

    .tools { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--target-min) - var(--chip-height)) var(--space-8); padding: calc((var(--target-min) - var(--chip-height)) / 2) 0; }
    .tools button {
      position: relative; display: inline-flex; align-items: center; gap: var(--space-6); min-height: var(--chip-height); padding: 0 var(--space-12);
      border-radius: var(--chip-radius); background: var(--_bg); color: var(--_fg); --_bg: var(--sheet-row-bg); --_fg: var(--c-on-surface); --icon-size: var(--icon-s);
    }
    .tools button.main { --_bg: var(--button-tonal-bg); --_fg: var(--button-tonal-fg); }
    .tools button:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--_bg)); }
    .tools button:focus-visible { border-radius: var(--chip-radius); }
    .keys { font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--c-on-surface-variant); }
    /* a touch screen has no such keys */
    @media (hover: none) { .keys { display: none; } }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.follow();
    if (this.editor) this.look();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.flush();
    this.stop?.();
    this.stop = null;
    if (this.rest !== null) clearTimeout(this.rest);
    this.rest = null;
    this.found = null;
  }

  override focus(options?: FocusOptions): void {
    this.area?.focus(options);
  }

  /** Goes on at a place in the text, and shows it. */
  async showAt({ from }: Place): Promise<void> {
    this.flush();
    await this.updateComplete;
    const { area } = this;
    if (!area) return;
    area.focus();
    area.setSelectionRange(from, from);
    const line = this.shadowRoot!.querySelectorAll<HTMLElement>('.line')[placeOf(this.text, { from, to: from }).line - 1];
    if (!line) return;
    const { scrollTop, clientHeight, clientWidth } = area;
    if (line.offsetTop < scrollTop || line.offsetTop + line.offsetHeight > scrollTop + clientHeight) area.scrollTop = line.offsetTop - clientHeight / 2;
    const left = line.querySelector<HTMLElement>('.under')?.offsetLeft ?? 0;
    area.scrollLeft = left < clientWidth ? 0 : left - clientWidth / 2;
  }

  private get t(): Translate {
    return this.ctx?.t ?? this.scope?.t ?? dutch;
  }

  private get area(): HTMLTextAreaElement | null {
    return this.shadowRoot?.querySelector('textarea') ?? null;
  }

  /** What stands in the field. */
  private get text(): string {
    return this.typed ?? this.editor?.draft().text ?? '';
  }

  private follow(): void {
    this.stop?.();
    this.stop = this.editor?.subscribe(() => {
      if (!this.own) {
        // somebody undid something, or changed it in another way
        this.found = null;
        this.look();
      }
      this.requestUpdate();
    }) ?? null;
  }

  /** Sees now what is wrong. */
  private look(): void {
    if (this.rest !== null) clearTimeout(this.rest);
    this.rest = null;
    const { read } = this.editor.draft();
    const { device, scope } = this;
    const there = device && scope ? checkOn(read, { slots: {}, ...device, names: scope.names() }) : [];
    this.problems = [...read.problems, ...there].sort((one, other) => one.at.from - other.at.from);
  }

  // --- typing -----------------------------------------------------------------------------------------------------------

  /** Another text from the field itself. Without a group it is a step to undo by itself. */
  private commit(text: string, group?: string): void {
    const before = this.editor.draft().text;
    this.own = true;
    try { this.editor.type(text, group); } finally { this.own = false; }
    this.problems = carried(this.problems, before, text);
    if (this.rest !== null) clearTimeout(this.rest);
    this.rest = this.isConnected ? setTimeout(() => {
      this.rests += 1;
      this.look();
    }, REST_MS) : null;
  }

  /** What was typed since the last picture comes in the template. */
  flush(): void {
    const { typed } = this;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.typed = null;
    if (typed !== null && this.editor) this.commit(typed, `typing ${this.rests}`);
  }

  private onInput(event: Event): void {
    // what is typed is nobody's business until it is in the template
    event.stopPropagation();
    this.typed = (event.target as HTMLTextAreaElement).value;
    this.frame ||= requestAnimationFrame(() => this.afterTyping());
  }

  private afterTyping(): void {
    this.flush();
    const { area } = this;
    if (area && '{<'.includes(area.value[area.selectionEnd - 1] ?? ' ')) this.dismissed = false;
    this.seek();
    // a list that was closed stays away for as long as the same is typed
    if (!this.found) this.dismissed = false;
    else if (this.dismissed) this.found = null;
  }

  private goBack(redo: boolean): void {
    this.flush();
    if (redo) this.editor.redo();
    else this.editor.undo();
  }

  private onBeforeInput(event: InputEvent): void {
    if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return;
    event.preventDefault();
    this.goBack(event.inputType === 'historyRedo');
  }

  private onKey(event: KeyboardEvent): void {
    // while letters are put together the keys are for that
    if (event.isComposing) return;
    const { key, altKey, ctrlKey, metaKey, shiftKey } = event;
    const letter = key.toLowerCase();
    if ((ctrlKey || metaKey) && !altKey && (letter === 'z' || (letter === 'y' && ctrlKey))) {
      event.preventDefault();
      this.goBack(letter === 'y' || shiftKey);
      return;
    }
    if (key === 'ArrowDown' && altKey) {
      event.preventDefault();
      this.ask();
      return;
    }
    if (!this.found) return;
    // the list is that of what was typed last
    if (this.typed !== null && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(key)) this.afterTyping();
    const { found, active } = this;
    if (!found) return;
    const { length } = found.items;
    switch (key) {
      case 'ArrowDown': this.choose((active + 1) % length); break;
      case 'ArrowUp': this.choose((active + length - 1) % length); break;
      case 'Tab': if (shiftKey) { this.found = null; return; } this.take(found.items[active]!); break;
      case 'Enter': this.take(found.items[active]!); break;
      case 'Escape':
        // it is about the list, not about the window around the field
        event.stopPropagation();
        this.dismissed = true;
        this.found = null;
        break;
      default: return;
    }
    event.preventDefault();
  }

  private onKeyUp({ key }: KeyboardEvent): void {
    if (this.found && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) this.seek();
  }

  private onScroll({ target }: Event): void {
    const { scrollLeft, scrollTop } = target as HTMLTextAreaElement;
    const code = this.shadowRoot!.querySelector<HTMLElement>('.code')!;
    code.style.setProperty('--_x', pixels(-scrollLeft));
    code.style.setProperty('--_y', pixels(-scrollTop));
    if (this.found) placeList(this.shadowRoot!);
  }

  // --- the list ---------------------------------------------------------------------------------------------------------

  private get facts(): TemplateFacts | null {
    const { scope, device, ctx } = this;
    if (!scope) return null;
    const source = ctx?.files?.source;
    const known = source && source.why() === null ? source.view().files : [];
    const named = (kind: FileKind): string[] => known.filter((file) => file.kind === kind && !file.noTile).map(({ name }) => name);
    return { scope, files: { photo: named('photo'), icon: named('icon') }, ...(device ? { on: device } : {}) };
  }

  /** What can be filled in at the caret; `asked` when that is not only for what is being typed. */
  private seek(asked = false): void {
    const { area, facts } = this;
    const found = area && facts && this.isConnected ? completeTemplate(area.value, area.selectionEnd, facts, asked) : null;
    // there is no room for another device
    const full = slotsIn(this.editor.draft().tree).length >= TEMPLATE_LIMITS.slots;
    const items = found?.items.filter(({ action }) => !(full && action === 'pick-device')) ?? [];
    this.asked = asked;
    this.found = found && items.length > 0 ? { ...found, items } : null;
    this.active = 0;
    this.unseen = true;
  }

  private ask(): void {
    this.flush();
    this.area?.focus();
    this.dismissed = false;
    this.seek(true);
  }

  private choose(index: number): void {
    this.active = index;
    this.unseen = true;
  }

  private take(item: CompletionItem): void {
    const { found } = this;
    if (!found) return;
    this.found = null;
    if (item.action === 'pick-device') this.askDevice(found);
    else this.put(found, item);
  }

  /** Writes a text in the field, with the caret at that place. */
  private write(text: string, caret: number): void {
    const { area } = this;
    if (!area) return;
    area.value = text;
    area.focus();
    area.setSelectionRange(caret, caret);
    this.commit(text);
  }

  /** Puts something in the text, and goes on when there is more to say in it or behind it. */
  private put(at: Place, { insert, caret = insert.length }: Pick<CompletionItem, 'insert' | 'caret'>): void {
    const { text } = this;
    this.write(text.slice(0, at.from) + insert + text.slice(at.to), at.from + caret);
    if (caret < insert.length || insert[caret - 1] === ' ') this.seek();
  }

  /** Begins something with the sign for it, as typing that would. */
  private begin(sign: '{' | '<'): void {
    this.flush();
    const caret = this.area?.selectionEnd ?? 0;
    this.put({ from: caret, to: caret }, { insert: sign });
    this.dismissed = false;
    this.seek();
  }

  /** Lets the template ask for one more device, whose name comes where it was asked for. */
  private askDevice({ from, to }: Place): void {
    const { text, t } = this;
    const { root } = this.editor.draft().read.markup;
    const slots = slotsIn(root);
    const word = deviceWord(t);
    const name = suggestSlotName(word, slots.map((slot) => propOf(slot, 'name') ?? ''));
    // a condition of a block has no braces around it
    const put = isInProp(text, from) ? { text: text.slice(0, from) + name + text.slice(to), caret: from + name.length } : putSlot(text, { from, to }, name);
    if (!root) { this.write(put.text, put.caret); return; }
    const last = slots.at(-1)?.at;
    const at = last?.to ?? root.head.to;
    // on a line of its own where the last one is, or what comes next
    const line = (last ? /(\n[ \t]*)$/.exec(text.slice(0, last.from)) : /^[ \t]*(\n[ \t]*)/.exec(text.slice(at)))?.[1] ?? '';
    const slot = `${line}<slot name="${name}" label="${word}"/>`;
    // the name makes what stands behind it move
    const isBehind = at >= to;
    const there = isBehind ? at + put.text.length - text.length : at;
    this.write(put.text.slice(0, there) + slot + put.text.slice(there), isBehind ? put.caret : put.caret + slot.length);
  }

  // --- what is wrong ----------------------------------------------------------------------------------------------------

  private async mend(fix: NonNullable<TemplateProblem['fix']>): Promise<void> {
    this.flush();
    this.editor.mend(fix);
    await this.updateComplete;
    // the button is gone; what is left to do is here
    this.shadowRoot?.querySelector<HTMLElement>('.problems [tabindex]')?.focus();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!this.editor) return;
    if (changed.has('editor')) {
      this.typed = null;
      this.found = null;
      if (this.isConnected) this.follow();
    }
    // what is being typed can wait
    if (changed.has('editor') || (this.rest === null && (changed.has('scope') || changed.has('device')))) this.look();
    if (changed.has('scope') && this.found) {
      // the same list, with what its values are now
      const { active, found, unseen } = this;
      this.seek(this.asked);
      if (this.found?.items.length !== found.items.length) return;
      this.active = active;
      this.unseen = unseen;
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    const { area, text } = this;
    if (area && area.value !== text) {
      const { from, to, by } = changeBetween(area.value, text);
      const { scrollLeft, scrollTop } = area;
      const isHere = this.shadowRoot!.activeElement === area;
      area.value = text;
      if (isHere) area.setSelectionRange(to + by, Math.max(from, to + by));
      area.scrollLeft = scrollLeft;
      area.scrollTop = scrollTop;
    }
    if (!this.found || !this.unseen) return;
    this.unseen = false;
    if ((changed as PropertyValues).has('found')) placeList(this.shadowRoot!);
    this.shadowRoot!.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  // --- drawing ----------------------------------------------------------------------------------------------------------

  /** A line in its colours, with a line under what is wrong in it, and where the caret is while there is a list to put there. */
  private renderLine(pieces: readonly TintPiece[], start: number, wrong: readonly TemplateProblem[], caret: number): TemplateResult[] {
    const edges = [caret, ...wrong.flatMap(({ at }) => [at.from, at.to])].sort((one, other) => one - other);
    const parts: TemplateResult[] = [];
    let at = start;
    for (const { text, kind } of pieces) {
      const end = at + text.length;
      for (const to of [...edges.filter((edge) => edge > at && edge < end), end]) {
        if (at === caret) parts.push(html`<span class="mark"></span>`);
        const isWrong = wrong.some((problem) => problem.at.from <= at && at < problem.at.to);
        if (to > at) parts.push(html`<span class=${`${kind ?? ''}${isWrong ? ' under' : ''}`}>${text.slice(at - end + text.length, to - end + text.length)}</span>`);
        at = to;
      }
    }
    if (at === caret) parts.push(html`<span class="mark"></span>`);
    return parts;
  }

  private renderCode(text: string): TemplateResult {
    const { problems, found, t } = this;
    const { tree } = this.editor.draft();
    const lines = tint(text);
    const caret = found ? this.area?.selectionEnd ?? -1 : -1;
    const at = new Map<number, TemplateProblem[]>();
    for (const problem of problems) at.set(problem.line, [...at.get(problem.line) ?? [], problem]);
    const levelOf = (line: number): string => { const wrong = at.get(line); return !wrong ? '' : wrong.some(({ level }) => level === 'error') ? 'error' : 'warning'; };
    let start = 0;
    const drawn = lines.map((pieces, index) => {
      const own = this.renderLine(pieces, start, at.get(index + 1) ?? [], caret);
      start += pieces.reduce((length, piece) => length + piece.text.length, 1);
      return html`<div class=${`line ${levelOf(index + 1)}`}>${own}${index < lines.length - 1 ? '\n' : ''}</div>`;
    });
    const name = (tree && propOf(tree, 'name')?.trim()) || t('tile.unnamed');
    return html`<div class="code">
      <div class="numbers" aria-hidden="true">${lines.map((_, index) => html`<div class=${levelOf(index + 1)}>${index + 1}</div>`)}</div>
      <div class="layer" aria-hidden="true"><div class="lines">${drawn}</div></div>
      <textarea wrap="off" rows="1" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" aria-label=${t('template.textField', { name })}
        aria-invalid=${problems.some(({ level }) => level === 'error') ? 'true' : 'false'} aria-autocomplete="list" aria-haspopup="listbox" aria-expanded=${found ? 'true' : 'false'}
        aria-controls=${found ? 'list' : nothing} aria-activedescendant=${found ? `option-${this.active}` : nothing}
        @input=${(event: Event) => this.onInput(event)} @beforeinput=${(event: InputEvent) => this.onBeforeInput(event)} @keydown=${(event: KeyboardEvent) => this.onKey(event)} @keyup=${(event: KeyboardEvent) => this.onKeyUp(event)}
        @click=${() => { if (this.found) this.seek(); }} @blur=${() => { this.flush(); this.found = null; }} @scroll=${(event: Event) => this.onScroll(event)}></textarea>
    </div>`;
  }

  private renderProblem({ level, line, at, fix, ...problem }: TemplateProblem, index: number): TemplateResult {
    const { t } = this;
    const isError = level === 'error';
    const said = sayProblem({ level, line, at, ...problem }, t);
    return html`<li class=${classMap({ warning: !isError })}><mh-icon name=${isError ? 'error' : 'warning'}></mh-icon>
      <p class="said" id=${`said-${index}`}><span class="unseen">${t(isError ? 'workbench.tone.error' : 'workbench.tone.warning')}</span> ${t('template.line', { line, text: said })}</p>
      <div class="ways">${fix ? html`<button type="button" aria-describedby=${`said-${index}`} @click=${() => { void this.mend(fix); }}>${t(fix.how === 'fix' ? 'template.fix' : 'template.replace')}</button>` : nothing}
        <button type="button" @click=${() => { void this.showAt(at); }}>${t('template.goTo', { line })}</button></div></li>`;
  }

  private renderTools(): TemplateResult | typeof nothing {
    const { t } = this;
    if (!this.scope) return nothing;
    // the focus stays in the text, also with a finger
    return html`<div class="tools" @mousedown=${(event: Event) => event.preventDefault()}>
      <button type="button" class="main hit" @click=${() => this.ask()}><mh-icon name="playlist_add"></mh-icon>${t('valueText.complete')}</button> <span class="keys">${t('template.keys')}</span>
      <button type="button" class="hit" @click=${() => this.begin('{')}><mh-icon name="data_object"></mh-icon>${t('template.keyValue')}</button>
      <button type="button" class="hit" @click=${() => this.begin('<')}><mh-icon name="code"></mh-icon>${t('template.keyBlock')}</button>
    </div>`;
  }

  override render() {
    const { t, editor, problems, found, tiles } = this;
    if (!editor) return nothing;
    const isPlain = tiles > 0 && problems.some(({ level }) => level === 'error');
    return html`<div class="box">${this.renderCode(this.text)}${found ? renderList(found, this.active, (item) => this.take(item)) : nothing}</div>
      <span class="unseen" role="status">${sayFound(found, t)}</span>
      <div class="problems">${problems.length === 0 ? html`<p class="none" tabindex="-1">${t('template.noProblems')}</p>`
        : html`<ul tabindex="-1" aria-label=${t('template.problems')}>${problems.map((problem, index) => this.renderProblem(problem, index))}</ul>`}</div>
      <div class="plain" role="status">${isPlain ? (tiles === 1 ? t('template.plainTiles.one') : t('template.plainTiles.many', { count: tiles })) : ''}</div>
      ${this.renderTools()}`;
  }
}

if (!customElements.get('mh-template-text')) customElements.define('mh-template-text', MhTemplateText);

declare global {
  interface HTMLElementTagNameMap { 'mh-template-text': MhTemplateText }
}
