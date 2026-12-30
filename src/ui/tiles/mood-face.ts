import { css, html, LitElement, nothing, type PropertyValues, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import { moodGuards } from '../../controls/mood-guards';
import type { ReadState } from '../../widgets/live-reads';
import { MOOD_ALL_ROOMS, chosenRoom, pillsThatFit, shownMoods, type Mood } from '../../widgets/moods';
import { widgetName } from '../../widgets/catalog';
import type { UiContext } from '../app/context';
import { pulseStyles, sharedStyles } from '../parts/shared-styles';
import '../parts/hold-button';
import '../parts/icon';
import { drawnHead, drawnPart } from '../parts/drawn-head';
import { readSay, sameSaid, sayFace, tellFault, wentWrong, type Said } from './read-say';

/** At most one mood per widget in this time: a second tap meanwhile does nothing. */
export const MOOD_EVERY_MS = 2000;
/** How long a mood that was set shows its tick. */
export const MOOD_DONE_MS = 3000;

/** The name of a room for a mood, or null for a mood of no room. */
export function roomName(ctx: UiContext, zone: string | null): string | null {
  if (zone === null) return null;
  return ctx.store.getSnapshot()?.zones[zone]?.name ?? ctx.t('moodWidget.someRoom');
}

/** What a pill of a mood says to a screen reader: its name and room, and for a guarded one how to set it. */
export function pillLabel(ctx: UiContext, mood: Mood, guarded: boolean): string {
  const room = roomName(ctx, mood.zone);
  const label = room === null ? ctx.t('moodWidget.pillAlone', { name: mood.name }) : ctx.t('moodWidget.pill', { name: mood.name, room });
  return guarded ? ctx.t('moodWidget.held', { label }) : label;
}

/** What a moods widget is called, its own name, else its room, else what it is; and its room, if it shows one. */
export function moodTitle(ctx: UiContext, spec: WidgetTileSpec, moods: readonly Mood[]): { name: string; room: string | null } {
  const chosen = chosenRoom(moods, spec.settings);
  const room = chosen === null || chosen === MOOD_ALL_ROOMS ? null : roomName(ctx, chosen);
  return { name: spec.label ?? room ?? widgetName(spec, ctx.t), room };
}

/** Whether the key of this dashboard may read moods but not set them. */
export function mayNotSetMoods(ctx: UiContext): boolean {
  return (ctx.status().missingWidgets ?? []).includes('setMood');
}

/** A mood as a pill to tap, or to hold when it sets something guarded; a spare one is there to be measured only. */
export function moodPill(ctx: UiContext, mood: Mood, { done, spare, copy = false, set }: { done: boolean; spare: boolean; copy?: boolean; set(held: boolean): void }): TemplateResult {
  const guarded = moodGuards(mood, (id) => ctx.store.getDevice(id)).length > 0;
  return html`<mh-hold-button class="pill${spare ? ' spare' : ''}${copy ? ' copy' : ''}" part="mood" fit .text=${mood.name} .label=${pillLabel(ctx, mood, guarded)}
    .icon=${done ? 'check' : guarded ? 'lock' : ''} ?guarded=${guarded} ?main=${done} ?disabled=${mayNotSetMoods(ctx)} aria-hidden=${spare ? 'true' : nothing}
    @go=${() => set(guarded)} @ask=${() => set(false)}></mh-hold-button>`;
}

/**
 * Sets the moods of a tile or of its window: at most one in MOOD_EVERY_MS, so a second tap meanwhile does nothing, and
 * the one that was set shows its tick for a moment and is said to a screen reader.
 */
export class MoodSetting implements ReactiveController {
  /** The mood that was just set, for its tick. */
  done: string | null = null;
  /** What a screen reader was told last. */
  said = '';
  private readonly host: ReactiveControllerHost & { ctx: UiContext };
  private lastAt = -Infinity;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: ReactiveControllerHost & { ctx: UiContext }) {
    this.host = host;
    host.addController(this);
  }

  /** Held, it was asked for on purpose; a tap may still lead to a question. */
  set(mood: Mood, held: boolean): void {
    const now = Date.now();
    if (now - this.lastAt < MOOD_EVERY_MS || mayNotSetMoods(this.host.ctx)) return;
    this.lastAt = now;
    void this.host.ctx.widgets?.setMood?.(mood, { held }).then(async (ok) => {
      if (!ok) return;
      this.done = mood.id;
      // empty first, so the same words are heard again
      this.said = '';
      this.host.requestUpdate();
      await this.host.updateComplete;
      this.said = this.host.ctx.t('moodWidget.done', { name: mood.name });
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = setTimeout(() => { this.done = null; this.timer = null; this.host.requestUpdate(); }, MOOD_DONE_MS);
      this.host.requestUpdate();
    });
  }

  hostDisconnected(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.done = null;
  }
}

