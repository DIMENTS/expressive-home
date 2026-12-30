import { css, html, nothing, type CSSResultGroup, type PropertyDeclarations, type PropertyValues, type TemplateResult } from 'lit';
import type { FlowTileSpec } from '../../dashboard/types';
import { flowTile } from '../../templates/scope';
import { FREES_FROM } from '../../theme/css/free-places';
import { FREE_STATE } from '../../theme/css/parts';
import { wideRoom } from '../../theme/shapes';
import type { StyleContext } from '../app/context';
import { signSet } from '../icons/sign-set';
import { checkKey } from '../model/inside-check';
import { tileIcon } from '../model/tile-icon';
import { WatchedPlay } from '../own-play';
import { holdsFocus } from '../parts/focus-trap';
import { measureShape, measureTexts, sticksOut, unfinished, type Lettered } from '../parts/inside-measure';
import { InsideWatch, sectionOf } from '../parts/inside-watch';
import { NameFit } from '../parts/name-fit';
import { outerLayerStyles } from '../parts/outer-layer';
import { FlowPress } from '../parts/tile-press';
import { tileStatePart } from '../part-names';
import { TileElement, freeBoxStyles, saidStyles, shapeStyles, sideOf, wholeNameStyles } from './tile-base';
import { TemplateTile, templateTileStyles } from './template-tile';
import { WidgetDrawn } from './widget-drawn';
import '../parts/icon';

export { FLOW_FEEDBACK_MS } from '../parts/tile-press';

/** How much of the height of the button its icon and its name take in a shape, in percents: one line. */
const LINE = 46;

/** The button as the dashboard draws it, or the box of one whose inside own CSS draws: that holds the real button. */
const BOX = css`:is(button:not(.face), .free)`;

export const flowTileStyles = css`
  button { all: unset; }
  ${BOX} {
    box-sizing: border-box; cursor: pointer; width: 100%; display: flex; align-items: center; gap: var(--space-10); min-width: 0;
    min-height: var(--flow-height); padding: 0 var(--space-20); border-radius: var(--flow-radius);
    background: var(--flow-bg); color: var(--flow-fg); box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong);
    transition: border-radius var(--motion-spatial), transform var(--motion-spatial), background-color var(--motion-effects), color var(--motion-effects), opacity var(--motion-effects);
    --icon-size: var(--icon-l);
  }
  button:not(.face):focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline), 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
  .free:has(> .face:focus-visible) { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline), 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
  button:not(.face, :disabled):hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--flow-bg)); }
  .free:hover:not(:has(> .face:disabled)) { background: color-mix(in srgb, currentColor var(--state-hover), var(--flow-bg)); }
  button:not(.face, :disabled):active { border-radius: var(--flow-radius-pressed); transform: scale(var(--flow-press-scale)); }
  .free:active:not(:has(> .face:disabled)) { border-radius: var(--flow-radius-pressed); transform: scale(var(--flow-press-scale)); }
  button:not(.face):disabled { cursor: default; opacity: var(--state-disabled-content); }
  .face:disabled { cursor: default; }
  :host([stale]) ${BOX} { opacity: var(--photo-stale-opacity, var(--state-stale)); cursor: default; }
  :host([editing]) ${BOX} { box-shadow: inset 0 0 0 var(--edit-ring-width) var(--edit-tile-ring); cursor: grab; }
  :host([editing]) :is(button:not(.face):focus-visible, .free:has(> .face:focus-visible)) { box-shadow: inset 0 0 0 var(--edit-ring-width) var(--edit-tile-ring), 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
  :host([panel]) ${BOX} { flex: 1; justify-content: center; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .text { display: grid; min-width: 0; }
  :host([density="phone"]) ${BOX} { padding: 0 var(--space-14); gap: var(--space-8); font-size: var(--type-label-m-size); --icon-size: var(--icon-m); }
  :host([density="phone"]) .name { white-space: normal; overflow-wrap: anywhere; hyphens: auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }

  /* an inside that own CSS draws: without more of that it is what the plain button is, which is there unseen for its size */
  ${freeBoxStyles}
  ${saidStyles}
  .free { --_bg: var(--flow-bg); --_fg: var(--flow-fg); position: relative; }
  :host([boxes]) .free:not(:has(> .face:focus-visible)) { outline: var(--box-outline-width) dashed var(--box-outline-color) !important; }
  .free > .keep { display: contents; visibility: hidden; gap: inherit; }
  .inside { padding: inherit; gap: inherit; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
  .head { display: flex; align-items: center; align-self: center; gap: inherit; min-width: 0; }
  :host([panel]) .head { justify-content: center; }
  .icon { flex: none; display: grid; place-items: center; }
  ${wholeNameStyles}
  /* what came of a start, whole in however narrow a button: at its end, where a short name leaves it room */
  .free > .layer { display: grid; place-items: center end; padding: 0 var(--space-6); }
  :host([panel]) .free > .layer { justify-items: center; }
  .free .words { white-space: normal; overflow-wrap: break-word; }

  /* cut to a shape: its icon and its name keep to the room in that, on one line */
  ${shapeStyles}
  .shaped > .inside {
    padding: 0 !important; gap: 0;
    grid-template: var(--_from-top) minmax(0, 1fr) var(--_from-bottom) / var(--_from-left) minmax(0, 1fr) var(--_from-right);
  }
  .shaped > .inside > .head { grid-area: 2 / 2; gap: var(--space-8); }
  :host([density="phone"]) .shaped > .inside .name { display: block; white-space: nowrap; }

  /* a template can make it higher than one line; its corners stay those of a button of one */
  :host([templated]) { --_high: var(--flow-height); }
  .free.templated { border-radius: min(var(--flow-radius), var(--flow-height) / 2); }
`;

