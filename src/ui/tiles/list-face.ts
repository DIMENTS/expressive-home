import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import type { WidgetTileSpec } from '../../dashboard/types';
import { widgetName } from '../../widgets/catalog';
import { addRow, clearDone, FRESH_MS, isFresh, LIST_LIMITS, listView, moveRow, offeredWords, putBack, removeRow, renameRow, rowKey, tickRow, type ListRow, type ListView } from '../../widgets/list';
import { STORE_ID, type StoreChange, type StoreClient, type StoreOp, type StoreReason, type StoreSight, type WidgetStore } from '../../widgets/stores';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { aboveKeyboard } from '../parts/above-keyboard';
import { observeLongPress } from '../parts/long-press';
import type { MenuGroup, MenuItem } from '../parts/menu';
import { keptLetters, pulseStyles, sharedStyles } from '../parts/shared-styles';
import { drawnHead, drawnPart } from '../parts/drawn-head';
import '../parts/icon';
import type { MhSheet } from '../parts/sheet';
import type { MhTextField } from '../parts/text-field';
import '../parts/text-field';
import { pixels } from '../pixels';
import { tellFault } from './read-say';

/** The most rows of lines a tile without a chosen height shows. */
const MOST_ROWS = 8;
/** From this many columns on the lines stand in two columns on a wall tablet. */
const TWO_COLUMNS = 3;
/** A whole list with more lines than this is drawn in parts. */
const AT_ONCE = 60;
/** The lines of one part: as many as fill the window. */
const PART = 24;
/** What changed elsewhere is said at most this often. */
const SAY_MS = 10_000;
/** A list that takes longer than this to look through is not looked through at every key. */
const SLOW_MS = 4;
/** How long nobody types before it is. */
const REST_MS = 150;

/** What every key of a line starts with. */
const LINE = rowKey('');
const isLine = (key: string): boolean => key.startsWith(LINE);
const lineOf = (key: string): string => key.slice(LINE.length);
const keyOf = (op: StoreOp): string => ('set' in op ? op.set : op.remove);

const media = (query: string): boolean => typeof matchMedia === 'function' && matchMedia(query).matches;
/** Safari, or another browser that is Safari inside, in a page that was not put on the home screen: that forgets what was not visited for a week. */
export const forgetsSoon = (): boolean => (navigator.vendor ?? '').startsWith('Apple') && !media('(display-mode: standalone)') && (navigator as { standalone?: boolean }).standalone !== true;

/** The sheet an element stands in, also from inside another shadow tree. */
function sheetAround(element: Element): MhSheet | null {
  for (let node: Element | null = element; node;) {
    const sheet: MhSheet | null = node.closest('mh-sheet');
    if (sheet) return sheet;
    const root = node.getRootNode();
    node = root instanceof ShadowRoot ? root.host : null;
  }
  return null;
}
/** A text that has to fit above a few choices. */
const short = (text: string): string => ([...text].length > LIST_LIMITS.word ? `${[...text].slice(0, LIST_LIMITS.word).join('').trim()}…` : text);
/** Pressing this leaves the focus where it is. */
const keepFocus = (event: Event): void => event.preventDefault();

/** What is shown of a list: how many open lines, whether what was ticked off has its row, whether there is room to unfold it, and how many lines of it are shown then. */
interface Plan { lines: number; checked: boolean; unfolds: boolean; done: number }
/** Where the focus was before a change: on a line or its menu, or on something else. */
interface Focused { element: Element; id: string | null; menu: boolean; after: string[] }
/** A line whose text is being changed: what is typed by now and what the field had before that, or nothing yet, and where the line stood when it became a field. */
interface Renaming { id: string; typed: { text: string; from: string } | null; done: boolean; at: number }

/** What the height that is left goes to. */
const LINES = '.offers, .rows, .more, .checked';

/** What a combobox tells of its suggestions. */
const OFFERS = 'offers';
const offerId = (index: number): string => `offer-${index}`;

/**
 * A list to tick off, on a tile or whole in a window: its title with how many are open, every line a box over the whole
 * width, and what was ticked off folded under them. Nothing in it scrolls: a tile without a chosen height grows with the
 * list up to eight rows of lines, one with a height shows what fits, and what is left is in the window. Above the lines is
 * a field to add one, with what was on the list before to choose from; on a wall tablet that opens with the plus in the
 * title. A line can be changed, moved and taken away with its menu, that holding the line opens too, and moved with Alt
 * and an arrow; in kiosk mode not. It listens to its store while it is on the page, and says that somebody looks while it can be seen.
 */
export class MhListFace extends LitElement {
  static override properties = {
    ctx: { attribute: false }, spec: { attribute: false }, ownStates: { attribute: false }, cols: { type: Number },
    wide: { type: Boolean, reflect: true }, compact: { type: Boolean, reflect: true }, editing: { type: Boolean, reflect: true },
    fill: { type: Boolean, reflect: true }, whole: { type: Boolean, reflect: true }, unfolded: { type: Boolean },
    sight: { state: true }, spoken: { state: true }, typed: { state: true }, offered: { state: true }, active: { state: true }, adding: { state: true },
    renaming: { state: true }, menuOf: { state: true },
  };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec;
  /** The columns of the tile. */
  declare cols: number;
  declare wide: boolean;
  declare compact: boolean;
  /** With which states own CSS draws its head, after the name of each part; empty when it does not. */
  declare ownStates: string;
  /** The tile is one button now: nothing in here answers. */
  declare editing: boolean;
  /** The height is given: as many lines as fit. */
  declare fill: boolean;
  /** In the window with the whole list: without a limit or a title of its own. */
  declare whole: boolean;
  /** What was ticked off is unfolded. */
  declare unfolded: boolean;
  private declare sight: StoreSight | null;
  /** What a screen reader hears. */
  private declare spoken: string;
  private declare typed: string;
  /** What was on the list before and fits what is typed. */
  private declare offered: string[];
  /** Which of those the arrows chose; -1 is what is typed itself. */
  private declare active: number;
  /** The field is open, where it is closed until somebody asks for it. */
  private declare adding: boolean;
  private declare renaming: Renaming | null;
  /** The line whose menu is open; empty for that of the list itself. */
  private declare menuOf: string | null;

  private client: StoreClient | null = null;
  private store: WidgetStore | null = null;
  private view: ListView | null = null;
  /** The list as it is drawn. */
  private drawnView: ListView | null = null;
  private stopListening: (() => void) | null = null;
  private stopLooking: (() => void) | null = null;
  private visible = false;
  private watcher: IntersectionObserver | null = null;
  private resize: ResizeObserver | null = null;
  /** The text every line had last, for what is said of one that is gone. */
  private readonly texts = new Map<string, string>();
  /** The keys the store itself said it refused, so that the answer does not say it once more. */
  private readonly refusedKeys = new Set<string>();

  private news: { name: string | null } | null = null;
  private newsTimer: ReturnType<typeof setTimeout> | null = null;
  private freshTimer: ReturnType<typeof setTimeout> | null = null;

  /** What the last measurement gave: the height left for lines when that is given, that of one, and of the row of what was ticked off. */
  private room: number | null = null;
  private rowHigh = 0;
  private checkedHigh = 0;
  private told = 0;
  private plan: Plan = { lines: 0, checked: false, unfolds: false, done: 0 };

  /** How many lines of the whole list are drawn by now; more of them come once these are on the screen. */
  private drawTo = 0;
  private drawsMore = false;
  /** Lines came at the end alone: nothing moves for them. */
  private grew = false;

  /** Looking through the list takes long here. */
  private slow = false;
  private restTimer: ReturnType<typeof setTimeout> | null = null;
  /** Until the finger that is on it now is lifted. */
  private lifted: Promise<void> = Promise.resolve();
  private stopKeeping: (() => void) | null = null;

