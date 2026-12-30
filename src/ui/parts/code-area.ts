import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { t as dutch, type Translate } from '../../i18n';
import { suggest, type Suggestion } from '../../widgets/workbench/complete';
import { readCode, type CodeKind, type InkRun } from '../../widgets/workbench/read-code';
import type { IconName } from '../icons/icons';
import { pixels } from '../pixels';
import { keptLetters, sharedStyles } from './shared-styles';
import './icon';

/** How long somebody rests before what is typed gets its colours. */
const REST_MS = 150;
/** So many lines are there above and under those in sight, so that scrolling does not run ahead of them. */
const SPARE = 40;
/** How far a line goes in, in a code that has no tabs. */
const STEP = '  ';

/** A line with something wrong in it, counted from 1; without a line it is about the whole code. `word`: what of the line it is, from its start. */
export interface CodeMark { line: number | null; tone: 'error' | 'warning' | 'tip'; word?: { at: number; length: number } }

const TONES: readonly { tone: CodeMark['tone']; icon: IconName }[] = [{ tone: 'error', icon: 'error' }, { tone: 'warning', icon: 'warning' }, { tone: 'tip', icon: 'lightbulb' }];

/** `from` until `to` is another piece in the second text, and that is so much longer. */
interface Change { from: number; to: number; by: number }

function changeBetween(before: string, after: string): Change {
  const most = Math.min(before.length, after.length);
  let from = 0;
  while (from < most && before[from] === after[from]) from += 1;
  // a sign of two characters goes as a whole
  if (/[\ud800-\udbff]/.test(before.charAt(from - 1))) from -= 1;
  let end = 0;
  while (end < most - from && before.at(-1 - end) === after.at(-1 - end)) end += 1;
  if (end > 0 && /[\udc00-\udfff]/.test(before.at(-end)!)) end -= 1;
  return { from, to: before.length - end, by: after.length - before.length };
}

const lengthOf = (runs: readonly InkRun[]): number => runs.reduce((length, { text }) => length + text.length, 0);

/** In which line a place in the code is, and how far in it. */
function placeIn(lines: readonly (readonly InkRun[])[], place: number): { line: number; at: number } {
  let start = 0;
  for (const [line, runs] of lines.entries()) {
    const length = lengthOf(runs);
    if (place < start + length || line === lines.length - 1) return { line, at: place - start };
    start += length;
  }
  return { line: 0, at: 0 };
}

/** A part of a line, with its colours. */
function cut(runs: readonly InkRun[], from: number, to: number): InkRun[] {
  let start = 0;
  return runs.flatMap(({ text, ink }) => {
    const part = text.slice(Math.max(0, from - start), Math.max(0, to - start));
    start += text.length;
    return part ? [{ text: part, ink }] : [];
  });
}

/** The colours of a code for what it became: what is new in it has none yet. */
function carried(lines: readonly InkRun[][], { from, to, by }: Change, after: string): InkRun[][] {
  const first = placeIn(lines, from);
  const last = placeIn(lines, to);
  const between: InkRun[][] = [[]];
  for (const { text, ink } of [...cut(lines[first.line]!, 0, first.at), { text: after.slice(from, to + by), ink: 'plain' as const }, ...cut(lines[last.line]!, last.at, Infinity)]) {
    for (const part of text.split(/(?<=\n)/)) {
      if (part) between.at(-1)!.push({ text: part, ink });
      if (part.endsWith('\n')) between.push([]);
    }
  }
  // the end of a line that is not the last one is where the next one begins
  if (last.line < lines.length - 1) between.pop();
  return [...lines.slice(0, first.line), ...between, ...lines.slice(last.line + 1)];
}

/** The ends of its lines as a text area has them. */
const plainEnds = (text: string): string => text.replace(/\r\n?/g, '\n');
const startOfLine = (text: string, place: number): number => text.slice(0, place).lastIndexOf('\n') + 1;