/**
 * A flow button: fully round, the play icon and the flow's name. A tap starts the flow; the icon
 * becomes a tick or an error mark for FLOW_FEEDBACK_MS. Without the right to start flows it is disabled; a button of
 * the app on the hub needs no right, and is disabled when its flows are off. While
 * editing it starts nothing and opens its menu. Own CSS can draw its icon and its name, a theme can cut it to a shape, and a
 * template can draw all of it: over that lies the one real button, and over that what the dashboard says of a start itself.
 */
export class MhFlowTile extends TileElement<FlowTileSpec> {
  static override properties: PropertyDeclarations = {
    flowName: { type: String },
  };

  declare flowName: string;
  private readonly press = new FlowPress(this, () => ({ ctx: this.ctx, spec: this.spec, editing: this.editing }), { openMenu: () => this.openMenu() });
  /** Measures what comes of an inside that own CSS draws, and keeps the name whole in its letters. */
  private readonly insideWatch = new InsideWatch();
  private readonly nameFit = new NameFit();
  /** What a template draws of it, if it has one. */
  private readonly template = new TemplateTile(this);
  /** The widget that draws it, where one was chosen. */
  private readonly drawn = new WidgetDrawn(this);
  /** The way it is drawn: in each of them its button is another element. */
  private way: 'free' | 'arranged' | 'plain' = 'plain';
  /** The button had the focus before it was drawn in another way. */
  private focusStays = false;

  constructor() {
    super();
    this.flowName = '';
    new WatchedPlay(this, () => this.hasUpdated && this.isFree);
  }

  static override styles: CSSResultGroup = [TileElement.styles, outerLayerStyles, templateTileStyles, flowTileStyles];

  protected shownName(): string {
    return this.flowName;
  }