  private goal: { ids: string[]; pointed: boolean } | null = null;
  /** Whether a finger or a mouse was the last to do something here; as long as nobody did anything as well. */
  private pointed = true;
  private focused: Focused | null = null;
  private drawn = '';
  /** What was told last of how many lines are open. */
  private counted: number | null = null;
  private readonly wasAt = new Map<string, { x: number; y: number }>();
  /** Every line that can be held, and how to stop that. */
  private readonly held = new Map<HTMLElement, () => void>();

  static override styles = [sharedStyles, pulseStyles, css`
    :host { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; text-align: start; --_row: var(--list-row-height); }
    :host([wall]) { --_row: var(--list-row-height-wall); }
    /* what it holds gives it no height, or it would make the room that it fills */
    :host([fill]) { contain: size; }
    .list { position: relative; display: flex; flex-direction: column; flex: 1; min-width: 0; border: 0 solid; }
    :focus-visible { outline-offset: calc(var(--focus-width) * -1); }

    .head { display: flex; align-items: center; gap: var(--space-8); min-width: 0; min-height: var(--target-min); }
    /* where both do not fit beside each other, how many are open goes under the title */
    .title { display: flex; flex-wrap: wrap; align-items: center; gap: 0 var(--space-8); flex: 1; min-width: 0; }
    .narrow .title { flex-flow: column nowrap; align-items: stretch; gap: 0; }
    .narrow .name { flex: none; }
    .does { display: flex; flex: none; align-items: center; gap: var(--space-8); }
    /* on the wall one column can be hardly wider than the two buttons: with a title that does not fit beside them they go under it together, one at each end; no higher than a finger needs */
    :host([wall]) .narrow { flex-wrap: wrap; row-gap: var(--space-4); --_row: var(--target-min); }
    :host([wall]) .narrow .title { flex: 999 0 auto; max-width: 100%; }
    :host([wall]) .narrow .does { flex: 1 0 auto; justify-content: space-between; }
    .name { flex: 1 1 auto; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); font-weight: var(--weight-strong); }
    .count { flex: none; color: var(--tile-state-fg); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
    .say, .full { margin: 0; padding-block: var(--space-10); color: var(--tile-state-fg); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .loading { height: var(--_row); border-radius: var(--tile-cell-radius); background: var(--chart-area); animation: pulse var(--motion-pulse) var(--easing-pulse) infinite; }

    ul { list-style: none; margin: 0; padding: 0; min-width: 0; }
    .two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: var(--space-24); }
    /* the lines reach into the space around them, so that their boxes stand under the title */
    .item { display: flex; align-items: center; min-width: 0; margin-inline: calc(var(--space-8) * -1); border-radius: var(--tile-cell-radius); transition: transform var(--motion-spatial); }
    /* hundreds of lines cost little: what is out of sight counts as one line high until it was seen */
    :host([whole]) .item { content-visibility: auto; contain-intrinsic-block-size: auto var(--_row); }
    .item[data-moving] { transition: none; transform: translate(var(--_dx), var(--_dy)); }
    .item[data-fresh] { background: var(--list-fresh-row-bg); }
    button { all: unset; box-sizing: border-box; cursor: pointer; touch-action: manipulation; border-radius: var(--tile-cell-radius); }
    button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(var(--focus-width) * -1); }
    button:hover:not([aria-disabled="true"]) { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .row { display: flex; align-items: center; gap: var(--space-12); flex: 1; min-width: 0; min-height: var(--_row); padding-inline: var(--space-8); -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); --icon-size: var(--icon-l); }
    .row[aria-disabled="true"] { cursor: default; }
    .row[aria-disabled="true"] .box { opacity: var(--state-disabled-content); }
    .row:has(+ .dots) { padding-inline-end: 0; }
    .box { flex: none; color: var(--tile-state-fg); }
    .dots { flex: none; display: grid; place-items: center; width: var(--target-min); height: var(--_row); color: var(--tile-state-fg); --icon-size: var(--icon-m); }
    .dots[aria-expanded="true"] { background: color-mix(in srgb, currentColor var(--state-pressed), transparent); }
    .head .dots { margin-inline-end: calc(var(--space-8) * -1); }
    /* a field as high as the line it is of: nothing around it moves */
    mh-text-field { flex: 1; min-width: 0; margin-inline: var(--space-4) var(--space-8); --field-height: var(--_row); --field-radius: var(--shape-full); --field-bg: var(--tile-cell-bg); }
    :host([whole]) mh-text-field { --field-bg: var(--c-surface-container-high); }
    .item > .box { margin-inline-start: var(--space-8); --icon-size: var(--icon-l); }
    .words { display: flex; align-items: center; gap: var(--space-12); flex: 1; min-width: 0; }
    .text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    :host([whole]) .text { padding-block: var(--space-8); overflow: visible; white-space: normal; overflow-wrap: anywhere; }
    /* in one column the words come first: what does not fit beside them goes to a second line, that is not seen */
    .one .words { flex-wrap: wrap; align-content: flex-start; row-gap: 0; height: calc(var(--type-body-l-size) * var(--type-body-l-line)); overflow: hidden; }
    .one .text { flex: 1 1 auto; max-width: 100%; }
    .done .text { color: var(--tile-state-fg); text-decoration: line-through; }
    .waits { color: var(--tile-state-fg); --icon-size: var(--icon-s); }
    .badge { flex: none; padding: var(--space-2) var(--space-10); border-radius: var(--shape-full); background: var(--list-fresh-bg); color: var(--list-fresh-fg); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); font-weight: var(--weight-strong); }

    .add { display: flex; align-items: center; gap: var(--space-8); padding-block-end: var(--space-4); }
    input { all: unset; box-sizing: border-box; flex: 1; min-width: 0; height: var(--_row); padding-inline: var(--space-16); border-radius: var(--shape-full); background: var(--tile-cell-bg); color: var(--field-fg);
      box-shadow: inset 0 0 0 var(--field-outline-width) transparent; transition: box-shadow var(--motion-effects); text-overflow: ellipsis; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); }
    :host([whole]) input { background: var(--field-bg); }
    input::placeholder { color: var(--list-hint-fg); }
    :host([whole]) input::placeholder { color: var(--field-label-fg); }
    input:focus-visible { outline: none; box-shadow: inset 0 0 0 var(--field-outline-width) var(--field-focus); }
    .put, .plus { flex: none; display: grid; place-items: center; width: var(--_row); height: var(--_row); border-radius: var(--shape-full); background: var(--list-add-bg); color: var(--list-add-fg); --icon-size: var(--icon-m); }
    .put:hover:not([aria-disabled="true"]), .plus:hover:not([aria-disabled="true"]) { background: color-mix(in srgb, var(--list-add-fg) var(--state-hover), var(--list-add-bg)); }
    .put:focus-visible, .plus:focus-visible { outline-offset: var(--focus-offset); }
    /* in the place of the first lines, as high as those are */
    .offer { display: flex; align-items: center; gap: var(--space-12); min-width: 0; height: var(--_row); margin-inline: calc(var(--space-8) * -1); padding-inline: var(--space-8); border-radius: var(--tile-cell-radius);
      cursor: pointer; touch-action: manipulation; background: var(--list-fresh-row-bg); font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); --icon-size: var(--icon-l); }
    .offer mh-icon { color: var(--tile-state-fg); }
    .offer b { font-weight: var(--weight-strong); }
    .offer[aria-selected="true"] { background: var(--field-list-selected-bg); color: var(--field-list-selected-fg); outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(var(--focus-width) * -1); }
    .offer[aria-selected="true"] mh-icon, .offer[aria-selected="true"] .before { color: inherit; }
    /* the word goes before where it is from */
    .offer .text { flex: 1 0 auto; max-width: calc(100% - var(--icon-l) - 2 * var(--space-12)); padding: 0; white-space: nowrap; overflow: hidden; }
    .before { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tile-state-fg); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); }

    .more, .fold, .clear { display: flex; align-items: center; min-height: var(--target-min); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); ${keptLetters} }
    .more { min-height: var(--_row); padding-inline: var(--space-8); margin-inline: calc(var(--space-8) * -1); font-weight: var(--weight-strong); }
    .checked { display: flex; align-items: center; min-width: 0; border-top: var(--list-rule-width) solid var(--list-rule); }
    .fold { flex: 1; gap: var(--space-12); min-width: 0; color: var(--tile-state-fg); --icon-size: var(--icon-l); }
    .fold span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .clear { flex: none; padding-inline: var(--space-4) var(--space-8); margin-inline-end: calc(var(--space-8) * -1); color: var(--list-clear-fg); font-weight: var(--weight-strong); }
    :host([whole]) .clear { color: var(--button-text-fg); }
    .open:has(+ .revive) { padding-block-end: var(--space-8); }
    .revive { display: grid; place-items: center; min-height: var(--button-height); padding-inline: var(--space-16); border-radius: var(--button-radius); background: var(--button-tonal-bg); color: var(--button-tonal-fg);
      font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); text-align: center; ${keptLetters} }
    .revive:hover { background: color-mix(in srgb, var(--button-tonal-fg) var(--state-hover), var(--button-tonal-bg)); }
    .foot { display: flex; align-items: center; gap: var(--space-6); margin: 0; padding-block: var(--space-6) var(--space-2); color: var(--tile-state-fg); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); --icon-size: var(--icon-xs); }
    .foot span { display: block; }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = undefined as unknown as WidgetTileSpec;
    this.cols = 2;
    this.wide = false;
    this.compact = false;
    this.ownStates = '';
    this.editing = false;
    this.fill = false;
    this.whole = false;
    this.unfolded = false;
    this.sight = null;
    this.spoken = '';
    this.typed = '';
    this.offered = [];
    this.active = -1;
    this.adding = false;
    this.renaming = null;
    this.menuOf = null;
  }

  // listening

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.letGo();
    this.watcher?.disconnect();
    this.watcher = null;
    this.visible = false;
    this.resize?.disconnect();
    this.resize = null;
    this.keepAbove(false);
    for (const stop of this.held.values()) stop();
    this.held.clear();
    for (const timer of [this.newsTimer, this.freshTimer, this.restTimer]) if (timer !== null) clearTimeout(timer);
    [this.newsTimer, this.freshTimer, this.restTimer, this.news] = [null, null, null, null];
  }

  private letGo(): void {
    this.keepText();
    this.stopListening?.();
    this.stopLooking?.();
    [this.stopListening, this.stopLooking, this.store, this.client] = [null, null, null, null];
  }

  /** Follows the store that was chosen, in the stores there are now. */
  private follow(): void {
    const id = this.spec?.settings['store'];
    const client = typeof id === 'string' && STORE_ID.test(id) ? this.ctx?.widgets?.stores ?? null : null;
    if (client === this.client && (client === null || this.store?.id === id)) return;
    this.letGo();
    this.texts.clear();
    [this.sight, this.view, this.drawTo] = [null, null, 0];
    this.empty();
    this.adding = false;
    if (client === null) return;
    this.client = client;
    this.store = client.open(this.spec.widget, id as string);
    this.take(this.store.get());
    this.stopListening = this.store.listen((sight, change) => this.hear(sight, change));
    this.look();
  }

  private take(sight: StoreSight): void {
    this.sight = sight;
    const from = performance.now();
    this.view = listView(sight);
    this.slow = performance.now() - from > SLOW_MS;
    const count = this.view.open.length + this.view.done.length;
    if (this.drawTo === 0 && count > 0) this.drawTo = count > AT_ONCE ? PART : Infinity;
    // what is open now is not offered any more
    if (this.offered.length > 0) this.offer();
    for (const { id, text } of [...this.view.open, ...this.view.done]) this.texts.set(id, text);
  }

  private hear(sight: StoreSight, change: StoreChange | null): void {
    const before = new Set(this.view ? [...this.view.open, ...this.view.done].map(({ id }) => id) : []);
    this.take(sight);
    const lines = change?.keys.filter(isLine) ?? [];
    if (!change || lines.length === 0) return;
    if (change.reason) {
      for (const key of lines) this.refusedKeys.add(key);
      this.refuse(change.reason, lines);
    } else if (change.by === 'elsewhere') {
      const [line] = lines;
      const added = lines.length === 1 && !before.has(lineOf(line!)) ? this.view!.open.find(({ id }) => id === lineOf(line!)) : undefined;
      this.hearNews(added?.text ?? null);
    }
  }

  /** While it can be seen, somebody looks. */
  private look(): void {
    if (this.visible && this.store) this.stopLooking ??= this.store.look();
    else {
      this.stopLooking?.();
      this.stopLooking = null;
    }
  }

  private watch(): void {
    if (this.watcher || this.visible) return;
    if (typeof IntersectionObserver !== 'function') {
      this.visible = true;
      this.look();
      return;
    }
    this.watcher = new IntersectionObserver((entries) => {
      this.visible = entries.some((entry) => entry.isIntersecting);
      this.look();
    });
    this.watcher.observe(this);
  }

  // saying

  /** The same words again are another text, or nobody would hear them. */
  private say(text: string): void {
    this.spoken = text === this.spoken ? `${text}\u00a0` : text;
  }

  /** What changed elsewhere, by its name when it is one line that was added; what comes soon after it is said later, together. */
  private hearNews(name: string | null): void {
    if (!this.visible || this.editing) return;
    if (this.newsTimer !== null) {
      this.news = { name: this.news ? null : name };
      return;
    }
    this.sayNews(name);
  }
  private sayNews(name: string | null): void {
    const { t } = this.ctx;
    this.say(name === null ? t('list.said.changed') : t('list.said.elsewhere', { name }));
    this.newsTimer = setTimeout(() => {
      this.newsTimer = null;
      const { news } = this;
      this.news = null;
      if (news) this.sayNews(news.name);
    }, SAY_MS);
  }

  /** Tells what became of changes that did not go through; the words from before are nobody's concern. */
  private refuse(reason: StoreReason, keys: readonly string[]): void {
    const { t } = this.ctx;
    const lines = keys.filter(isLine);
    const tell = (text: string, icon: IconName, tone: 'info' | 'error'): void => this.ctx.widgets?.lists?.tell({ text, icon, tone });
    if (lines.length === 0) return;
    if (reason === 'conflict') {
      const name = this.texts.get(lineOf(lines[0]!));
      tell(lines.length > 1 ? t('list.conflicts', { n: lines.length }) : name === undefined ? t('list.said.changed') : t('list.conflict', { name }), 'sync', 'info');
    } else {
      tell(t(reason === 'house-full' ? 'list.houseFull' : reason === 'not-allowed' ? 'list.refused' : reason === 'gone' ? 'list.gone' : 'list.full'), 'error', 'error');
    }
  }

  // changing

  /** Sends changes, and tells of what was refused when the store did not say that itself. */
  private async send(store: WidgetStore, ops: readonly StoreOp[]): Promise<('ok' | 'waiting' | StoreReason)[]> {
    if (ops.length === 0) return [];
    for (const op of ops) this.refusedKeys.delete(keyOf(op));
    const results = await store.change(ops);
    const refused = new Map<StoreReason, string[]>();
    results.forEach((result, index) => {
      const key = keyOf(ops[index]!);
      if (result !== 'ok' && result !== 'waiting' && !this.refusedKeys.delete(key)) refused.set(result, [...refused.get(result) ?? [], key]);
    });
    for (const [reason, keys] of refused) this.refuse(reason, keys);
    return results;
  }

  /** Whether this list takes changes from here at all. */
  private get writable(): boolean {
    return this.sight !== null && this.sight.may && (this.sight.stand === 'ready' || this.sight.stand === 'offline');
  }
  /** Whether lines can be changed here now. */
  private get may(): boolean {
    return this.writable && !this.editing;
  }
  /** Whether lines have a menu; a tablet in kiosk mode is for ticking off, adding and clearing. */
  private get arranges(): boolean {
    return this.writable && this.ctx.status().kiosk !== true && this.ctx.widgets?.lists !== undefined;
  }
  private get roomToAdd(): boolean {
    return this.writable && this.view?.full === false;
  }
  /** Whether the field waits behind the plus in the title: a tablet on the wall stays calm. */
  private get tucked(): boolean {
    return !this.whole && this.ctx.status().wall === true;
  }

  private empty(): void {
    this.typed = '';
    this.closeOffers();
  }
  private closeOffers(): void {
    if (this.restTimer !== null) clearTimeout(this.restTimer);
    this.restTimer = null;
    [this.offered, this.active] = [[], -1];
  }

  private type(text: string): void {
    this.typed = text;
    this.active = -1;
    if (this.restTimer !== null) clearTimeout(this.restTimer);
    this.restTimer = null;
    if (this.slow) this.restTimer = setTimeout(() => this.offer(), REST_MS);
    else this.offer();
  }

  /** Offers what fits what is typed, and says how many when that is another number. */
  private offer(): void {
    const { t } = this.ctx;
    const before = this.offered.length;
    const chosen = this.offered[this.active];
    this.offered = this.view ? offeredWords(this.view, this.typed) : [];
    this.active = chosen === undefined ? -1 : this.offered.indexOf(chosen);
    const { length } = this.offered;
    if (length > 0 && length !== before) this.say(length === 1 ? t('list.offeredOne') : t('list.offered', { n: length }));
  }

  private onFieldKey(event: KeyboardEvent): void {
    // the keys of a word that is still being composed are not for the list
    if (event.isComposing) return;
    const { length } = this.shownOffers;
    if (event.key === 'Enter') void this.add(this.shownOffers[this.active] ?? this.typed);
    else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && length > 0) this.active = (this.active + 1 + (event.key === 'ArrowDown' ? 1 : length)) % (length + 1) - 1;
    else if (event.key === 'Escape' && length > 0) this.closeOffers();
    else if (event.key === 'Escape' && this.tucked) this.closeField();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  /** Adds a line on top; the field is empty and keeps the focus, for the next one. */
  private async add(text: string): Promise<void> {
    const { store, view } = this;
    this.input?.focus({ preventScroll: true });
    if (!this.may || !store || !view) return;
    const made = addRow(view, text);
    if (!made) return;
    this.empty();
    this.say(this.ctx.t('list.said.added', { name: text.trim() }));
    const results = await this.send(store, made.ops);
    const result = results[made.ops.findIndex((op) => keyOf(op) === rowKey(made.id))];
    if (result !== 'ok' && result !== 'waiting' && this.typed === '') this.typed = text;
  }

  private get input(): HTMLInputElement | null {
    return this.renderRoot.querySelector('input');
  }
  /** The field a line has become. */
  private get editor(): MhTextField | null {
    return this.renderRoot.querySelector('mh-text-field');
  }

  private openField(): void {
    if (this.editing) return;
    this.adding = true;
    // within the tap itself: a touch screen shows its keyboard for nothing else
    this.performUpdate();
    this.input?.focus();
  }
  /** Closes it, with the focus back on the plus, unless something else has that by now. */
  private closeField(): void {
    const { activeElement } = document;
    this.toPlus = activeElement === null || activeElement === document.body || this.shadowRoot!.activeElement === this.input;
    this.empty();
    this.adding = false;
  }
  private toPlus = false;

  /** Keeps the field above the keyboard of a touch screen, as long as it has the focus. */
  private keepAbove(keep: boolean): void {
    if (keep) this.stopKeeping ??= aboveKeyboard({ field: () => this.editor ?? this.input, sheet: sheetAround(this)?.panel ?? undefined });
    else {
      this.stopKeeping?.();
      this.stopKeeping = null;
    }
  }
  /** The focus left a field: what that moves waits for the finger, or a tap would land on what came in its place. */
  private async leave(): Promise<void> {
    await this.lifted;
    await new Promise<void>((done) => { setTimeout(done); });
    const now = this.shadowRoot!.activeElement;
    if (now === null || now !== this.editor) this.keepText();
    if (now !== null && now === this.input) return;
    if (now === null || now !== this.editor) this.keepAbove(false);
    if (this.isConnected && this.tucked && this.adding && this.typed.trim() === '' && !now?.closest('.add')) this.closeField();
  }
  private press(): void {
    this.pointed = true;
    const up = new AbortController();
    this.lifted = new Promise((done) => {
      for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { up.abort(); done(); }, { signal: up.signal });
    });
  }

  /** A line as it is now: it can have changed since it was drawn, or since its menu was opened. */
  private rowNow(id: string): ListRow | undefined {
    return [...this.view?.open ?? [], ...this.view?.done ?? []].find((one) => one.id === id);
  }

  private tick(id: string, pointed: boolean): void {
    const { store, view } = this;
    const row = this.rowNow(id);
    if (!this.may || !store || !view || !row) return;
    const group = (row.done ? view.done : view.open).map((one) => one.id);
    const at = group.indexOf(id);
    // on to the next one, or else back
    this.goal = { ids: [...group.slice(at + 1), ...group.slice(0, at).reverse(), ...(row.done ? [id] : [])], pointed };
    this.say(this.ctx.t(row.done ? 'list.said.undone' : 'list.said.done', { name: row.text }));
    void this.send(store, tickRow(row, !row.done));
  }

  private async clear(): Promise<void> {
    const { store, view } = this;
    if (!this.may || !store || !view) return;
    const { t } = this.ctx;
    const { ops, rows } = clearDone(view);
    const results = await this.send(store, ops);
    const went = rows.filter((_, index) => results[index] === 'ok' || results[index] === 'waiting');
    if (went.length === 0) return;
    this.tellGone(store, went, went.length === 1 ? t('list.clearedOne') : t('list.cleared', { n: went.length }));
  }

  /** Says that lines went, with a way to put them back. */
  private tellGone(store: WidgetStore, went: readonly ListRow[], text: string): void {
    const { t } = this.ctx;
    this.say(text);
    this.ctx.widgets?.lists?.tell({
      text, icon: 'delete',
      action: { label: t('edit.undo'), run: () => {
        this.say(t('list.said.back'));
        void this.send(store, putBack(listView(store.get()), went));
      } },
    });
  }

  private async takeAway(id: string): Promise<void> {
    const { store } = this;
    const row = this.rowNow(id);
    if (!this.may || !store || !row) return;
    const [result] = await this.send(store, removeRow(row));
    if (result === 'ok' || result === 'waiting') this.tellGone(store, [row], this.ctx.t('list.said.removed', { name: row.text }));
  }

  private move(id: string, to: 'up' | 'down'): void {
    const { store, view } = this;
    const row = this.rowNow(id);
    const moved = this.may && view ? moveRow(view, id, to) : null;
    if (!store || !row || !moved) return;
    this.say(this.ctx.t('list.said.moved', { name: row.text, n: moved.place }));
    void this.send(store, moved.ops);
  }

  /** Makes a field of a line. */
  private async rename(id: string): Promise<void> {
    this.keepText();
    const { view } = this;
    const row = this.rowNow(id);
    if (!this.may || !view || !row) return;
    this.renaming = { id, typed: null, done: row.done, at: (row.done ? view.done : view.open).indexOf(row) };
    // still within the tap that chose it: a touch screen shows its keyboard for nothing else
    await this.updateComplete;
    await this.editor?.updateComplete;
    this.editor?.focus();
  }

  /** A line is a line again, with what was typed; as it is now, so what became of it elsewhere meanwhile stays: its text as well, when nobody typed another one. */
  private keepText(): void {
    const { renaming, store, view } = this;
    this.renaming = null;
    const row = renaming ? this.rowNow(renaming.id) : undefined;
    if (!renaming?.typed || !row || !store || !view || !this.writable) return;
    const { text, from } = renaming.typed;
    const ops = renameRow(view, { ...row, text: from }, text).length > 0 ? renameRow(view, row, text) : [];
    if (ops.length === 0) return;
    this.say(this.ctx.t('list.said.renamed', { name: text.trim() }));
    void this.send(store, ops);
  }

  private onEditorKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    this.renaming = null;
  }

  // menus

  /** Asks the app for a menu at an element, once for each: a phone can tell of a long press twice. */
  private async choose(of: string, anchor: HTMLElement | null | undefined, label: string, groups: MenuGroup[]): Promise<string | null> {
    if (this.editing || !anchor || this.menuOf === of) return null;
    this.menuOf = of;
    try {
      if (this.stopKeeping) {
        // the keyboard goes first: what that moves has to stand still before the menu gets its place
        anchor.focus({ preventScroll: true });
        await this.leave();
        await this.updateComplete;
      }
      return anchor.isConnected ? await this.ctx.widgets?.lists?.menu(anchor, label, groups) ?? null : null;
    } finally {
      if (this.menuOf === of) this.menuOf = null;
    }
  }

  private async openRowMenu(id: string): Promise<void> {
    const { view } = this;
    const row = this.rowNow(id);
    if (!this.arranges || !view || !row) return;
    const { t } = this.ctx;
    const group = row.done ? view.done : view.open;
    const at = group.indexOf(row);
    const dots = this.rows().find((item) => item.dataset['id'] === id)?.querySelector<HTMLElement>('.dots');
    const beside = this.besideLine(id);
    const chosen = await this.choose(id, dots, t('list.menu', { name: row.text }), [
      { kind: 'items', id: 'line', title: short(row.text), items: [
        { id: 'edit', label: t('list.edit'), checked: null, icon: 'edit' },
        { id: 'up', label: t('list.up'), checked: null, icon: 'arrow_upward', disabled: at === 0 },
        { id: 'down', label: t('list.down'), checked: null, icon: 'arrow_downward', disabled: at === group.length - 1 },
      ] },
      { kind: 'items', id: 'remove', title: '', items: [{ id: 'remove', label: t('list.remove'), checked: null, icon: 'delete' }] },
    ]);
    if (!dots?.isConnected && (document.activeElement === null || document.activeElement === document.body)) {
      // the line went while its menu was open, and the focus with it
      this.goal = { ids: beside, pointed: this.pointed };
      this.requestUpdate();
    }
    if (chosen === 'edit') await this.rename(id);
    else if (chosen === 'up' || chosen === 'down') this.move(id, chosen);
    else if (chosen === 'remove') await this.takeAway(id);
  }

  /** What the menu of the list itself offers here; none is no menu. */
  private listItems(): MenuItem[] {
    const { t } = this.ctx;
    if (!this.arranges || this.whole) return [];
    return [
      { id: 'open', label: t('list.openAll'), checked: null, icon: 'checklist' },
      ...(this.ctx.widgets?.lists?.settings ? [{ id: 'settings', label: t('list.settings'), checked: null, icon: 'tune' } as const] : []),
    ];
  }

  private async openListMenu(name: string): Promise<void> {
    const chosen = await this.choose('', this.renderRoot.querySelector<HTMLElement>('.head .dots'), this.ctx.t('list.menu', { name }), [{ kind: 'items', id: 'list', title: name, items: this.listItems() }]);
    if (chosen === 'open') this.openAll();
    else if (chosen === 'settings') this.ctx.widgets?.lists?.settings?.(this.spec);
  }

  /** Alt and an arrow move the line that has the focus. */
  private onListKey(event: KeyboardEvent): void {
    // a touch screen has keys as well while something is typed
    if (!(event.target as Element).matches('input, mh-text-field')) this.pointed = false;
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || !this.arranges) return;
    const id = (event.target as Element).closest('.row, .dots')?.closest<HTMLElement>('.item')?.dataset['id'];
    if (id === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    this.move(id, event.key === 'ArrowUp' ? 'up' : 'down');
  }

  /** Holding a line opens its menu, as a right click does. */
  private watchHolds(): void {
    const rows = new Set(this.renderRoot.querySelectorAll<HTMLElement>('.row'));
    for (const [row, stop] of this.held) {
      if (rows.has(row)) continue;
      stop();
      this.held.delete(row);
    }
    for (const row of rows) {
      if (this.held.has(row)) continue;
      this.held.set(row, observeLongPress(row, () => { void this.openRowMenu(row.closest<HTMLElement>('.item')!.dataset['id']!); }, () => this.arranges && !this.editing));
    }
  }

  private async revive(): Promise<void> {
    const { store } = this;
    if (this.editing || !store) return;
    const result = await store.revive();
    if (result === 'ok' || result === 'waiting') return;
    if (result !== 'not-allowed') this.refuse(result, [LINE]);
    // only now it shows that this may not be done here: the button goes, and nothing here changed
    else if (store.get().where === 'away') this.ctx.widgets?.lists?.tell({ text: this.ctx.t('list.awayRead'), icon: 'visibility', tone: 'info' });
  }

  private openAll(how?: { done: true }): void {
    if (this.editing) return;
    const lists = this.ctx.widgets?.lists;
    if (how) lists?.open(this.spec, how);
    else lists?.open(this.spec);
  }

  private fold(): void {
    if (this.editing) return;
    if (this.plan.unfolds) this.unfolded = !this.unfolded;
    else this.openAll({ done: true });
  }

  // how much of it

  /** As many suggestions as there is room for: a height that is given holds no more than it did. */
  private get shownOffers(): string[] {
    const { offered, plan, room, drawnView: view } = this;
    if (!this.fill || this.whole || room === null || this.rowHigh <= 0) return offered;
    const beneath = (plan.checked ? this.checkedHigh : 0) + (view && view.open.length > plan.lines ? this.rowHigh : 0) + (view ? Math.ceil(this.shownDone(view).length / (this.two ? 2 : 1)) * this.rowHigh : 0);
    return offered.slice(0, Math.max(1, Math.floor((room - beneath) / this.rowHigh)));
  }

  private get two(): boolean {
    return !this.whole && this.cols >= TWO_COLUMNS && this.ctx.status().wall === true;
  }

  private planOf({ open, done }: ListView): Plan {
    const checked = done.length > 0;
    if (this.whole) {
      const all = open.length <= this.drawTo;
      return { lines: all ? open.length : this.drawTo, checked: checked && all, unfolds: true, done: all ? this.drawTo - open.length : 0 };
    }
    const beside = this.two ? 2 : 1;
    const rows = (count: number): number => Math.ceil(count / beside);
    const [need, more] = [rows(open.length), rows(done.length)];
    const given = this.fill && this.room !== null && this.rowHigh > 0;
    const fit = (px: number): number => Math.max(0, Math.floor(px / this.rowHigh));
    const [all, beneath] = given ? [fit(this.room!), fit(this.room! - (checked ? this.checkedHigh : 0))] : [MOST_ROWS, MOST_ROWS];
    const changing = (group: readonly ListRow[]): boolean => group.some(({ id }) => id === this.renaming?.id);
    if (changing(done)) {
      // what was ticked off stays unfolded, or what is typed there would be cut short: the open lines get what is left
      const left = Math.min(need, Math.max(1, beneath - more));
      return { lines: need <= left ? open.length : (left - 1) * beside, checked, unfolds: true, done: Math.max(1, beneath - left) * beside };
    }
    if (!given) {
      const lines = need <= MOST_ROWS ? open.length : MOST_ROWS * beside;
      // the way to one line more takes the place of that line
      return { lines: open.length - lines === 1 ? lines - 1 : lines, checked, unfolds: need + more <= MOST_ROWS, done: done.length };
    }
    if (need <= beneath) return { lines: open.length, checked, unfolds: need + more <= beneath, done: done.length };
    // the lines go before what was ticked off
    const room = beneath >= 2 ? beneath : all;
    return { lines: need <= room ? open.length : Math.max(changing(open) ? 1 : 0, room - 1) * beside, checked: checked && beneath >= 2, unfolds: false, done: 0 };
  }

  /** What there is to see of the list now: its lines, or why there are none. */
  private message(): { text: string; rows?: 'none' | 'empty' } | null {
    const { sight, view } = this;
    const { t } = this.ctx;
    if (typeof this.spec.settings['store'] !== 'string' || !STORE_ID.test(this.spec.settings['store'])) return { text: t('list.choose') };
    if (!sight || !view) return null;
    switch (sight.stand) {
      case 'none': return { text: t('list.choose') };
      case 'gone': return { text: t('list.gone') };
      case 'unreadable': return { text: t('list.unreadable') };
      case 'update': return { text: t('widget.updateApp') };
      default: return null;
    }
  }

  private emptyText(): string {
    const { t } = this.ctx;
    const { stand, readAt, may } = this.sight!;
    if (stand === 'offline' && readAt === null) return t('chip.offline');
    if (!may) return t('list.emptyRead');
    return t(this.tucked && !this.adding ? 'list.emptyWall' : 'list.empty');
  }

  /** The line at the bottom, only where something is not as usual. */
  private foot(): { icon: IconName; texts: string[] } | null {
    const { t } = this.ctx;
    const { where, stand, waiting, disk, readAt, may, entries } = this.sight!;
    let lines = waiting;
    // what waits besides the lines says nothing to anybody
    for (const [key, entry] of entries) if (entry.waiting && !isLine(key)) lines -= 1;
    if (lines > 0) {
      const text = disk ? (lines === 1 ? t('list.diskOne') : t('list.disk', { n: lines })) : lines === 1 ? t('list.waitingOne') : t('list.waiting', { n: lines });
      return { icon: 'schedule', texts: [text] };
    }
    if (where === 'here') return { icon: 'info', texts: [t(this.whole ? 'list.hereLong' : 'list.here'), ...(forgetsSoon() ? [t('list.week')] : [])] };
    if (where === 'demo') return { icon: 'info', texts: [t('list.demo')] };
    // never read here: what is in the place of the lines says why, and whether it may be changed nobody knows yet
    if (readAt === null && this.view!.open.length + this.view!.done.length === 0) return null;
    if (where === 'away' && !may) return { icon: 'visibility', texts: [t('list.awayRead')] };
    if (where === 'away' && readAt !== null) {
      return { icon: 'cloud', texts: [t('list.away', { time: new Intl.DateTimeFormat(t.locale, { hour: '2-digit', minute: '2-digit' }).format(readAt) })] };
    }
    return stand === 'offline' ? { icon: 'cloud_off', texts: [t('chip.offline')] } : null;
  }

  // drawing

  protected override willUpdate(): void {
    if (!this.ctx || !this.spec) return;
    if (this.isConnected) this.follow();
    this.toggleAttribute('wall', this.ctx.status().wall === true);
    this.lay();
    // a line that is no field any more, because it went or nothing can be changed now, keeps what was typed
    if (this.renaming && (this.editing || !this.arranges || !this.draws(this.renaming.id))) {
      this.keepText();
      this.lay();
    }
    if (this.editing || (this.sight !== null && this.sight.stand !== 'reading' && !this.roomToAdd)) this.adding = false;
    this.focused = this.focusNow();
    this.wasAt.clear();
    const drawn = this.drawnView ? JSON.stringify([this.shownLines(this.drawnView), this.shownDone(this.drawnView)].map((rows) => rows.map(({ id }) => id))) : '';
    if (drawn !== this.drawn && !this.grew && this.hasUpdated && !media('(prefers-reduced-motion: reduce)')) {
      for (const row of this.rows()) this.wasAt.set(row.dataset['id']!, { x: row.offsetLeft, y: row.offsetTop });
    }
    [this.drawn, this.grew] = [drawn, false];
  }

  /** What there is to draw, and how much of it. */
  private lay(): void {
    this.drawnView = this.view && this.inPlace(this.view);
    this.plan = this.drawnView ? this.planOf(this.drawnView) : { lines: 0, checked: false, unfolds: false, done: 0 };
  }

  /** A line that is being changed stays where it stood, also when it was ticked off or opened again elsewhere meanwhile. */
  private inPlace(view: ListView): ListView {
    const { renaming } = this;
    if (!renaming) return view;
    const [now, then] = renaming.done ? ['open', 'done'] as const : ['done', 'open'] as const;
    const row = view[now].find(({ id }) => id === renaming.id);
    if (!row) return view;
    const rows = [...view[then]];
    rows.splice(renaming.at, 0, row);
    return { ...view, [now]: view[now].filter((one) => one !== row), [then]: rows };
  }

  private draws(id: string): boolean {
    const { drawnView: view } = this;
    return view !== null && [...this.shownLines(view), ...this.shownDone(view)].some((row) => row.id === id);
  }

  /** The open lines that are shown now: suggestions stand in the place of the first ones. */
  private shownLines({ open }: ListView): ListRow[] {
    return this.withChanged(open, open.slice(this.shownOffers.length * (this.two ? 2 : 1), this.plan.lines));
  }
  /** The lines that were ticked off, as far as they are shown now. */
  private shownDone({ done }: ListView): ListRow[] {
    return this.showsDone ? this.withChanged(done, done.slice(0, this.plan.done)) : [];
  }
  /** What is shown of a group; a line that is being changed is always there. */
  private withChanged(group: readonly ListRow[], shown: ListRow[]): ListRow[] {
    const row = shown.some(({ id }) => id === this.renaming?.id) ? undefined : group.find(({ id }) => id === this.renaming?.id);
    return row ? [...shown.slice(0, -1), row] : shown;
  }

  /** Whether what was ticked off is shown now. */
  private get showsDone(): boolean {
    return this.unfolded && this.plan.checked && this.plan.unfolds;
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (this.sight && this.view) tellFault(this, this.view.full || ['gone', 'unreadable', 'update', 'missing', 'offline'].includes(this.sight.stand));
    if (!this.ctx || !this.spec || !this.isConnected) return;
    this.watch();
    this.watchHolds();
    this.slide();
    this.refocus();
    this.waitForFresh();
    this.measure();
    this.drawMore();
  }

  /** Draws the next part of a long list once what there is now is on the screen, so that opening it never waits for lines out of sight. */
  private drawMore(): void {
    const count = this.view ? this.view.open.length + this.view.done.length : 0;
    if (!this.whole || this.drawsMore || this.drawTo >= count) return;
    this.drawsMore = true;
    requestAnimationFrame(() => setTimeout(() => {
      this.drawsMore = false;
      this.drawTo += this.drawTo + PART >= count ? Infinity : PART;
      this.grew = true;
      this.requestUpdate();
    }));
  }

  private rows(): HTMLElement[] {
    return [...this.renderRoot.querySelectorAll<HTMLElement>('.item')];
  }

  /** From where it was to where it is: first put back where it was, then let go of it in the next frame. */
  private slide(): void {
    const moving: HTMLElement[] = [];
    if (this.wasAt.size > 0) {
      for (const row of this.rows()) {
        const was = this.wasAt.get(row.dataset['id']!);
        const [dx, dy] = was ? [was.x - row.offsetLeft, was.y - row.offsetTop] : [0, 0];
        if (dx === 0 && dy === 0) continue;
        row.style.setProperty('--_dx', pixels(dx));
        row.style.setProperty('--_dy', pixels(dy));
        row.setAttribute('data-moving', '');
        moving.push(row);
      }
      this.wasAt.clear();
    }
    if (moving.length > 0) requestAnimationFrame(() => requestAnimationFrame(() => { for (const row of moving) row.removeAttribute('data-moving'); }));
  }

  private focusNow(): Focused | null {
    const element = this.shadowRoot?.activeElement;
    if (!element) return null;
    const id = element.closest<HTMLElement>('.item')?.dataset['id'] ?? null;
    return { element, id, menu: element.classList.contains('dots'), after: id === null ? [] : this.besideLine(id) };
  }
  /** A line, and where the focus goes when it is gone: the ones after it, and then those before it. */
  private besideLine(id: string): string[] {
    const rows = this.rows().map((row) => row.dataset['id']!);
    const at = rows.indexOf(id);
    return [id, ...rows.slice(at + 1), ...rows.slice(0, Math.max(0, at)).reverse()];
  }

  /** The focus goes where it was sent, or stays on its line; when that is gone, on the one in its place. Nothing scrolls for it. */
  private refocus(): void {
    const { goal, focused, toPlus } = this;
    [this.goal, this.focused, this.toPlus] = [null, null, false];
    const now = this.shadowRoot!.activeElement;
    if (toPlus) {
      this.renderRoot.querySelector<HTMLElement>('.plus')?.focus({ preventScroll: true });
      return;
    }
    if (this.editing || (!goal && (!focused || (now === focused.element && now.isConnected)))) return;
    const rows = new Map(this.rows().map((row) => [row.dataset['id'], row.querySelector<HTMLElement>('.row, mh-text-field')]));
    const own = !goal && focused?.menu ? rows.get(focused.id ?? undefined)?.parentElement?.querySelector<HTMLElement>('.dots') : null;
    const next = own ?? [...goal?.ids ?? focused!.after].map((id) => rows.get(id)).find((row) => row) ?? this.elsewhere(goal ? goal.pointed : this.pointed);
    next?.focus({ preventScroll: true });
  }
  /** Where the focus goes when there is no line for it; only a key asks for the field, as that brings the keyboard of a touch screen. */
  private elsewhere(pointed: boolean): HTMLElement | null {
    for (const name of [pointed ? '.put' : 'input', '.plus', '.clear', '.fold', '.more']) {
      const found = this.renderRoot.querySelector<HTMLElement>(name);
      if (found) return found;
    }
    return null;
  }

  /** The mark of what is new goes by itself. */
  private waitForFresh(): void {
    if (this.freshTimer !== null) clearTimeout(this.freshTimer);
    this.freshTimer = null;
    if (!this.view || !this.sight) return;
    const now = Date.now() + this.sight.ahead;
    const until = this.view.open.filter((row) => isFresh(row, now)).map(({ made }) => made + FRESH_MS - now);
    if (until.length > 0) this.freshTimer = setTimeout(() => this.requestUpdate(), Math.min(...until) + 1);
  }

  /** How many lines are open, for the head of the window it is in; null when there is nothing to count. */
  private tellCount(): void {
    const n = this.view && this.message() === null && this.view.open.length + this.view.done.length > 0 ? this.view.open.length : null;
    if (n === this.counted) return;
    this.counted = n;
    this.dispatchEvent(new CustomEvent('list-count', { detail: { n } }));
  }

  /**
   * How high everything around the lines is, for how many of them fit; and what the tile is asked for: all that is shown, or
   * with a height of its own only the least that is of use. Space and a border that own CSS gives the list count as well.
   */
  private measure(): void {
    if (this.whole) {
      this.tellCount();
      return;
    }
    if (!this.resize && typeof ResizeObserver === 'function') {
      this.resize = new ResizeObserver(() => this.measure());
      this.resize.observe(this);
    }
    const list = this.renderRoot.querySelector<HTMLElement>('.list');
    if (!list) return;
    const parts = [...list.children] as HTMLElement[];
    for (const part of parts) this.resize?.observe(part);
    const style = getComputedStyle(list);
    const around = [style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth].reduce((sum, value) => sum + (parseFloat(value) || 0), 0);
    const high = (of: readonly HTMLElement[]): number => of.reduce((sum, part) => sum + part.offsetHeight, 0);
    const [lines, fixed] = [parts.filter((part) => part.matches(LINES)), parts.filter((part) => !part.matches(LINES))];
    const before = [this.room, this.rowHigh, this.checkedHigh].join();
    // while no line is shown the one of before counts, or the two would go on changing each other
    this.rowHigh = this.rows()[0]?.offsetHeight || this.rowHigh || parseFloat(getComputedStyle(this).getPropertyValue('--_row')) || 0;
    this.checkedHigh = list.querySelector<HTMLElement>(':scope > .checked')?.offsetHeight || this.checkedHigh || this.rowHigh;
    this.room = this.fill ? this.clientHeight - around - high(fixed) : null;
    if ([this.room, this.rowHigh, this.checkedHigh].join() !== before) this.requestUpdate();

    const open = Math.ceil((this.drawnView?.open.length ?? 0) / (this.two ? 2 : 1));
    const least = open > 0 ? Math.min(open, 2) * this.rowHigh : this.drawnView?.done.length ? this.checkedHigh : 0;
    const px = Math.ceil(around + high(fixed) + (this.fill ? least : high(lines)));
    if (px === this.told) return;
    this.told = px;
    this.dispatchEvent(new CustomEvent('widget-height', { detail: { px, inside: true }, bubbles: true, composed: true }));
  }

  /** The button that opens a menu: of the list, or of one line. */
  private renderDots(of: string, name: string, open: () => Promise<void>): TemplateResult {
    return html`<button type="button" class="dots" aria-label=${this.ctx.t('list.menu', { name })} aria-haspopup="menu" aria-expanded=${this.menuOf === of ? 'true' : 'false'}
      @click=${() => { void open(); }}><mh-icon name="more_vert"></mh-icon></button>`;
  }

  private renderEditor(row: ListRow, { typed }: Renaming): TemplateResult {
    return html`<mh-icon class="box" name=${row.done ? 'check_box' : 'check_box_outline_blank'}></mh-icon>
      <mh-text-field quiet words label=${this.ctx.t('list.editLabel', { name: row.text })} maxlength=${LIST_LIMITS.text} .value=${typed?.text ?? row.text}
        @input=${(event: CustomEvent<{ value: string }>) => { if (this.renaming) this.renaming = { ...this.renaming, typed: { text: event.detail.value, from: typed?.from ?? row.text } }; }}
        @submit=${() => this.keepText()} @keydown=${(event: KeyboardEvent) => this.onEditorKey(event)}
        @focusin=${() => this.keepAbove(true)} @focusout=${() => { void this.leave(); }}></mh-text-field>`;
  }

  private renderRow(row: ListRow, index: number, now: number, locked: boolean, menus: boolean): TemplateResult {
    const { t } = this.ctx;
    const { renaming } = this;
    const fresh = isFresh(row, now);
    const mark = `fresh-${index}`;
    return html`<li class="item" part="list-item" data-id=${row.id} ?data-fresh=${fresh}>
      ${renaming?.id === row.id ? this.renderEditor(row, renaming) : html`<button type="button" class="row" role="checkbox" aria-checked=${row.done ? 'true' : 'false'} aria-disabled=${locked ? 'true' : nothing}
        aria-label=${row.waiting ? t('list.rowWaiting', { name: row.text }) : row.text} aria-describedby=${fresh ? mark : nothing} @click=${(event: MouseEvent) => this.tick(row.id, event.detail > 0)}>
        <mh-icon class="box" name=${row.done ? 'check_box' : 'check_box_outline_blank'}></mh-icon><span class="words"><span class="text">${row.text}</span>
        ${row.waiting ? html`<mh-icon class="waits" name="schedule"></mh-icon>` : nothing}${fresh ? html`<span class="badge" id=${mark}>${t('list.new')}</span>` : nothing}</span></button>
        ${menus ? this.renderDots(row.id, row.text, () => this.openRowMenu(row.id)) : nothing}`}
    </li>`;
  }

  private renderRows(rows: readonly ListRow[], group: 'open' | 'done', label: string, locked: boolean): TemplateResult {
    const now = Date.now() + this.sight!.ahead;
    const menus = this.arranges;
    return html`<ul class="rows ${group}${this.two ? ' two' : this.cols < 2 ? ' one' : ''}" id=${group} role="list" aria-label=${label}>${repeat(rows, ({ id }) => id, (row, index) => this.renderRow(row, index, now, locked, menus))}</ul>`;
  }

  private renderField(name: string): TemplateResult {
    const { t } = this.ctx;
    const { active, shownOffers: { length } } = this;
    const open = length > 0;
    return html`<div class="add">
      <input type="text" role="combobox" .value=${live(this.typed)} aria-label=${t('list.addTo', { name })} placeholder=${t('list.add')} maxlength=${LIST_LIMITS.text}
        autocomplete="off" spellcheck="true" autocapitalize="sentences" aria-autocomplete="list" aria-expanded=${open ? 'true' : 'false'} aria-controls=${open ? OFFERS : nothing}
        aria-activedescendant=${open && active >= 0 ? offerId(active) : nothing} @input=${(event: Event) => this.type((event.target as HTMLInputElement).value)}
        @keydown=${(event: KeyboardEvent) => this.onFieldKey(event)} @focus=${() => this.keepAbove(true)} @blur=${() => { void this.leave(); }}>
      <button type="button" class="put" aria-label=${t('list.addButton')} @mousedown=${keepFocus} @click=${() => { void this.add(this.typed); }}><mh-icon name="add"></mh-icon></button>
    </div>`;
  }

  private renderOffers(name: string): TemplateResult {
    const { t } = this.ctx;
    const count = this.typed.trim().replace(/\s+/g, ' ').length;
    return html`<ul class="offers" id=${OFFERS} role="listbox" aria-label=${t('list.addTo', { name })}>${this.shownOffers.map((word, index) => html`
      <li class="offer" role="option" id=${offerId(index)} aria-selected=${index === this.active ? 'true' : 'false'} @mousedown=${keepFocus} @click=${() => { void this.add(word); }}>
        <mh-icon name="history"></mh-icon><span class="text"><b>${word.slice(0, count)}</b>${word.slice(count)}</span> <span class="before">${t('list.before')}</span></li>`)}</ul>`;
  }

  private renderChecked(view: ListView, name: string, locked: boolean): TemplateResult {
    const { t } = this.ctx;
    const label = t('list.checked', { n: view.done.length });
    const { showsDone, plan: { unfolds } } = this;
    return html`<div class="checked">
        <button type="button" class="fold" aria-expanded=${unfolds ? (showsDone ? 'true' : 'false') : nothing} aria-controls=${showsDone ? 'done' : nothing} aria-haspopup=${unfolds ? nothing : 'dialog'}
          @click=${() => this.fold()}><mh-icon name=${showsDone ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}></mh-icon><span>${label}</span></button>
        ${locked ? nothing : html`<button type="button" class="clear" aria-label=${t('list.clearLabel', { name })} @click=${() => { void this.clear(); }}>${t('list.clear')}</button>`}
      </div>${showsDone ? this.renderRows(this.shownDone(view), 'done', label, locked) : nothing}`;
  }

  private renderLines(view: ListView, name: string): TemplateResult {
    const { t } = this.ctx;
    const missing = this.sight!.stand === 'missing';
    const locked = !this.writable;
    const left = this.whole ? 0 : view.open.length - this.plan.lines;
    const none = view.open.length + view.done.length === 0;
    const offers = this.shownOffers.length > 0;
    const shown = this.shownLines(view);
    return html`
      ${this.roomToAdd && (!this.tucked || this.adding) ? this.renderField(name) : nothing}
      ${offers ? this.renderOffers(name) : nothing}
      ${missing ? html`<p class="say">${t('list.missing')}</p>` : none && !offers ? html`<p class="say">${this.emptyText()}</p>` : nothing}
      ${!locked && view.full ? html`<p class="full">${t('list.full')}</p>` : nothing}
      ${shown.length > 0 ? this.renderRows(shown, 'open', name, locked) : nothing}
      ${left > 0 ? html`<button type="button" class="more" aria-haspopup="dialog" aria-label=${t('list.moreLabel', { name, n: left })} @click=${() => this.openAll()}>${t('list.more', { n: left })}</button>` : nothing}
      ${this.plan.checked ? this.renderChecked(view, name, locked) : nothing}
      ${missing && this.sight!.may ? html`<button type="button" class="revive" @click=${() => { void this.revive(); }}>${t(none ? 'list.reviveEmpty' : 'list.revive')}</button>` : nothing}`;
  }

  private renderFoot(): TemplateResult | typeof nothing {
    const foot = this.sight!.stand === 'missing' ? null : this.foot();
    return foot ? html`<div class="foot"><mh-icon name=${foot.icon}></mh-icon><div>${foot.texts.map((text) => html`<span>${text}</span>`)}</div></div>` : nothing;
  }

  override render() {
    if (!this.ctx || !this.spec) return nothing;
    const { t } = this.ctx;
    const { sight, view } = this;
    const name = widgetName(this.spec, t);
    const message = this.message();
    const lines = !message && sight && view && sight.stand !== 'reading' ? this.drawnView : null;
    const count = lines && lines.open.length + lines.done.length > 0 ? t('list.open', { n: view!.open.length }) : null;
    const words = (drawn: string) => html`<span class="name" part=${drawnPart('tile-name', drawn)}>${name}</span>${count === null ? nothing : html`<span class="count" part=${drawnPart('tile-state', drawn)}>${count}</span>`}`;
    const plus = lines && this.tucked && !this.adding && this.roomToAdd ? html`<button type="button" class="plus" aria-label=${t('list.addTo', { name })} @click=${() => this.openField()}><mh-icon name="add"></mh-icon></button>` : nothing;
    const menu = this.listItems().length > 0 ? this.renderDots('', name, () => this.openListMenu(name)) : nothing;
    const head = this.whole ? nothing : html`<div class="head${this.cols < 2 ? ' narrow' : ''}"><div class="title">${words('')}${drawnHead(this.ownStates, 'title', words(this.ownStates))}</div>${plus === nothing && menu === nothing ? nothing : html`<div class="does">${plus}${menu}</div>`}</div>`;
    return html`<div class="list" part="list" ?inert=${this.editing} @pointerdown=${() => this.press()} @keydown=${(event: KeyboardEvent) => this.onListKey(event)}>
        ${head}
        ${message ? html`<p class="say">${message.text}</p>` : lines ? html`${this.renderLines(lines, name)}${this.renderFoot()}` : html`<div class="loading"></div>`}
      </div>
      <p class="unseen" role="status">${this.spoken}</p>`;
  }
}

if (!customElements.get('mh-list-face')) customElements.define('mh-list-face', MhListFace);

declare global {
  interface HTMLElementTagNameMap { 'mh-list-face': MhListFace }
}