export const moodPillStyles = css`
  .pills { display: flex; flex-wrap: wrap; align-content: flex-start; gap: var(--space-8); min-width: 0; position: relative; }
  .pills.stale { opacity: var(--state-disabled-content); }
  .pill { flex: none; max-width: 100%; }
  mh-hold-button.pill {
    --control-bg: var(--widget-mood-pill-bg); color: var(--widget-mood-pill-fg);
    --control-main-bg: var(--widget-mood-done-bg); --control-main-fg: var(--widget-mood-done-fg);
    --_control: initial; --photo-control-fill: initial; --photo-control-edge: transparent;
  }
  :host(:not([compact])) mh-hold-button.pill { --control-height: var(--widget-mood-pill-height); }
  /* what does not fit is there to be measured only: not seen, not reached */
  .pill.spare, .plus.spare { position: absolute; visibility: hidden; pointer-events: none; }
  /* one pill and "+N": that pill is cut short to leave room for "+N" on the same row */
  .pills.squeeze { flex-wrap: nowrap; }
  .pills.squeeze > .pill:first-child { flex: 0 1 auto; min-width: 0; }
  span.pill {
    display: inline-flex; align-items: center; height: var(--control-height); padding: 0 var(--space-12); border-radius: var(--control-radius);
    background: var(--widget-mood-pill-bg); color: var(--widget-mood-pill-fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong);
  }
  :host(:not([compact])) span.pill { height: var(--widget-mood-pill-height); }
  /* without weight: the touch area of \`.hit\` keeps its place on the button */
  :where(.plus) { all: unset; }
  .plus {
    box-sizing: border-box; flex: none; display: inline-flex; align-items: center; justify-content: center;
    min-width: var(--control-height); height: var(--control-height); padding: 0 var(--space-12); border-radius: var(--control-radius);
    box-shadow: inset 0 0 0 var(--widget-mood-plus-border-width) var(--chip-add-border); cursor: pointer;
    font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); font-variant-numeric: tabular-nums;
  }
  :host(:not([compact])) .plus { min-width: var(--widget-mood-pill-height); height: var(--widget-mood-pill-height); }
  .plus:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
`;

/**
 * The moods of a room as pills, each as wide as its name: as many as fit on a row (two with more moods), else the last
 * is "+N" and opens the window with all of them. A mood that sets something guarded is held, or asked about. It reads
 * the moods while it is on the page, and follows the devices, since what is guarded can change.
 */
export class MhMoodFace extends LitElement {
  static override properties = {
    ctx: { attribute: false }, spec: { attribute: false }, ownStates: { attribute: false },
    wide: { type: Boolean, reflect: true }, compact: { type: Boolean, reflect: true }, editing: { type: Boolean, reflect: true },
    read: { state: true }, fit: { state: true },
  };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec;
  declare wide: boolean;
  declare compact: boolean;
  /** With which states own CSS draws its head, after the name of each part; empty when it does not. */
  declare ownStates: string;
  declare editing: boolean;
  declare read: ReadState<Mood[]> | null;
  /** How many pills fit; null while not measured. */
  declare fit: number | null;

  private stops: (() => void)[] = [];
  private readonly setting = new MoodSetting(this);
  private resize: ResizeObserver | null = null;

