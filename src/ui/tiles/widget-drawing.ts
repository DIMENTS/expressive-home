import { css, html, nothing, type LitElement, type TemplateResult } from 'lit';
import { mayBeFree, realStateOf } from '../../controls/real-state';
import { faceOf } from '../../widgets/tile-face';
import { tileNews, type TileNews } from '../../widgets/tile-news';
import type { WidgetFile } from '../../widgets/widget-file';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { signSet } from '../icons/sign-set';
import { placesIn } from '../parts/inside-measure';
import { pixels } from '../pixels';
import type { TileWidgetReady } from './tile-widget';
import type { BarFacts, DrawnFacts } from './widget-drawn';
import './tile-widget';
import '../parts/icon';

/** How large the tile is, and what of that the dashboard needs for itself. */
interface Place { width: number; height: number; taken: TileNews['taken'] }

/** What the dashboard has on a tile that a widget draws, over that: what can be set, the button in its corner, and the bar with what it says itself. */
const TAKEN = '.held > .over, .more, .layer > .foot';

/**
 * The frame lies under all of its tile. It stays where it is while the dashboard draws the tile itself, out of sight: moved, or
 * taken away for a moment, it would begin anew. What is touched over it has a ground of its own, for anything can be under it.
 */
export const widgetDrawnStyles = css`
  .widget-face { position: absolute; inset: 0; z-index: var(--layer-box-inside); overflow: clip; border-radius: inherit; pointer-events: none; }
  .widget-face.away { opacity: 0; }
  /* cut off to its corners, whatever own CSS says: the bar in it has no others */
  .tile.free.by-widget { min-height: max(var(--tile-height), var(--_was, 0px)); overflow: clip !important; contain: paint; }
  .tile.flow.free.by-widget { min-height: max(var(--flow-height) + var(--box-bar-room), var(--_was, 0px)); }
  .widget-face > mh-tile-widget { width: 100%; height: 100%; }
  /* a slider as it is on a tile that is off: that ground is the same on one that is on */
  :host { --_off-fill: var(--slider-fill); --_off-track: var(--slider-track); }
  .by-widget { --_ground: linear-gradient(var(--box-control-bg) 0 0), linear-gradient(var(--c-surface-container-lowest) 0 0); }
  .by-widget > .place > .held > .over {
    --_bg: var(--tile-bg); --_fg: var(--tile-fg); --_state: var(--tile-state-fg); --_control: color-mix(in srgb, var(--_bg) var(--photo-control-ground), transparent);
    --slider-fill: var(--_off-fill); --slider-track: var(--_off-track); color: var(--_fg);
    position: relative;
  }
  /* in one piece: where a ground and a shadow around it meet, a dark drawing shows between them */
  .by-widget > .place > .held > .over::before {
    content: ""; position: absolute; inset: calc(-1 * var(--box-control-spread)); z-index: calc(var(--layer-box-inside) - 1); pointer-events: none;
    background: linear-gradient(var(--box-control-bg) 0 0), linear-gradient(var(--c-surface-container-lowest) 0 0);
    border-radius: calc(var(--box-control-radius) + var(--box-control-spread));
  }
  /*
   * What the dashboard says itself: a bar from edge to edge along the bottom, on a ground that nothing shows through, with a
   * line around it: it can have the colour of the section. So nothing that is drawn over it goes on in it, or beside it. It is as opaque in every theme, and
   * in the colours in which a real state can always be read. What can be set stands in it, over a copy that gives it its height.
   */
  .tile.free.by-widget > .layer { z-index: auto; padding: 0; }
  .by-widget > .layer.warned::before, .by-widget > .layer > .resize { z-index: var(--layer-box-top); }
  .by-widget > .layer > .foot {
    position: absolute; inset: auto 0 0; z-index: var(--layer-box-hit); box-sizing: border-box; display: grid; gap: var(--box-bar-gap);
    padding: var(--tile-pad); padding-top: calc(var(--box-bar-gap) + var(--box-bar-line-width));
    box-shadow: inset 0 0 0 var(--box-bar-line-width) var(--box-bar-line); border-end-start-radius: inherit; border-end-end-radius: inherit;
    background: linear-gradient(var(--box-state-bg) 0 0), linear-gradient(var(--c-surface-container-lowest) 0 0); color: var(--box-state-fg);
  }
  .foot > .line { display: flex; align-items: center; gap: var(--space-8); min-width: 0; --icon-size: var(--icon-m); }
  .foot mh-icon { flex: none; }
  /* its name and its state beside each other, or below each other where there is no room for that; no word is cut off */
  .foot .says { flex: 1; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 var(--space-10); min-width: 0; }
  .foot .says > * { min-width: 0; max-width: 100%; overflow-wrap: anywhere; hyphens: auto; }
  .foot .called { font-weight: var(--weight-strong); }
  .foot :is(.strip, .mark) { display: flex; align-items: center; gap: var(--box-state-gap); --icon-size: var(--box-state-icon); }
  .by-widget .foot .attention { position: static; margin: 0; padding: var(--box-state-pad); border-radius: var(--shape-sm); background: var(--tile-warn-bg); color: var(--tile-warn-fg); }
  .foot > .keep { visibility: hidden; }
  .by-widget > .layer > .foot:not(:has(> .keep)) { padding-bottom: var(--box-bar-gap); }
  .foot > .keep > .controls { margin: 0; }
  /* with buttons in it: they have the edges of the bar, whatever own CSS does to the box */
  .tile.by-widget.barred { padding: var(--tile-pad) !important; border-width: 0 !important; }
  .tile.by-widget.barred:has(> .place) { flex-direction: column !important; align-items: stretch !important; }
  .by-widget.barred > .place { flex: none !important; margin: auto 0 0 !important; }
  .by-widget.barred > .place > .held > .over { --_control: initial; color: var(--box-state-fg); }
  .by-widget.barred > .place > .held > .over::before { content: none; }
  :host([density]) .tile.by-widget.barred > .more { top: var(--space-6); right: var(--space-6); transform: none; }
  /* the room for the drawing over that bar is there from the start: what lies under the tile does not jump when the widget comes */
  :host([bar-room]) .tile.flow.free { min-height: calc(var(--flow-height) + var(--box-bar-room)); border-radius: min(var(--flow-radius), var(--flow-height) / 2); }
  :host([bar-room]:not([density="compact"], [panel])) .tile:has(.controls) {
    min-height: calc(var(--box-bar-room) + 4 * var(--box-bar-gap) + var(--icon-m) + var(--control-height) + var(--box-bar-line-width));
  }
  :host .tile.free.by-widget > :is(.more, .grip) { background: var(--_ground); color: var(--tile-fg); }
  :host .tile.free.by-widget > .grip { border-radius: var(--shape-full); }
  :host .tile.free.by-widget > .more:hover { background: linear-gradient(color-mix(in srgb, currentColor var(--state-pressed), transparent) 0 0), var(--_ground); }
`;