  protected deviceIds(): string[] {
    return [];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (this.spec && this.ctx) {
      const flow = this.ctx.store.getSnapshot()?.flows.find((f) => f.id === this.spec.flowId);
      const view = flowTile(this.spec, flow, this.press.feedback === 'done', this.ctx.t);
      this.flowName = view.name;
      this.drawn.prepare({
        ctx: this.ctx, spec: this.spec, device: undefined, view, wide: this.wide, panel: this.panel, hidden: this.concealed,
        cols: this.density === 'phone' ? (this.wide ? 2 : 1) : this.spec.cols ?? 1, rows: 1,
      });
      this.template.prepare({
        ctx: this.ctx, spec: this.spec, device: undefined, view, state: view.state, wide: this.wide, rows: this.panel ? 2 : 1, editing: this.editing, plain: this.concealed || this.drawn.draws, runs: false,
      });
      // for what lies over an inside that is not its own; the plain button says it by itself
      this.state = this.isFree && !this.editing && !this.press.canStart ? 'unavailable' : 'neutral';
    }
    const { way } = this;
    this.way = this.ctx && this.spec && this.isFree ? 'free' : this.editing ? 'arranged' : 'plain';
    this.focusStays = this.way !== way && this.hasUpdated && holdsFocus(this);
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (this.focusStays && !this.shadowRoot!.activeElement) this.focus();
    this.watchRoom();
    this.watchOwnCut();
    this.watchInside();
    this.drawn.watch();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasUpdated) return;
    this.watchInside();
    this.drawn.watch();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.nameFit.follow(null);
    this.insideWatch.stop();
    this.drawn.stop();
  }

  // ----- an inside that own CSS draws -----

  /** Under what is kept what measuring its inside found: all that makes it lie another way. */
  protected get insideKey(): string {
    const { density, spec } = this;
    const size = this.panel ? 'panel' : density === 'phone' ? (this.wide ? 'wide' : 'single') : spec.cols === undefined ? 'half' : `${spec.cols}x1`;
    return checkKey({ css: [this.ctx.box?.cssKey, this.template.key].filter(Boolean).join(' '), density, kind: spec.kind, size });
  }

  /** Own CSS draws the inside now: not of one that is hidden while editing, nor where it was measured to go wrong. */
  private get drawsFree(): boolean {
    if (this.template.draws || this.drawn.draws || !this.mayDraw() || this.concealed) return false;
    const { fell } = this.ctx.box!;
    return fell.size === 0 || !fell.has(this.insideKey);
  }

  /**
   * Something else than the plain button is drawn now, by own CSS or by a template; or a widget is to draw it, whose frame has
   * to stay where it is and cannot be in a button. Hidden while it is arranged it is the plain one.
   */
  private get isFree(): boolean {
    return !this.concealed && (this.template.draws || this.drawn.wants || this.drawsFree);
  }

  protected override get cut(): StyleContext['shape'] {
    return this.drawsFree ? this.ctx.style?.shape ?? null : null;
  }

  private watchRoom(): void {
    const cut = this.ctx && this.spec ? this.cut : null;
    if (!cut) {
      this.handRoom({});
      return;
    }
    const { name, room } = cut;
    const [left, top, right, bottom] = name ? wideRoom(name, LINE) : room;
    const side = (far: number): string => sideOf(name, far, 'var(--flow-height)');
    this.handRoom({ '--_from-left': side(left), '--_from-top': `${top}%`, '--_from-right': side(right), '--_from-bottom': `${bottom}%` });
  }

  /** Whether its name can be read on what own CSS draws, and fits in it, or in the shape it is cut to. Nothing on it is used while it is arranged. */
  private watchInside(): void {
    const box = this.isConnected && this.drawsFree ? this.renderRoot.querySelector<HTMLElement>('.tile.free') : null;
    this.nameFit.follow(box, box && this.editing ? sectionOf(box) : box);
    if (!box || this.editing) {
      this.insideWatch.stop();
      return;
    }
    const { cut, state } = this;
    const { report, house } = this.ctx.box!;
    const inside = box.querySelector<HTMLElement>('.inside')!;
    const plain = box.querySelector('.keep .name');
    const names = (): Lettered[] => [...inside.querySelectorAll('.name')].map((text) => ({ text, plain }));
    // under a veil they are not there to be read
    const texts = (): Lettered[] => (state === 'unavailable' ? [] : names());
    // a name that own CSS leaves away is still that of the button
    const seen = ({ text }: Lettered): boolean => text.getBoundingClientRect().width > 0;
    this.insideWatch.follow({
      box, place: null, strip: null, words: [...inside.querySelectorAll<HTMLElement>('.name')], key: this.insideKey, kind: this.spec.kind, state: tileStatePart(state), report,
      measure: {
        // the button lies over all of its box, which own CSS cannot make smaller
        controls: () => (cut ? measureShape({ backdrop: inside.querySelector('.backdrop')!, room: cut.room, texts: names(), said: null, controls: [], grounds: [] })
          : names().some((own) => seen(own) && sticksOut(box, own.text)) ? 'outside' : 'ok'),
        texts: () => measureTexts({ box, inside, texts: texts(), house }),
        moving: () => unfinished({ box, inside, texts: texts() }),
      },
    });
  }

  /** Whether own CSS can name anything of it: nobody could reach it in version 1, and what was written then keeps doing what it did. */
  private get named(): boolean {
    return (this.ctx.box?.version ?? 0) >= FREES_FROM;
  }

  /** A part of that inside, with everything it can be told apart by. */
  private inner(name: string): string {
    return [name, tileStatePart(this.state), this.wide ? 'wide' : '', FREE_STATE, `kind-${this.spec.kind}`].filter(Boolean).join(' ');
  }

  // ----- drawing -----

  /** Its name for own CSS. */
  private get ownPart(): string | typeof nothing {
    return this.named ? 'flow' : nothing;
  }

  /** The icon of the button; the one that was chosen for it, where there is one. */
  private renderIcon(): TemplateResult {
    const { spec, ctx } = this;
    const { name, file } = tileIcon({ spec, name: 'play_arrow', danger: false, ctx });
    return html`<mh-icon name=${name} .file=${file}></mh-icon>`;
  }

  /** What came of the last start; the plain button shows it in the place of its icon. */
  private get sign(): 'check_circle' | 'error' | null {
    const { feedback } = this.press;
    return feedback === 'done' ? 'check_circle' : feedback === 'failed' ? 'error' : null;
  }

  override render() {
    if (this.isFree) return this.renderFree();
    if (this.editing) {
      return html`<button part=${this.ownPart} aria-label=${this.editLabel(this.flowName)} @click=${(event: MouseEvent) => this.press.tapped(event)}>
        ${this.renderIcon()}${this.concealed
          ? html`<span class="text"><span class="name">${this.flowName}</span>${this.renderConcealed()}</span>` : html`<span class="name">${this.flowName}</span>`}
      </button>`;
    }
    const { sign } = this;
    return html`<button part=${this.ownPart} ?disabled=${!this.press.canStart} @click=${(event: MouseEvent) => this.press.tapped(event)}>
      ${sign ? html`<mh-icon name=${sign} filled></mh-icon>` : this.renderIcon()}<span class="name">${this.flowName}</span>
    </button>`;
  }

  /** What lies under the button: all of it from a template, or the icon and the name for own CSS to draw, and those unseen for their size. */
  private renderInside(): TemplateResult {
    if (this.drawn.draws) return this.renderKept();
    if (this.template.draws) return html`<div class="inside" aria-hidden="true"><div class="backdrop" part=${this.inner('tile-backdrop')}></div>${this.template.renderFace()}</div>`;
    const { flowName } = this;
    // a theme that only cuts its tiles to a shape draws this too
    const named = (name: string): string | typeof nothing => (this.named && this.drawsFree ? this.inner(name) : nothing);
    return html`<div class="outer inside" part=${named('tile-inside')} aria-hidden="true">
        <div class="backdrop" part=${named('tile-backdrop')}></div>
        <div class="head" part=${named('tile-head')}><span class="icon" part=${named('tile-icon')}>${this.renderIcon()}</span><span class="text" part=${named('tile-text')}><span class="name" part=${named('tile-name')}>${flowName}</span></span></div>
      </div>
      ${this.renderKept()}`;
  }

  /** The plain button unseen, for its size. */
  private renderKept(): TemplateResult {
    return html`<div class="keep" inert aria-hidden="true"><div class="head"><span class="icon">${this.renderIcon()}</span><span class="text"><span class="name">${this.flowName}</span></span></div></div>`;
  }

  /** A press on its line, which own CSS can make as thick as it likes, is one on the button as well. */
  private renderFree(): TemplateResult {
    const { cut, editing, flowName, sign } = this;
    const { draws, said } = this.template;
    const shaped = cut ? (cut.mask === null ? ' shaped' : ' shaped masked') : '';
    return html`<div class=${`tile flow free${draws ? ' templated' : ''}${this.drawn.draws ? ' by-widget' : ''}${shaped}`} part=${this.ownPart} @click=${(event: MouseEvent) => this.press.tapped(event)}>
      ${this.drawn.render()}${this.renderInside()}
      <button class="face touch" aria-label=${editing ? this.editLabel(flowName) : flowName} aria-describedby=${said ? 'said' : nothing} ?disabled=${!editing && !this.press.canStart}></button>
      <div class="layer" aria-hidden="true">${this.drawn.draws ? this.drawn.renderBar({ t: this.ctx.t, name: flowName, done: sign && { icon: sign, text: this.saidOf(sign) } }) : sign ? this.renderPill(sign) : nothing}</div>${said ? html`<span id="said" hidden>${said}</span>` : nothing}
    </div>`;
  }

  private renderPill(sign: 'check_circle' | 'error'): TemplateResult {
    return html`<span class="pill"><mh-icon name=${sign} .set=${signSet(sign)} filled></mh-icon><span class="words">${this.saidOf(sign)}</span></span>`;
  }

  private saidOf(sign: 'check_circle' | 'error'): string {
    return this.ctx.t(sign === 'error' ? 'flow.face.failed' : 'flow.face.done');
  }
}

if (!customElements.get('mh-flow-tile')) customElements.define('mh-flow-tile', MhFlowTile);