  static override styles = [sharedStyles, pulseStyles, moodPillStyles, css`
    :host { display: flex; flex-direction: column; gap: var(--space-8); flex: 1; min-width: 0; height: 100%; }
    .head { display: flex; align-items: center; gap: var(--space-8); min-width: 0; --icon-size: var(--icon-m); }
    .head mh-icon { flex: none; }
    /* one line that wraps, of which only the first is seen: without room for both, what it is goes, not its name */
    .titles {
      flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--space-8); overflow: hidden;
      height: calc(var(--type-label-l-size) * var(--type-label-l-line)); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line);
    }
    .titles .name { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: var(--weight-strong); }
    .titles .kind { margin-left: auto; white-space: nowrap; color: var(--tile-state-fg); font-size: var(--type-label-m-size); }
    .say { margin: 0; color: var(--tile-state-fg); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .note { margin: 0; color: var(--tile-state-fg); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); }
    .loading { height: var(--widget-mood-pill-height); border-radius: var(--control-radius); background: var(--chart-area); animation: pulse var(--motion-pulse) var(--easing-pulse) infinite; }
    :host([compact]) .loading { height: var(--control-height); }
    .pills { flex: 1; }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = undefined as unknown as WidgetTileSpec;
    this.wide = false;
    this.compact = false;
    this.ownStates = '';
    this.editing = false;
    this.read = null;
    this.fit = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
    if (typeof ResizeObserver !== 'undefined') this.resize ??= new ResizeObserver(() => this.measure());
    // what is watched is only known once it is drawn
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.stops) stop();
    this.stops = [];
    this.resize?.disconnect();
    this.resize = null;
  }

  private listen(): void {
    if (!this.ctx || this.stops.length > 0) return;
    const source = this.ctx.widgets?.moods;
    const redraw = () => this.requestUpdate();
    this.stops = [this.ctx.store.subscribeStructure(redraw), ...(source ? [source.listen((state) => { this.read = state; })] : [])];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('ctx') && this.isConnected) this.listen();
  }

  protected override updated(): void {
    // a read that has not come yet says neither
    if (this.read && (this.read.value !== null || this.read.error !== null)) tellFault(this, wentWrong(this.read));
    // the room, and every pill: one grows with its tick, and shrinks again
    const box = this.renderRoot.querySelector<HTMLElement>('.pills');
    if (this.resize) {
      this.resize.disconnect();
      if (box) for (const element of [box, ...box.querySelectorAll<HTMLElement>('.pill, .plus')]) this.resize.observe(element);
    }
    this.measure();
  }

  /** How many pills fit the rows there are; measured from the pills as drawn, those that do not fit as well. */
  private measure(): void {
    const box = this.renderRoot.querySelector<HTMLElement>('.pills');
    if (!box) return;
    const widths = [...box.querySelectorAll<HTMLElement>('.pill:not(.copy)')].map((pill) => pill.offsetWidth);
    // cut short, the first is measured by its copy, once that is drawn
    const copy = box.querySelector<HTMLElement>('.pill.copy')?.offsetWidth ?? 0;
    if (copy > 0 && widths.length > 0) widths[0] = copy;
    const plus = box.querySelector<HTMLElement>('.plus')?.offsetWidth ?? 0;
    const gap = parseFloat(getComputedStyle(box).columnGap) || 0;
    const rows = this.wide && !this.compact && this.spec?.settings['more'] === true ? 2 : 1;
    const fit = pillsThatFit(widths, box.offsetWidth, gap, rows, plus);
    if (fit !== this.fit) this.fit = fit;
  }

  private moods(): Mood[] {
    return this.read?.value ? shownMoods(this.read.value, this.spec.settings) : [];
  }

  /** What the widget says instead of pills, or null when it shows pills (or reads). */
  private message(shown: readonly Mood[]): Said | null {
    const { t } = this.ctx;
    const read = this.read;
    if (!read || (read.at === null && read.error === null)) return null;
    if (read.value === null) return readSay(read.error, 'moodWidget', t, this.ctx.status().served ?? false) ?? sameSaid(t('chip.offline'));
    if (read.value.length === 0) return sameSaid(t('moodWidget.none'));
    return shown.length === 0 ? sameSaid(t('moodWidget.noneHere')) : null;
  }

  /** A copy is spare, there to measure how wide that pill would be when it is cut short. */
  private pill(mood: Mood, spare: boolean, copy = false): TemplateResult {
    if (this.editing) return html`<span class="pill${spare ? ' spare' : ''}${copy ? ' copy' : ''}" aria-hidden=${spare ? 'true' : nothing}>${mood.name}</span>`;
    return moodPill(this.ctx, mood, { done: this.setting.done === mood.id, spare, copy, set: (held) => this.setting.set(mood, held) });
  }

  override render() {
    if (!this.ctx || !this.spec) return nothing;
    const { t } = this.ctx;
    const shown = this.moods();
    const { name, room: roomText } = moodTitle(this.ctx, this.spec, this.read?.value ?? []);
    const words = (drawn: string) => html`<mh-icon part=${drawnPart('tile-icon', drawn)} name="palette"></mh-icon><span class="titles"><span class="name" part=${drawnPart('tile-name', drawn)}>${name}</span>${name === t('widget.mood') ? nothing
      : html`<span class="kind" part=${drawnPart('tile-state', drawn)}>${t('widget.mood')}</span>`}</span>`;
    const head = this.compact ? nothing : html`<div class="head">${words('')}${drawnHead(this.ownStates, 'head', words(this.ownStates))}</div>`;
    const message = this.message(shown);
    const status = html`<span class="unseen" role="status">${this.setting.said}</span>`;
    if (message !== null) return html`${head}${sayFace(message)}${status}`;
    if (shown.length === 0) return html`${head}<div class="loading"></div>${status}`;
    const fit = Math.min(this.fit ?? shown.length, shown.length);
    const more = shown.length - fit;
    const all = roomText === null ? t('moodWidget.all', { n: shown.length }) : t('moodWidget.allOf', { n: shown.length, room: roomText });
    const plus = html`<button type="button" class="plus hit${more > 0 && !this.editing ? '' : ' spare'}" aria-label=${all} aria-hidden=${more > 0 && !this.editing ? nothing : 'true'}
      @click=${(event: Event) => { event.stopPropagation(); this.ctx.widgets?.openMoods?.(this.spec); }}>+${Math.max(1, more)}</button>`;
    const note = mayNotSetMoods(this.ctx) && !this.editing ? html`<p class="note">${t('moodWidget.noSetRight')}</p>` : nothing;
    const squeeze = fit === 1 && more > 0;
    // the copy stays while there is more than one: one made anew has no width yet, and would be measured as none
    const copy = shown.length > 1 ? this.pill(shown[0]!, true, true) : nothing;
    return html`${head}<div class="pills${squeeze ? ' squeeze' : ''}${this.read?.error ? ' stale' : ''}">${shown.map((mood, i) => this.pill(mood, i >= fit))}${plus}${copy}</div>${note}${status}`;
  }
}

if (!customElements.get('mh-mood-face')) customElements.define('mh-mood-face', MhMoodFace);

declare global {
  interface HTMLElementTagNameMap { 'mh-mood-face': MhMoodFace }
}