/**
 * A field to write code in: an ordinary text area, with the same text behind it in colours and the numbers of its lines
 * beside it. Only the lines around those in sight are there. Tab goes on as everywhere; Ctrl or Cmd with a bracket, or a
 * button, moves lines in and back. A list opens by itself where there is something to fill in, and with Alt+↓.
 * Reports `change` { value } and `paste-image` { data }, whose files can only be read during the event.
 */
export class MhCodeArea extends LitElement {
  static override properties = {
    value: { type: String }, kind: { type: String }, label: { type: String }, tokens: { attribute: false }, readonly: { type: Boolean }, marks: { attribute: false }, t: { attribute: false },
    lines: { state: true }, top: { state: true }, rows: { state: true }, found: { state: true }, active: { state: true }, point: { state: true },
  };

  declare value: string;
  declare kind: CodeKind;
  /** What it is called for a screen reader. */
  declare label: string;
  /** The values of the theme that can be offered, with their dashes. */
  declare tokens: readonly string[];
  declare readonly: boolean;
  declare marks: readonly CodeMark[];
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  /** The code as it is drawn behind the field. */
  private declare lines: InkRun[][];
  /** The first line in sight, counted from 0, and how many there are. */
  private declare top: number;
  private declare rows: number;
  /** The list that is open. */
  private declare found: { from: number; list: Suggestion[] } | null;
  /** Which one of the list Enter takes. */
  private declare active: number;
  /** A place in the code that has to be found on the screen. */
  private declare point: number;

  /** What stands in the field. */
  private text = '';
  private rest: ReturnType<typeof setTimeout> | null = null;
  /** The first line that is drawn. */
  private first = 0;
  /** Something is written by a key or a button, and told once it is all there. */
  private writing = false;
  /** Where the list was closed: it stays away for as long as the same is typed. */
  private dismissed: number | null = null;
  private sizes: ResizeObserver | null = null;

  constructor() {
    super();
    this.value = '';
    this.kind = 'js';
    this.label = '';
    this.tokens = [];
    this.readonly = false;
    this.marks = [];
    this.t = dutch;
    this.lines = [[]];
    this.top = 0;
    this.rows = 0;
    this.found = null;
    this.active = 0;
    this.point = -1;
  }