/**
 * The widget that draws a tile: which one that is, whether it does so now, and what it hears. The tile asks before every
 * drawing; whatever is wrong with the widget, or where the dashboard has something to say that nothing may lie over, the
 * answer is that the tile is drawn without it.
 */
export class WidgetDrawing {
  /** The widget that is to draw it, whether or not it does so now. */
  private widget: WidgetFile | null = null;
  private news: TileNews | null = null;
  private from: { ctx: UiContext; tileId: string; of: string } | null = null;
  /** The frame says that what is in it can be seen. */
  private ready = false;
  private now = false;
  private place: Place | null = null;
  /** For which size of the tile it is kept as high as the template before made it. */
  private kept: { size: string; width: number } | null = null;
  private sizes: ResizeObserver | null = null;
  /** What the tile said, and how high it has to be for that, when the bar left the drawing no room. */
  private cramped: { of: string; width: number; height: number } | null = null;
  private says = '';

  constructor(private readonly host: LitElement) {
    const root = host.shadowRoot!;
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, widgetDrawnStyles.styleSheet!];
  }

  /** A widget is to draw the tile: its frame is there. */
  get wants(): boolean {
    return this.widget !== null;
  }

  /** The widget draws the tile now. */
  get draws(): boolean {
    return this.now;
  }

  /** Works out who draws the tile, before it is drawn. */
  prepare(facts: DrawnFacts): void {
    const { ctx: { t }, spec, device, view, cols, rows, wide, hidden } = facts;
    this.widget = this.chosen(facts);
    this.from = { ctx: facts.ctx, tileId: spec.id, of: `${spec.kind} ${'deviceId' in spec ? spec.deviceId : 'flowId' in spec ? spec.flowId : ''}` };
    if (!this.widget) {
      this.ready = false;
      this.news = null;
    } else {
      const news = this.place === null || hidden ? null : tileNews({ spec, device, view, t, size: { cols, rows, width: this.place.width, height: this.place.height, wide }, taken: this.place.taken });
      // the same news is no news
      if (JSON.stringify(news) !== JSON.stringify(this.news)) this.news = news;
    }
    const before = this.now;
    const size = `${cols}x${rows} ${wide} ${facts.panel}`;
    this.says = [size, this.host.getAttribute('density'), view.name, view.stateText, view.limit?.text, view.warn, view.real?.text].join('|');
    const { cramped, place } = this;
    const roomy = cramped === null || cramped.of !== this.says || cramped.width !== place?.width || place.height >= cramped.height;
    this.now = this.ready && this.news !== null && roomy && view.state !== 'danger' && view.state !== 'unavailable';
    const says = spec.kind === 'flow' || view.warn || view.limit !== undefined || view.problem !== undefined || (device !== undefined && realStateOf(spec, device) !== null);
    this.host.toggleAttribute('bar-room', this.widget !== null && !hidden && says);
    this.keepHeight(before, size);
  }

  private chosen({ ctx: { widgets, style }, spec, device, cols, rows, panel }: DrawnFacts): WidgetFile | null {
    const { pool } = widgets ?? {};
    if (!widgets || !pool) return null;
    const answer = faceOf({
      kind: spec.kind, own: spec.template, faces: widgets.faces?.() ?? {}, widgets: widgets.own?.() ?? [], size: { cols, rows }, panel,
      can: mayBeFree(spec, device), safe: widgets.safe?.() === true, contrast: style?.plain === true, held: widgets.facesHeld?.() === true, off: (id) => pool.off(id),
    });
    return answer.by === 'widget' ? answer.widget : null;
  }

  /** A template can make a tile higher than it is without one: what lies under it does not jump when the widget comes. */
  private keepHeight(before: boolean, size: string): void {
    const { host } = this;
    const box = this.now && !before ? host.shadowRoot?.querySelector<HTMLElement>('.tile.templated') : null;
    if (box && box.offsetHeight > 0) {
      host.style.setProperty('--_was', pixels(box.offsetHeight));
      this.kept = { size, width: box.offsetWidth };
    } else if (this.kept && (!this.now || this.kept.size !== size)) this.letHeight();
  }

  private letHeight(): void {
    this.kept = null;
    this.host.style.removeProperty('--_was');
  }

  /** The frame, as the first of all that is in the tile, in every drawing of it. */
  render(): TemplateResult | typeof nothing {
    if (!this.widget || !this.from) return nothing;
    return html`<div class=${this.now ? 'widget-face' : 'widget-face away'} aria-hidden="true"><mh-tile-widget .ctx=${this.from.ctx} .tileId=${this.from.tileId} .of=${this.from.of} .widget=${this.widget} .news=${this.news}
      @tile-widget-ready=${this.told}></mh-tile-widget></div>`;
  }

  /** All of it in words, and of what can be set a copy that nobody sees or touches. */
  renderBar({ t, name, said, limit, warn = false, done, controls = nothing }: BarFacts): TemplateResult | typeof nothing {
    if (!said && limit === undefined && !warn && done === undefined) return nothing;
    const real = said?.real ? said : null;
    const battery = html`<mh-icon class="warn" name="battery_alert" filled></mh-icon>`;
    const sign = (icon: IconName, text: string): TemplateResult => html`<span class="mark attention"><mh-icon name=${icon} .set=${signSet(icon)}></mh-icon><span>${text}</span></span>`;
    const icon = real?.icon ?? (done === undefined ? null : 'play_arrow');
    return html`<div class="foot">
      <div class="line">${icon ? html`<mh-icon name=${icon} .set=${signSet(icon)}></mh-icon>` : nothing}<div class="says"><span class="called">${name}</span>
        ${real ? html`<span class="strip">${real.text}${warn ? battery : nothing}</span>` : nothing}
        ${said && !real ? sign(said.icon ?? 'warning', said.text) : nothing}${limit === undefined ? nothing : sign('warning', limit)}
        ${warn && !real ? html`<span class="mark">${battery}<span>${t('tile.lowBattery')}</span></span>` : nothing}
        ${done ? html`<span class="pill"><mh-icon name=${done.icon} .set=${signSet(done.icon)} filled></mh-icon><span class="words">${done.text}</span></span>` : nothing}</div></div>
      ${controls === nothing ? nothing : html`<div class="keep" inert>${controls}</div>`}</div>`;
  }

  private readonly told = ({ detail }: CustomEvent<TileWidgetReady>): void => {
    this.ready = detail.ready;
    this.host.requestUpdate();
  };

  /** Measures the tile as it is laid out from now on; anew after every drawing, for what is on it can have moved. */
  watch(): void {
    const box = this.widget && this.host.isConnected ? this.host.shadowRoot!.querySelector<HTMLElement>('.tile') : null;
    if (!box) {
      this.stop();
      return;
    }
    if (typeof ResizeObserver === 'undefined') {
      this.measure();
      return;
    }
    // it tells of what it begins to watch once that is laid out, so nothing is measured before
    this.sizes ??= new ResizeObserver(() => this.measure());
    this.sizes.disconnect();
    for (const own of [box, ...(this.now ? box.querySelectorAll(TAKEN) : [])]) this.sizes.observe(own);
  }

  stop(): void {
    this.sizes?.disconnect();
    this.sizes = null;
  }

  private measure(): void {
    const box = this.host.shadowRoot!.querySelector<HTMLElement>('.tile');
    if (!box) return;
    const [own] = placesIn(box, [box]);
    // within a line that own CSS draws around it: so does the frame lie
    const [width, height] = [own!.width - box.offsetWidth + box.clientWidth, own!.height - box.offsetHeight + box.clientHeight];
    // one that is not drawn for a while has no size: it keeps the one it had
    if (this.place !== null && width === 0 && height === 0) return;
    if (this.kept && Math.abs(box.offsetWidth - this.kept.width) > 1) this.letHeight();
    this.weigh(box, Math.round(width), Math.round(height));
    const place: Place = { width: Math.round(width), height: Math.round(height), taken: this.now ? this.takenIn(box) : this.place?.taken ?? [] };
    if (JSON.stringify(place) === JSON.stringify(this.place)) return;
    this.place = place;
    this.host.requestUpdate();
  }

  /** Whether the bar leaves the drawing room: if not, the dashboard draws the tile until it says something else or gets higher. */
  private weigh(box: HTMLElement, width: number, height: number): void {
    const bar = this.now ? box.querySelector('.layer > .foot') : null;
    const own = bar ? placesIn(box, [bar])[0]!.height : 0;
    const room = Number.parseFloat(getComputedStyle(box).getPropertyValue('--box-bar-room')) || 0;
    if (own === 0 || height === 0 || height - own >= room) return;
    this.cramped = { of: this.says, width, height: Math.ceil(own + room) };
    this.host.requestUpdate();
  }

  /** Whole pixels, with the ground that lies around what can be set. */
  private takenIn(box: HTMLElement): TileNews['taken'] {
    // a button that only a key reaches is in nobody's way
    const barred = box.querySelector('.layer > .foot') !== null;
    const all = [...box.querySelectorAll(TAKEN)].filter((own) => (own.matches('.more') ? getComputedStyle(own).pointerEvents !== 'none' : !barred || !own.matches('.over')));
    const around = Number.parseFloat(getComputedStyle(box).getPropertyValue('--box-control-spread')) || 0;
    return placesIn(box, all).flatMap(({ left, top, width, height }, at) => {
      if (width === 0 || height === 0) return [];
      const by = all[at]!.matches('.over') ? around : 0;
      const [x, y] = [Math.floor(left - box.clientLeft - by), Math.floor(top - box.clientTop - by)];
      return [{ x, y, width: Math.ceil(left - box.clientLeft + width + by) - x, height: Math.ceil(top - box.clientTop + height + by) - y }];
    });
  }
}