  static override styles = [sharedStyles, css`
    /* as high as its lines, up to so many; whoever gives it a height fills that */
    :host {
      display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; min-height: 0; max-height: calc(var(--_line) * 26);
      --_size: var(--code-font-size); --_line: var(--code-line-height);
    }
    @media (pointer: coarse) { :host { --_size: var(--code-font-size-touch); --_line: var(--code-line-height-touch); } }
    .box { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); min-height: 0; }
    .code {
      display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); min-height: calc(var(--_line) * 4); overflow: hidden;
      border-radius: var(--field-radius); background: var(--code-bg); color: var(--code-fg);
      font-family: var(--share-code-font); font-size: var(--_size); line-height: var(--_line);
      --_above: calc(var(--space-12) + var(--_first, 0) * var(--_line));
    }
    /* over the lines, which have a colour of their own up to the edge */
    .box::after {
      content: ""; position: absolute; inset: 0; border-radius: var(--field-radius); pointer-events: none;
      box-shadow: inset 0 0 0 var(--field-outline-width) transparent; transition: box-shadow var(--motion-effects);
    }
    .box:focus-within::after { box-shadow: inset 0 0 0 var(--field-outline-width) var(--field-focus); }
    /* under the letters: what holds these is moved, and so is a ground of its own */
    .current { position: absolute; z-index: var(--layer-code-line); left: 0; right: 0; top: calc(var(--space-12) + var(--_here, 0) * var(--_line)); height: var(--_line); background: var(--code-line-bg); }
    .current[hidden] { display: none; }
    .numbers { grid-area: 1 / 1; min-height: 0; padding-top: var(--_above); color: var(--code-number-fg); transform: translateY(var(--_y, 0)); user-select: none; -webkit-user-select: none; }
    .nr, .widest {
      display: grid; grid-template-columns: var(--icon-xs) minmax(0, 1fr); align-items: center; column-gap: var(--space-6); height: var(--_line); padding: 0 var(--space-10) 0 var(--space-6);
      --icon-size: var(--icon-xs);
    }
    :is(.nr, .widest) > span { grid-column: 2; text-align: end; }
    /* the last number is as wide as they get, also when it is not in sight */
    .widest { height: 0; overflow: hidden; visibility: hidden; }
    .layer { grid-area: 1 / 2; min-width: 0; min-height: 0; overflow: hidden; pointer-events: none; user-select: none; -webkit-user-select: none; }
    /* the colour of a line goes on under all that can be scrolled to */
    .lines { position: relative; width: max-content; min-width: calc(100% - var(--_x, 0px)); height: calc(var(--_count, 1) * var(--_line) + var(--space-12) + var(--_line)); padding-top: var(--_above); transform: translate(var(--_x, 0), var(--_y, 0)); }
    .line { height: var(--_line); padding: 0 var(--space-14) 0 var(--space-4); }
    /* a tint that leaves every letter on it readable; the number has the colours of danger or attention themselves */
    .line.error { background: color-mix(in srgb, var(--c-error) var(--state-dragged), transparent); }
    .line.warning, .line.tip { background: color-mix(in srgb, var(--c-warn) var(--state-dragged), transparent); }
    .nr.error { background: var(--code-mark-bg); color: var(--c-on-error-container); font-weight: var(--weight-strong); }
    .nr.warning, .nr.tip { background: var(--c-warn-container); color: var(--c-on-warn-container); font-weight: var(--weight-strong); }
    /* the letters of the one lie on those of the other: whatever moves a letter is the same for both */
    textarea {
      all: unset; box-sizing: border-box; position: relative; grid-area: 1 / 2; min-width: 0; min-height: 0; padding: var(--space-12) var(--space-14) var(--_line) var(--space-4);
      cursor: text; overflow: auto; overscroll-behavior-x: contain; color: transparent; caret-color: var(--code-fg);
    }
    textarea, .lines { white-space: pre; letter-spacing: normal; font-kerning: none; font-variant-ligatures: none; tab-size: 2; text-align: start; }
    textarea:focus-visible { outline: none; }
    /* it lies over the letters, as the bars to scroll with do */
    textarea::selection { color: transparent; background: color-mix(in srgb, var(--c-primary) var(--state-dragged), transparent); }
    .word { color: var(--code-word); }
    .name { color: var(--code-name); }
    .text { color: var(--code-text); }
    .number { color: var(--code-number-fg); }
    .comment { color: var(--code-comment); }
    /* under the letters and over nothing of them, so that they stay where they are */
    .wrong { text-decoration-line: underline; text-decoration-style: wavy; text-decoration-color: var(--code-wrong); text-decoration-skip-ink: none; }
    .here { display: inline-block; height: var(--_line); vertical-align: top; }

    .list {
      position: absolute; z-index: var(--layer-menu); left: var(--_x, 0); top: var(--_y, 100%); width: min(var(--field-list-width), 100%); padding: var(--space-6) 0; overflow: hidden;
      border-radius: var(--field-list-radius); background: var(--field-list-bg); color: var(--c-on-surface); box-shadow: var(--shadow-overlay);
    }
    .options { --_row: max(var(--field-list-row-height), var(--target-min)); max-height: calc(var(--_row) * 5.5); overflow: auto; overscroll-behavior: contain; }
    .option {
      cursor: pointer; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: center; align-items: baseline; gap: var(--space-2) var(--space-10); min-height: var(--_row);
      padding: var(--space-4) var(--space-14); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line);
    }
    .option:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .option[aria-selected="true"] { background: var(--field-list-selected-bg); color: var(--field-list-selected-fg); }
    .option code { font-family: var(--share-code-font); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); overflow-wrap: anywhere; }
    .option[aria-selected="true"] code { font-weight: var(--weight-strong); }
    .group { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .option[aria-selected="true"] .group { color: inherit; }
    .about { grid-column: 1 / -1; grid-row: 2; }

    .tools { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--target-min) - var(--chip-height)) var(--space-8); padding: calc((var(--target-min) - var(--chip-height)) / 2) 0; }
    .tools button {
      all: unset; box-sizing: border-box; cursor: pointer; position: relative; display: inline-flex; align-items: center; gap: var(--space-6); min-height: var(--chip-height); padding: 0 var(--space-12);
      border-radius: var(--chip-radius); background: var(--sheet-row-bg); color: var(--c-on-surface); --icon-size: var(--icon-s);
      font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); ${keptLetters}
    }
    .tools button:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--sheet-row-bg)); }
    .tools button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .keys { font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--c-on-surface-variant); }
    /* a touch screen has no such keys */
    @media (hover: none) { .keys { display: none; } }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener('selectionchange', this.stand);
    // what is in sight can be something else by now
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener('selectionchange', this.stand);
    if (this.rest !== null) this.read();
    this.found = null;
    this.sizes?.disconnect();
    this.sizes = null;
  }

  override focus(options?: FocusOptions): void {
    this.area?.focus(options);
  }

  /** Goes on at a place in the code, both counted from 1, and shows it. */
  async goTo(line: number, column = 1): Promise<void> {
    // its text can be on its way
    await this.updateComplete;
    const { area } = this;
    if (!area) return;
    const all = this.text.split('\n');
    const row = Math.min(Math.max(line, 1), all.length) - 1;
    const place = all.slice(0, row).reduce((sum, { length }) => sum + length + 1, 0) + Math.min(Math.max(column, 1) - 1, all[row]!.length);
    this.found = null;
    area.focus();
    area.setSelectionRange(place, place);
    await this.reveal(place, true);
  }

  /** Puts a text where the caret is, in the place of what is chosen, as typing it would. False when nothing can be put there now. */
  insert(text: string): boolean {
    const { area } = this;
    if (!area || this.readonly) return false;
    this.write(area.selectionStart, area.selectionEnd, plainEnds(text));
    return true;
  }

  /** Scrolls to a place in the code when that is not in sight: with lines on both sides of it, or no further than it takes. */
  private async reveal(place: number, isAmid = false): Promise<void> {
    const { area, lineHeight } = this;
    if (!area) return;
    const { scrollTop, clientHeight } = area;
    const top = placeIn(this.lines, place).line * lineHeight;
    const least = top + 2 * lineHeight - clientHeight;
    if (top < scrollTop || least > scrollTop) area.scrollTop = isAmid ? Math.max(0, top - clientHeight / 2) : top < scrollTop ? top : least;
    this.point = place;
    this.follow();
    await this.updateComplete;
    const here = this.shadowRoot!.querySelector<HTMLElement>('.here');
    if (!here) return;
    const { offsetLeft: left } = here;
    if (left < area.scrollLeft || left >= area.scrollLeft + area.clientWidth) area.scrollLeft = left < area.clientWidth ? 0 : left - area.clientWidth / 2;
    this.follow();
  }

  private get area(): HTMLTextAreaElement | null {
    return this.shadowRoot?.querySelector('textarea') ?? null;
  }

  private get lineHeight(): number {
    return this.shadowRoot?.querySelector<HTMLElement>('.line')?.offsetHeight ?? 0;
  }

  // --- the text and its colours -----------------------------------------------------------------------------------------

  /** Gives the code its colours. */
  private read(): void {
    if (this.rest !== null) clearTimeout(this.rest);
    this.rest = null;
    this.lines = readCode(this.text, this.kind).lines;
  }

  /** Takes over what stands in the field, and tells it. */
  private typed(): void {
    const { area, text } = this;
    if (!area || area.value === text) return;
    this.text = area.value;
    this.value = area.value;
    this.lines = carried(this.lines, changeBetween(text, this.text), this.text);
    this.point = -1;
    if (this.rest !== null) clearTimeout(this.rest);
    this.rest = setTimeout(() => this.read(), REST_MS);
    this.dispatchEvent(new CustomEvent('change', { detail: { value: this.text }, bubbles: true, composed: true }));
  }

  private onInput(event: Event): void {
    event.stopPropagation();
    if (this.writing) return;
    this.typed();
    // while a letter is put together there is nothing to offer yet; a list that is there goes along, as some keyboards put every word together
    if (this.found || !(event as InputEvent).isComposing) this.seek();
  }

  private onComposed(): void {
    // it can be what is written that ends it
    if (this.writing) return;
    this.typed();
    this.seek();
  }

  /** Puts a text in the place of a piece of the code, as typing it would: the browser itself can undo it. */
  private write(from: number, to: number, put: string, [start, end]: readonly [number, number] = [from + put.length, from + put.length]): void {
    const { area, text } = this;
    if (!area) return;
    const { selectionDirection } = area;
    this.found = null;
    this.writing = true;
    try {
      area.focus();
      area.setSelectionRange(from, to);
      // the browser puts it where the focus is, and a field that is not shown cannot have that
      const isHere = this.shadowRoot!.activeElement === area;
      if (isHere && put === '') document.execCommand?.('delete');
      else if (isHere) document.execCommand?.('insertText', false, put);
      if (area.value === text) area.setRangeText(put, from, to);
      area.setSelectionRange(start, end, selectionDirection);
    } finally { this.writing = false; }
    this.typed();
    // a browser only scrolls along with what is really typed
    if (start === end) void this.reveal(end);
  }

  /** Moves the lines that are chosen in or back, and they stay chosen. */
  private shift(into: boolean): void {
    const { area, text } = this;
    if (!area) return;
    const { selectionStart, selectionEnd } = area;
    const isChosen = selectionEnd > selectionStart;
    const start = startOfLine(text, selectionStart);
    // up to the start of a line, that one is not chosen
    const last = text.indexOf('\n', isChosen && text[selectionEnd - 1] === '\n' ? selectionEnd - 1 : selectionEnd);
    const end = last < 0 ? text.length : last;
    const step = /^\t/m.test(text) ? '\t' : STEP;
    const rows = text.slice(start, end).split('\n');
    const moves: { at: number; by: number }[] = [];
    let at = start;
    const next = rows.map((row) => {
      const by = into ? (row || rows.length === 1 ? step.length : 0) : -(/^(?:\t| {1,2})/.exec(row)?.[0].length ?? 0);
      moves.push({ at, by });
      at += row.length + 1;
      return by > 0 ? step + row : row.slice(-by);
    }).join('\n');
    this.found = null;
    if (next === text.slice(start, end)) return;
    const moved = (place: number, isFirst: boolean): number => moves.reduce((sum, move) => {
      if (move.at > place || (move.at === place && (move.by < 0 || (isFirst && isChosen)))) return sum;
      return sum + Math.max(move.by, move.at - place);
    }, place);
    this.write(start, end, next, [moved(selectionStart, true), moved(selectionEnd, false)]);
  }

  /** A new line that begins as far in as this one. */
  private breakLine(area: HTMLTextAreaElement): void {
    const { selectionStart, selectionEnd } = area;
    const before = this.text.slice(startOfLine(this.text, selectionStart), selectionStart);
    this.write(selectionStart, selectionEnd, `\n${/^[ \t]*/.exec(before)![0]}`);
  }

  private onButton(into: boolean): void {
    const button = this.shadowRoot!.activeElement;
    this.shift(into);
    // who got here with the keyboard can press it again
    if (button instanceof HTMLButtonElement) button.focus();
  }

  private onKey(event: KeyboardEvent): void {
    const { area } = this;
    // while a letter is put together the keys are for that
    if (!area || event.isComposing || this.readonly) return;
    const { key, altKey } = event;
    const isCommand = event.ctrlKey || event.metaKey;
    if (isCommand && !altKey && (key === ']' || key === '[')) {
      // also when nothing moves: a browser would go to another page
      event.preventDefault();
      this.shift(key === ']');
      return;
    }
    if (altKey && key === 'ArrowDown') {
      event.preventDefault();
      this.dismissed = null;
      this.seek();
      return;
    }
    if (isCommand || altKey) return;
    const { found, active } = this;
    if (!found) {
      if (key !== 'Enter') return;
      event.preventDefault();
      this.breakLine(area);
      return;
    }
    const { length } = found.list;
    switch (key) {
      case 'ArrowDown': this.active = (active + 1) % length; break;
      case 'ArrowUp': this.active = (active + length - 1) % length; break;
      case 'Enter': this.take(found.list[active]!); break;
      case 'Escape':
        // it is about the list, not about the window around the field
        event.stopPropagation();
        this.dismissed = found.from;
        this.found = null;
        break;
      case 'Tab': this.found = null; return;
      default: return;
    }
    event.preventDefault();
  }

  private onKeyUp({ key }: KeyboardEvent): void {
    if (this.found && ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(key)) this.seek();
  }

  private onPaste(event: ClipboardEvent): void {
    const data = event.clipboardData;
    // a table or a text can bring a picture of itself
    if (this.readonly || !data || data.getData('text/plain') !== '' || ![...data.items].some(({ kind, type }) => kind === 'file' && type.startsWith('image/'))) return;
    event.preventDefault();
    this.dispatchEvent(new CustomEvent('paste-image', { detail: { data }, bubbles: true, composed: true }));
  }

  // --- the list ---------------------------------------------------------------------------------------------------------

  /** Looks what can be filled in at the caret. */
  private seek(): void {
    const { area, text } = this;
    const caret = area?.selectionEnd ?? 0;
    const found = area && !this.readonly && area.selectionStart === caret ? suggest(text, caret, this.kind, this.tokens) : null;
    if (found?.from !== this.dismissed) this.dismissed = null;
    this.found = found && this.dismissed === null ? found : null;
    this.active = 0;
    this.point = this.found ? caret : -1;
  }

  private take({ insert }: Suggestion): void {
    const { found, area } = this;
    if (!found || !area) return;
    this.write(found.from, Math.max(found.from, area.selectionEnd), insert);
  }

  /** Lays the list at the line of the caret: under it, or above it where that has more room. It goes when that line is out of sight. */
  private place(): void {
    const root = this.shadowRoot!;
    const list = root.querySelector<HTMLElement>('.list');
    if (!list) return;
    const box = root.querySelector('.box')!.getBoundingClientRect();
    const here = root.querySelector('.here')?.getBoundingClientRect();
    if (!here || here.bottom < box.top || here.top > box.bottom) { this.found = null; return; }
    const { width, height } = list.getBoundingClientRect();
    const isAbove = here.bottom + height > innerHeight && here.top > height;
    list.style.setProperty('--_x', pixels(Math.max(0, Math.min(here.left - box.left, box.width - width))));
    list.style.setProperty('--_y', pixels((isAbove ? here.top - height : here.bottom) - box.top));
  }

  // --- what is in sight -------------------------------------------------------------------------------------------------

  /** Lays what is behind the field where that has scrolled to, and sees which lines are in sight. */
  private follow(): void {
    const { area, lineHeight } = this;
    if (!area) return;
    const { style } = this.shadowRoot!.querySelector<HTMLElement>('.code')!;
    style.setProperty('--_x', pixels(-area.scrollLeft));
    style.setProperty('--_y', pixels(-area.scrollTop));
    // it has no size while it is not shown
    if (lineHeight === 0) return;
    this.top = Math.floor(area.scrollTop / lineHeight);
    this.rows = Math.ceil(area.clientHeight / lineHeight) + 1;
  }

  /** Lays the band behind the line of the caret. Nothing is drawn anew for that: the caret goes everywhere. */
  private readonly stand = (): void => {
    const { area } = this;
    if (!area) return;
    const isHere = this.shadowRoot!.activeElement === area && area.selectionStart === area.selectionEnd;
    const line = isHere ? this.text.slice(0, area.selectionStart).split('\n').length : 0;
    // a line with a problem has a colour already, and on two of them not every letter can be read
    const isBand = isHere && !this.marks.some((mark) => mark.line === line);
    if (isBand) this.shadowRoot!.querySelector<HTMLElement>('.code')!.style.setProperty('--_here', String(line - 1));
    for (const band of this.shadowRoot!.querySelectorAll<HTMLElement>('.current')) band.hidden = !isBand;
  };

  protected override willUpdate(changed: PropertyValues<this>): void {
    const text = plainEnds(this.value ?? '');
    if (!changed.has('kind') && text === this.text) return;
    this.text = text;
    this.found = null;
    this.point = -1;
    this.read();
  }

  protected override updated(changed: PropertyValues<this>): void {
    const { area, text } = this;
    if (!area) return;
    if (area.value !== text) {
      const { to, by } = changeBetween(area.value, text);
      const { selectionStart, selectionEnd, scrollLeft, scrollTop } = area;
      const isHere = this.shadowRoot!.activeElement === area;
      area.value = text;
      // the caret stays with what is around it
      const moved = (place: number): number => (place >= to ? place + by : Math.min(place, text.length));
      if (isHere) area.setSelectionRange(moved(selectionStart), moved(selectionEnd));
      area.scrollLeft = scrollLeft;
      area.scrollTop = scrollTop;
    }
    const { style } = this.shadowRoot!.querySelector<HTMLElement>('.code')!;
    style.setProperty('--_first', String(this.first));
    style.setProperty('--_count', String(this.lines.length));
    this.follow();
    this.stand();
    if (!this.sizes && this.isConnected && typeof ResizeObserver !== 'undefined') {
      this.sizes = new ResizeObserver(() => this.follow());
      this.sizes.observe(area);
    }
    if (!this.found) return;
    const own = changed as PropertyValues;
    if (own.has('found') || own.has('active')) this.shadowRoot!.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    this.place();
  }

  // --- drawing ----------------------------------------------------------------------------------------------------------

  private renderRuns(runs: readonly InkRun[], point: number, words: readonly { at: number; length: number }[]): TemplateResult[] {
    const isWrong = (at: number): boolean => words.some((word) => at >= word.at && at < word.at + word.length);
    const ink = (from: number, to: number): TemplateResult[] => cut(runs, from, to).map(({ text, ink: colour }) => html`<span class=${isWrong(from) ? `${colour} wrong` : colour}>${text}</span>`);
    if (point < 0 && words.length === 0) return ink(0, Infinity);
    const edges = [...new Set([0, ...(point < 0 ? [] : [point]), ...words.flatMap(({ at, length }) => [at, at + length])])].sort((a, b) => a - b);
    return edges.map((from, index) => html`${from === point ? html`<span class="here"></span>` : nothing}${ink(from, edges[index + 1] ?? Infinity)}`);
  }

  private renderCode(): TemplateResult {
    const { lines, top, rows, found, point, readonly, t } = this;
    const from = this.first = Math.max(0, Math.min(top, lines.length - 1) - SPARE);
    const drawn = lines.slice(from, top + rows + SPARE).map((runs, index) => ({ runs, line: from + index }));
    const at = point < 0 ? null : placeIn(lines, point);
    const toneOf = (line: number): typeof TONES[number] | undefined => TONES.find(({ tone }) => this.marks.some((mark) => mark.line === line + 1 && mark.tone === tone));
    const wordsOf = (line: number): { at: number; length: number }[] => this.marks.flatMap((mark) => (mark.line === line + 1 && mark.word ? [mark.word] : []));
    const keyOf = ({ line }: { line: number }): number => line;
    return html`<div class="code">
      <div class="numbers" aria-hidden="true"><div class="current" hidden></div><div class="widest"><span>${lines.length}</span></div>${repeat(drawn, keyOf, ({ line }) => {
        const wrong = toneOf(line);
        return html`<div class=${`nr ${wrong?.tone ?? ''}`}>${wrong ? html`<mh-icon name=${wrong.icon}></mh-icon>` : nothing}<span>${line + 1}</span></div>`;
      })}</div>
      <div class="layer" aria-hidden="true"><div class="lines"><div class="current" hidden></div>${repeat(drawn, keyOf, ({ runs, line }) => html`<div class=${`line ${toneOf(line)?.tone ?? ''}`}>${this.renderRuns(runs, at?.line === line ? at.at : -1, wordsOf(line))}</div>`)}</div></div>
      <textarea wrap="off" rows="1" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" ?readonly=${readonly} aria-label=${this.label}
        aria-describedby=${readonly ? nothing : 'help'} aria-invalid=${this.marks.some(({ tone }) => tone === 'error') ? 'true' : 'false'}
        role=${readonly ? nothing : 'combobox'} aria-autocomplete=${readonly ? nothing : 'list'} aria-expanded=${readonly ? nothing : found ? 'true' : 'false'}
        aria-controls=${found ? 'list' : nothing} aria-activedescendant=${found ? `option-${this.active}` : nothing}
        @input=${(event: Event) => this.onInput(event)} @compositionend=${() => this.onComposed()} @keydown=${(event: KeyboardEvent) => this.onKey(event)} @keyup=${(event: KeyboardEvent) => this.onKeyUp(event)}
        @click=${() => { if (this.found) this.seek(); }} @focus=${this.stand} @selectionchange=${this.stand} @blur=${() => { this.found = null; this.stand(); }} @paste=${(event: ClipboardEvent) => this.onPaste(event)}
        @scroll=${() => { this.follow(); if (this.found) this.place(); }}></textarea>
      <span class="unseen" role="status">${!found ? '' : found.list.length === 1 ? t('workbench.suggested.one') : t('workbench.suggested.other', { n: found.list.length })}</span>
    </div>`;
  }

  private renderList(list: readonly Suggestion[]): TemplateResult {
    const { t, active } = this;
    // the focus stays in the text, also with a finger
    const keep = (event: Event): void => event.preventDefault();
    return html`<div class="list" @pointerdown=${keep} @mousedown=${keep}>
      <div class="options" id="list" role="listbox" aria-label=${t('workbench.suggestions')}>${list.map((one, index) => html`
        <div class="option" id=${`option-${index}`} role="option" aria-selected=${index === active ? 'true' : 'false'} @click=${() => this.take(one)}>
          <code>${one.label}</code> ${index === active ? html`<span class="about">${typeof one.about === 'string' ? t(`workbench.api.${one.about}`) : t('workbench.token')}</span>` : nothing} <span class="group">${t(`workbench.group.${one.group}`)}</span>
        </div>`)}</div>
    </div>`;
  }

  override render() {
    const { t, found } = this;
    return html`<div class="box">${this.renderCode()}${found ? this.renderList(found.list) : nothing}</div>
      ${this.readonly ? nothing : html`<div class="tools" @mousedown=${(event: Event) => event.preventDefault()}>
        <button type="button" class="hit" @click=${() => this.onButton(true)}><mh-icon name="format_indent_increase"></mh-icon>${t('workbench.indent')}</button>
        <button type="button" class="hit" @click=${() => this.onButton(false)}><mh-icon name="format_indent_decrease"></mh-icon>${t('workbench.outdent')}</button>
        <span class="keys" id="help">${t('workbench.codeHelp')}</span>
      </div>`}`;
  }
}

if (!customElements.get('mh-code-area')) customElements.define('mh-code-area', MhCodeArea);

declare global {
  interface HTMLElementTagNameMap { 'mh-code-area': MhCodeArea }
}
