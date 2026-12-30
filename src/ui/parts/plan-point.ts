import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { isDeviceTile } from '../../dashboard/types';
import { roomOfBoard } from '../../layout/types';
import { boxAround, toScreen, type Fit, type Rect, type Sight, type Size, type Spot2 } from '../../plan/geometry';
import { gestureHelp } from '../../smart/gestures';
import { limitView } from '../../smart/limit-view';
import { tapText } from '../../smart/tap';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { signSet } from '../icons/sign-set';
import type { PointView, RoomView, WayView } from '../model/plan-view';
import { tileIcon } from '../model/tile-icon';
import { tileView, type TileView } from '../model/tile-view';
import { pixels } from '../pixels';
import { themePixels } from '../theme-pixels';
import './icon';
import './photo';
import { lampColour } from './plan-glow';
import { sharedStyles } from './shared-styles';
import { FlowPress, TilePress } from './tile-press';

const WHOLE: Sight = { zoom: 1, dx: 0, dy: 0 };

const middleOf = ({ x, y, w, h }: Rect): Spot2 => ({ x: x + w / 2, y: y + h / 2 });
/** Sets what was measured; without it the rules say what is there instead. */
function put(element: HTMLElement | null, values: Readonly<Record<string, number | null>>): void {
  for (const [name, value] of Object.entries(values)) {
    if (value === null) element?.style.removeProperty(name);
    else element?.style.setProperty(name, pixels(value));
  }
}
/** Around the middle of something else, seen from a place. */
const apart = (rect: Rect | null, from: Spot2): Record<'--_across' | '--_down', number | null> => {
  const at = rect && middleOf(rect);
  return { '--_across': at && at.x - from.x, '--_down': at && at.y - from.y };
};
const sizeOf = ({ offsetWidth: w, offsetHeight: h }: HTMLElement): Size => ({ w, h });

/** What stands on a place of a plan has no size of its own: its corner is that place, and everything of it is reckoned from there. */
const placeStyles = css`
  :host { position: absolute; left: var(--_x); top: var(--_y); width: 0; height: 0; pointer-events: auto; }
  /* over what stands beside it */
  :host(:focus-within) { z-index: var(--layer-box-top); }
  .box, .words, .name { position: absolute; left: 0; top: 0; translate: calc(var(--_across, 0px) - 50%) calc(var(--_down, 0px) - 50%); }
  /* what is touched: as large as what is seen of it, and large enough for a finger */
  .box { display: grid; min-width: var(--target-min); min-height: var(--target-min); }
  .touch { all: unset; box-sizing: border-box; grid-area: 1 / 1; place-self: stretch; display: grid; place-items: center; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; cursor: pointer; }
  .touch[aria-disabled="true"] { cursor: default; }
  /* around what is seen */
  .touch:focus-visible { outline: none; }
  .touch:focus-visible .face { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  .words, .name { width: max-content; pointer-events: none; white-space: nowrap; }
  /* without a place, but still there to be measured */
  :is(.words, .name).unplaced { visibility: hidden; }

  .sign {
    --_size: var(--plan-icon); --icon-size: var(--icon-m); box-sizing: border-box; display: grid; place-items: center; width: var(--_size); height: var(--_size); border-radius: var(--shape-full);
    background: var(--plan-pill-bg); color: var(--c-on-surface); box-shadow: inset 0 0 0 var(--plan-dot-edge) var(--plan-pill-line);
  }
`;

/**
 * A tile on a place of a floor plan: a dot, an icon, a strip of light, or what is touched of the pill with a value that the
 * drawing has. It does what its tile does, by the same code, so a lock, a garage door and an alarm ask here too, and it asks
 * for the menu of the tile while the dashboard is arranged. What is guarded or watched always shows its real state, drawn by
 * the dashboard: with an icon, and by the word where a place was found for that. Own CSS cannot get at a point, so nothing
 * in it has a name. Reports `tile-flow` and `tile-menu`, as a tile does.
 */
export class MhPlanPoint extends LitElement {
  static override properties = {
    view: { attribute: false },
    ctx: { attribute: false },
    fit: { attribute: false },
    sight: { attribute: false },
    pill: { attribute: false },
    word: { attribute: false },
    own: { attribute: false },
    editing: { type: Boolean },
    quiet: { type: Boolean },
    stop: { type: Boolean },
    stale: { type: Boolean, reflect: true },
  };

  declare view: PointView | null;
  declare ctx: UiContext | null;
  /** How its floor is in the box of the drawing, and which part of it is seen. Nothing is drawn before that is known. */
  declare fit: Fit | null;
  declare sight: Sight;
  /** Where the drawing has the pill with its value: at an edge that is not around its place. */
  declare pill: Rect | null;
  /** Where the word of its real state is; null: there is no room for it. */
  declare word: Rect | null;
  /** What the drawing has under it that somebody wrote, to be heard after what the tile says; empty is nothing. */
  declare own: string;
  declare editing: boolean;
  /** Nothing moves now: the plan does. */
  declare quiet: boolean;
  /** The Tab key comes here: a whole plan is one stop. */
  declare stop: boolean;
  /** Without a connection. */
  declare stale: boolean;

  private press: TilePress | FlowPress | null = null;
  /** What its tile says, for the drawing that is prepared. */
  private tile: TileView | null = null;
  /** The photo that could not be shown, as the files have it. */
  private missed: string | null = null;
  private unlisten: (() => void) | null = null;

  constructor() {
    super();
    this.view = null;
    this.ctx = null;
    this.fit = null;
    this.sight = WHOLE;
    this.pill = null;
    this.word = null;
    this.own = '';
    this.editing = false;
    this.quiet = false;
    this.stop = true;
    this.stale = false;
  }

  static override styles = [sharedStyles, placeStyles, css`
    :host([stale]) { opacity: var(--state-stale); }
    /* and around its ring */
    .touch:focus-visible :is(.dot, .strip, .photo, .alarm) { outline-offset: calc(var(--plan-dot-edge) + var(--plan-dot-ring) + var(--focus-offset)); }
    .seen { position: relative; display: grid; transition: scale var(--motion-effects); }
    .touch:not([aria-disabled="true"]):active .seen, .waiting .seen { scale: var(--press-scale); }
    .seen::after { content: ""; position: absolute; inset: 0; border-radius: var(--shape-full); background: currentColor; opacity: 0; transition: opacity var(--motion-effects); }
    .touch:not([aria-disabled="true"]):hover .seen::after { opacity: var(--state-hover); }

    .dot { --_size: var(--plan-dot); box-sizing: border-box; width: var(--_size); height: var(--_size); margin: var(--plan-dot-edge); border-radius: var(--shape-full); background: var(--plan-room); box-shadow: 0 0 0 var(--plan-dot-edge) var(--plan-ring); }
    .dot.small { --_size: var(--plan-dot-small); }
    .dot.large { --_size: var(--plan-dot-large); }
    /* two lines: against one alone some glow or other has too little contrast */
    .dot.on { background: var(--_colour, var(--tile-icon-on-bg)); margin: var(--plan-dot-ring); border: var(--plan-dot-edge) solid var(--plan-room); box-shadow: 0 0 0 var(--plan-dot-ring) var(--plan-ring); }
    .dot.warn { background: var(--tile-icon-warn-bg); }
    .strip.face { width: var(--_long); height: var(--plan-strip); margin: var(--plan-dot-edge); border-radius: var(--shape-full); background: var(--plan-room); box-shadow: 0 0 0 var(--plan-dot-edge) var(--plan-ring); }
    .strip.face.upright { width: var(--plan-strip); height: var(--_long); }
    /* the same two lines, around it: it is too thin for one within */
    .strip.face.on { margin: calc(var(--plan-dot-edge) + var(--plan-dot-ring)); background: var(--_colour, var(--tile-icon-on-bg)); box-shadow: 0 0 0 var(--plan-dot-edge) var(--plan-room), 0 0 0 calc(var(--plan-dot-edge) + var(--plan-dot-ring)) var(--plan-ring); }
    /* the pill itself is in the drawing */
    .pill.face { width: var(--_wide, 0px); height: var(--_high, 0px); border-radius: var(--shape-full); }

    .sign.small { --_size: var(--plan-icon-small); --icon-size: var(--icon-s); }
    .sign.large { --_size: var(--plan-icon-large); --icon-size: var(--icon-l); }
    .sign.on { background: var(--tile-icon-on-bg); color: var(--tile-icon-on-fg); box-shadow: none; }
    .sign.warn { background: var(--tile-icon-warn-bg); color: var(--tile-icon-warn-fg); box-shadow: none; }
    .sign.photo { position: relative; }
    .sign.photo.on { margin: var(--plan-dot-ring); box-shadow: 0 0 0 var(--plan-dot-ring) var(--tile-icon-on-bg); }
    .sign.photo.warn { margin: var(--plan-dot-ring); box-shadow: 0 0 0 var(--plan-dot-ring) var(--tile-icon-warn-bg); }
    .photo mh-photo { border-radius: var(--shape-full); overflow: hidden; }
    .sign.photo.off mh-photo { filter: brightness(var(--tile-picture-off)); }
    /* a theme can make the others small, and this never */
    .sign.real { --_size: calc(var(--box-state-icon) + 2 * var(--space-10)); --icon-size: var(--box-state-icon); background: var(--plan-real-bg); color: var(--plan-real-fg); box-shadow: inset 0 0 0 var(--space-2) var(--plan-real-fg); }
    /* the red mark of the layer with the alarms, which lies over it: there too while that has none for it */
    .alarm.face { width: var(--plan-alarm-mark); height: var(--plan-alarm-mark); margin: var(--plan-alarm-ring); border-radius: var(--shape-full); background: var(--chip-alert-bg); box-shadow: 0 0 0 var(--plan-alarm-ring) var(--chip-alert-fg); }
    .face.away { border: var(--tile-unavailable-ring) dashed var(--plan-ring); box-shadow: none; opacity: var(--tile-unavailable-opacity); }

    /* right above the red mark */
    .beside {
      --icon-size: var(--box-state-icon); position: absolute; left: 50%; bottom: calc(100% + var(--space-2)); translate: -50% 0; display: grid; padding: var(--space-2); border-radius: var(--shape-full);
      background: var(--plan-real-bg); color: var(--plan-real-fg);
    }
    .sign-of-attention {
      --icon-size: var(--icon-xs); position: absolute; left: 100%; top: 0; translate: -50% -50%; display: grid; padding: var(--space-2); border-radius: var(--shape-full);
      background: var(--tile-icon-warn-bg); color: var(--tile-icon-warn-fg); box-shadow: 0 0 0 var(--plan-dot-edge) var(--plan-room);
    }
    .words {
      display: flex; align-items: center; gap: var(--box-state-gap); padding: var(--box-state-pad); border-radius: var(--box-state-radius); background: var(--plan-real-bg); color: var(--plan-real-fg); --icon-size: var(--box-state-icon);
      font-family: var(--font-family-safe); font-size: var(--box-state-size); line-height: var(--box-state-line); font-weight: var(--weight-strong);
    }
    .words .photo { position: relative; width: var(--icon-l); height: var(--icon-l); }

    /* It says it without moving too: this is what is left where nothing moves. */
    .pulse { grid-area: 1 / 1; place-self: center; box-sizing: border-box; width: calc(var(--target-min) + var(--space-12)); height: calc(var(--target-min) + var(--space-12)); margin: calc(-1 * var(--space-6)); border: var(--plan-dot-edge) solid var(--plan-ring); border-radius: var(--shape-full); pointer-events: none; }
    .pulse.moves { animation: knock var(--plan-pulse) infinite; }
    @keyframes knock {
      from { transform: scale(0); opacity: 1; }
      60% { opacity: 1; }
      to { transform: scale(1); opacity: 0; }
    }

    /* in reach of a screen reader at all times, and seen while the keyboard is at the point */
    .more {
      all: unset; box-sizing: border-box; position: absolute; left: 100%; top: 50%; translate: 0 -50%; z-index: var(--layer-box-controls); display: grid; place-items: center; width: var(--target-min); height: var(--target-min); border-radius: var(--shape-full);
      background: var(--plan-pill-bg); color: var(--c-on-surface); box-shadow: inset 0 0 0 var(--plan-dot-edge) var(--plan-pill-line); --icon-size: var(--icon-l); cursor: pointer; opacity: 0; pointer-events: none;
    }
    .ends > .more { left: auto; right: 100%; }
    .within > .more { left: auto; right: 0; }
    .touch:focus-visible + .more, .more:focus-visible { opacity: 1; pointer-events: auto; }
    .more:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  `];

  // ----- the plan around it -----

  /** A finger slid the plan or pinched it: what is lifted now was no tap. */
  slid(): void { this.press?.slid(); }

  /** What was begun comes to nothing: what it stands in goes away. */
  letGo(): void { if (this.press instanceof TilePress) this.press.letGo(); }

  /** What is touched of it. */
  get touch(): HTMLElement | null { return this.find('.touch'); }

  override focus(options?: FocusOptions): void { this.touch?.focus(options); }

  /** Does what a tap on it does, for who chose it from a list. */
  activate(): void {
    if (this.press) this.press.activate();
    else this.askMenu();
  }

  /**
   * How it stands on the screen, for who looks for places: what is touched of it, how far below its place ends what is seen,
   * and how large the words of its real state are. `over`: how far above its place reaches the icon of that state over a red
   * mark; absent without one. Null while it is not drawn.
   */
  stands(): { touch: Rect; foot: number; real: Size | null; over?: number } | null {
    const [at, box, seen, words, beside] = [this.at, this.find('.box'), this.find('.seen'), this.find('.words'), this.find('.beside')];
    if (!at || !box || !seen) return null;
    const middle = this.onPill ? middleOf(this.onPill) : at;
    const touched = sizeOf(box);
    const half = sizeOf(seen).h / 2;
    return {
      touch: { x: middle.x - touched.w / 2, y: middle.y - touched.h / 2, ...touched }, foot: middle.y + half - at.y, real: words && sizeOf(words),
      ...(beside ? { over: half + themePixels('space-2') + sizeOf(beside).h } : {}),
    };
  }

  private find(selector: string): HTMLElement | null { return this.renderRoot?.querySelector<HTMLElement>(selector) ?? null; }

  /** Its place in the box of the drawing. */
  private get at(): Spot2 | null { return this.view && this.fit && toScreen([this.view.x, this.view.y], this.fit, this.sight); }

  // ----- how it looks -----

  /** What is drawn of it. The real state goes before whatever was chosen, and an alarm is a red mark. */
  private get look(): 'alarm' | 'real' | 'strip' | 'dot' | 'pill' | 'sign' {
    const { tone, real, strip, look, value } = this.view!;
    if (tone === 'alarm') return 'alarm';
    if (real) return 'real';
    if (strip) return 'strip';
    // what came of a flow is told by an icon
    if (look === 'dot' && this.feedback === 'idle') return 'dot';
    return look === 'value' && value ? 'pill' : 'sign';
  }

  private get feedback(): FlowPress['feedback'] { return this.press instanceof FlowPress ? this.press.feedback : 'idle'; }

  private get onPill(): Rect | null { return this.view && this.look === 'pill' ? this.pill : null; }

  /** On its side with the plan. */
  private get upright(): boolean { return (this.view!.strip?.turn === 90) !== (this.fit?.turned === true); }

  /** How long a strip is where it is drawn now. */
  private get long(): number | null { return this.view?.strip && this.fit ? this.view.strip.length * this.fit.unit * this.sight.zoom : null; }

  private get lit(): boolean { return this.view!.light?.on ?? this.view!.tone === 'on'; }

  /** At which side the button for more has room. */
  private get side(): '' | ' ends' | ' within' {
    const [{ x }, target] = [this.onPill ? middleOf(this.onPill) : this.at!, themePixels('target-min')];
    const half = Math.max(target, this.onPill?.w ?? 0, this.look === 'strip' && !this.upright ? this.long! : 0) / 2;
    if (x + half + target <= this.fit!.box.w) return '';
    return x - half - target >= 0 ? ' ends' : ' within';
  }

  private asPhoto(src: string): string { return `${this.ctx?.files?.version()} ${src}`; }

  private get photo(): string | null {
    const src = this.view?.photo ?? null;
    return src !== null && this.missed !== this.asPhoto(src) ? src : null;
  }

  // ----- drawing -----

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
    // what changed while it was off the page
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unlisten?.();
    this.unlisten = null;
  }

  /** What a gesture leads to can come and go: a flow, a room, a dashboard. */
  private listen(): void {
    this.unlisten?.();
    this.unlisten = this.isConnected && this.ctx ? this.ctx.store.subscribeStructure(() => this.requestUpdate()) : null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('ctx')) this.listen();
    const { ctx, view } = this;
    if (ctx) this.stale = ctx.status().route === null;
    // the hub answers again: what did not load may do so now
    if (changed.has('stale') && !this.stale) this.missed = null;
    const spec = ctx && view ? view.spec : null;
    const device = spec && isDeviceTile(spec) ? ctx!.store.getDevice(spec.deviceId) : undefined;
    // red and all, as the tile is: of two alarms the point can be the one that only asks for attention
    this.tile = spec && isDeviceTile(spec) ? limitView(tileView(spec, device, ctx!.t, ctx!.busy(spec.deviceId)), spec, device, ctx!.smart?.tile(spec.id), ctx!.t) : null;
    const wanted = !spec ? null : isDeviceTile(spec) ? TilePress : spec.kind === 'flow' ? FlowPress : null;
    if (this.press ? this.press.constructor === wanted : wanted === null) return;
    if (this.press) {
      this.press.hold(null);
      this.press.hostDisconnected();
      this.removeController(this.press);
      this.removeAttribute('gestures');
    }
    this.press = wanted && this.pressOf(wanted);
  }

  private pressOf(wanted: typeof TilePress | typeof FlowPress): TilePress | FlowPress {
    if (wanted === FlowPress) {
      return new FlowPress(this, () => {
        const spec = this.view!.spec!;
        if (spec.kind !== 'flow') throw new Error('not a flow');
        return { ctx: this.ctx!, spec, editing: this.editing };
      });
    }
    return new TilePress(this, () => {
      const spec = this.view!.spec!;
      if (!isDeviceTile(spec)) throw new Error('not a device');
      return { ctx: this.ctx!, spec, device: this.ctx!.store.getDevice(spec.deviceId), view: this.tile!, editing: this.editing };
    });
  }

  protected override updated(): void {
    const { at, view } = this;
    this.press?.hold(this.find('.box'));
    if (!at || !view) return;
    put(this, { '--_x': at.x, '--_y': at.y, '--_long': this.long });
    const pill = this.onPill;
    put(this.find('.box'), { ...apart(pill ?? { ...at, w: 0, h: 0 }, at), '--_wide': pill && pill.w, '--_high': pill && pill.h });
    put(this.find('.words'), apart(this.word, at));
    const face = this.find('.face');
    if (view.light) face?.style.setProperty('--_colour', lampColour(view.light.colour));
    else face?.style.removeProperty('--_colour');
  }

  private onTap(event: MouseEvent): void {
    if (this.press) this.press.tapped(event);
    else this.askMenu();
  }

  private onKey(event: KeyboardEvent): void {
    if (this.press) { this.press.onKey(event); return; }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    this.askMenu();
  }

  /** Of what is gone there is only the menu of its tile, while arranging. */
  private askMenu(): void {
    if (this.editing) this.dispatchEvent(new CustomEvent('tile-menu', { detail: { tileId: this.view!.tileId }, bubbles: true, composed: true }));
  }

  /** What stands in a circle: the photo of the device, or the icon of its tile, which can be one of the house. */
  private renderIcon(view: PointView, ctx: UiContext, src: string | null): TemplateResult {
    if (src !== null) return html`<mh-photo .src=${src} fit="cover" @photo-failed=${() => { this.missed = this.asPhoto(src); this.requestUpdate(); }}></mh-photo>`;
    if (this.feedback !== 'idle') return html`<mh-icon name=${this.feedback === 'done' ? 'check_circle' : 'error'} filled></mh-icon>`;
    const { name, file, kept } = this.iconOf(view, ctx);
    return html`<mh-icon name=${name} .set=${kept ? 'material' : null} .file=${file} ?filled=${view.tone === 'on' || view.tone === 'warn'}></mh-icon>`;
  }

  private iconOf({ spec, icon, tone }: PointView, ctx: UiContext): ReturnType<typeof tileIcon> {
    if (!spec) return { name: icon, file: null, kept: false };
    return tileIcon({ spec, device: isDeviceTile(spec) ? ctx.store.getDevice(spec.deviceId) : undefined, name: icon, danger: tone === 'alarm', ctx });
  }

  private renderFace(view: PointView, ctx: UiContext): TemplateResult {
    const { look, photo: src, lit } = this;
    const away = view.tone === 'away' || view.tone === 'gone';
    const states = `${lit ? ' on' : ''}${away ? ' away' : ''}${this.tile?.state === 'off' ? ' off' : ''}${view.tone === 'warn' && !view.light ? ' warn' : ''}`;
    switch (look) {
      case 'alarm': return html`<span class="face alarm"></span>`;
      case 'real': return html`<span class=${`face sign real${away ? ' away' : ''}`}>${this.renderReal(view.real!.icon)}</span>`;
      case 'strip': return html`<span class=${`face strip${this.upright ? ' upright' : ''}${states}`}></span>`;
      case 'dot': return html`<span class=${`face dot ${view.size}${states}`}></span>`;
      case 'pill': return html`<span class="face pill"></span>`;
      case 'sign': return html`<span class=${`face sign ${view.size}${states}${src === null ? '' : ' photo'}`}>${this.renderIcon(view, ctx, src)}</span>`;
    }
  }

  private renderReal(icon: IconName): TemplateResult {
    return html`<mh-icon name=${icon} .set=${signSet(icon)} filled></mh-icon>`;
  }

  /** The word of the real state. What was chosen for the tile stands beside it at most, and goes where that has no place. */
  private renderWords(view: PointView, ctx: UiContext): TemplateResult | typeof nothing {
    if (!view.real) return nothing;
    const src = this.photo;
    const { file } = this.iconOf(view, ctx);
    const beside = view.tone === 'alarm' ? this.renderReal(view.real.icon)
      : src !== null ? html`<span class="photo">${this.renderIcon(view, ctx, src)}</span>`
        : file ? this.renderIcon(view, ctx, null) : nothing;
    return html`<span class=${this.word ? 'words' : 'words unplaced'} aria-hidden="true">${beside}${view.real.text}</span>`;
  }

  /** What a gesture of its own does, in words; a point does not dim, so holding a lamp only opens its window. */
  private helpOf(ctx: UiContext): string {
    if (!(this.press instanceof TilePress) || this.editing) return '';
    const { gestures } = this.press;
    return [tapText(gestures.tap, ctx.t), gestures.own ? gestureHelp({ ...gestures, dims: false }, ctx.t) : ''].filter(Boolean).join('. ');
  }

  protected override render() {
    const { ctx, view, press, editing, look } = { ctx: this.ctx, view: this.view, press: this.press, editing: this.editing, look: this.view && this.look };
    if (!ctx || !view || !this.fit) return nothing;
    const { t } = ctx;
    const help = this.helpOf(ctx);
    const own = press instanceof TilePress ? press : null;
    const switches = own !== null && !editing && this.tile!.tap === 'toggle' && own.gestures.tap.do === 'default';
    const idle = !editing && (press === null || (press instanceof FlowPress && !press.canStart));
    const moves = !this.quiet && !ctx.box?.calm;
    const tab = this.stop ? nothing : '-1';
    // of a shape that takes the colour that beats itself; in an alarm it is empty
    const ring = view.pulse && (!view.area || view.tone === 'alarm');
    return html`<div class=${`box${this.side}`}>${ring ? html`<span class=${moves ? 'pulse moves' : 'pulse'} aria-hidden="true"></span>` : nothing}
        <button class=${own?.waits ? 'touch waiting' : 'touch'} type="button" tabindex=${tab} aria-label=${editing ? t('edit.tile.open', { name: view.name }) : [view.said, this.own].filter(Boolean).join(', ')} aria-pressed=${switches ? String(this.tile!.state === 'on') : nothing}
          aria-disabled=${idle ? 'true' : nothing} aria-describedby=${help ? 'gestures' : nothing} @click=${this.onTap} @keydown=${this.onKey}><span class="seen">${this.renderFace(view, ctx)}${
      view.tone === 'warn' ? html`<span class="sign-of-attention"><mh-icon name="warning" .set=${signSet('warning')} filled></mh-icon></span>` : nothing}${
      look === 'alarm' && view.real && !this.word ? html`<span class="beside">${this.renderReal(view.real.icon)}</span>` : nothing}</span></button>${own && !editing ? html`<button class="more" type="button" tabindex=${tab} aria-label=${t('tile.more', { name: view.name })} aria-haspopup=${own.gestures.own ? 'menu' : nothing}
          @pointerdown=${(event: Event) => event.stopPropagation()} @click=${(event: Event) => { event.stopPropagation(); own.more(); }}><mh-icon name="more_vert"></mh-icon></button>` : nothing}</div>${
      this.renderWords(view, ctx)}${help ? html`<span id="gestures" hidden>${help}</span>` : nothing}`;
  }
}

/** What a tap on the name of a room does, and on its floor where that was chosen. The room itself opens as it does from the page with the rooms. */
export function openRoom({ tap }: Pick<RoomView, 'tap'>, ctx: UiContext): void {
  const zoneId = tap.do === 'board' ? roomOfBoard(tap.boardId) : null;
  if (zoneId !== null && ctx.popups?.rooms?.() === true) ctx.popups.open({ zoneId });
  else if (tap.do === 'board') ctx.widgets?.openBoard(tap.boardId);
  else if (tap.do === 'popup') ctx.popups?.open(tap.target);
}

/**
 * The name of a room as a button over the letters that the drawing has, or stairs or a door with their name below them.
 * Stairs and doors report `plan-floor` { id } for the floor that they lead to.
 */
export class MhPlanPlace extends LitElement {
  static override properties = {
    view: { attribute: false },
    ctx: { attribute: false },
    fit: { attribute: false },
    sight: { attribute: false },
    place: { attribute: false },
    editing: { type: Boolean },
    stop: { type: Boolean },
  };

  declare view: RoomView | WayView | null;
  declare ctx: UiContext | null;
  declare fit: Fit | null;
  declare sight: Sight;
  /** Where its name is; null: there is no room for it. */
  declare place: Rect | null;
  declare editing: boolean;
  declare stop: boolean;

  constructor() {
    super();
    this.view = null;
    this.ctx = null;
    this.fit = null;
    this.sight = WHOLE;
    this.place = null;
    this.editing = false;
    this.stop = true;
  }

  static override styles = [sharedStyles, placeStyles, css`
    .box { width: var(--_wide, auto); height: var(--_high, auto); }
    .room { border-radius: var(--shape-sm); }
    .room:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    /* for who hears it, and for the keyboard: a finger in the middle of a room is not meant for its name */
    .unplaced .touch { pointer-events: none; }
    .room:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .way:hover .face { background: color-mix(in srgb, currentColor var(--state-hover), var(--plan-pill-bg)); }
    .name { padding: 0 var(--space-6); border-radius: var(--shape-sm); background: var(--plan-plate); color: var(--c-on-surface); font-size: var(--plan-name-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
  `];

  override focus(options?: FocusOptions): void { this.renderRoot?.querySelector<HTMLElement>('.touch')?.focus(options); }

  /** How stairs or a door stand on the screen, as a point does, with how large the name is; null for a room, whose name is in the drawing. */
  stands(): { touch: Rect; foot: number; label: Size } | null {
    const [box, face, name] = ['.box', '.face', '.name'].map((selector) => this.renderRoot?.querySelector<HTMLElement>(selector));
    if (!this.view || !this.fit || !box || !face || !name) return null;
    const [at, touched] = [toScreen([this.view.x, this.view.y], this.fit, this.sight), sizeOf(box)];
    return { touch: { x: at.x - touched.w / 2, y: at.y - touched.h / 2, ...touched }, foot: sizeOf(face).h / 2, label: sizeOf(name) };
  }

  protected override updated(): void {
    const { view, fit, place } = this;
    if (!view || !fit) return;
    const [middle, way] = [toScreen([view.x, view.y], fit, this.sight), 'to' in view];
    const at = place && !way ? middleOf(place) : middle;
    put(this, { '--_x': at.x, '--_y': at.y });
    if (way) put(this.renderRoot.querySelector<HTMLElement>('.name'), apart(place, at));
    else put(this.renderRoot.querySelector<HTMLElement>('.box'), { '--_wide': place && place.w, '--_high': place && place.h });
  }

  protected override render() {
    const { ctx, view, place } = this;
    if (!ctx || !view || !this.fit) return nothing;
    const tab = this.stop ? nothing : '-1';
    if ('to' in view) {
      return html`<div class="box"><button class="touch way" type="button" tabindex=${tab} aria-label=${view.said}
          @click=${() => { this.dispatchEvent(new CustomEvent('plan-floor', { detail: { id: view.to }, bubbles: true, composed: true })); }}><span class="face sign"><mh-icon name=${view.icon}></mh-icon></span></button></div>
        <span class=${place ? 'name' : 'name unplaced'} aria-hidden="true">${view.name}</span>`;
    }
    if (view.tap.do === 'nothing' || this.editing) return html`<span class="unseen">${view.said}</span>`;
    return html`<div class=${place ? 'box' : 'box unplaced'}><button class="touch room" type="button" tabindex=${tab} aria-label=${view.said} @click=${() => { openRoom(view, ctx); }}></button></div>`;
  }
}

customElements.define('mh-plan-point', MhPlanPoint);
customElements.define('mh-plan-place', MhPlanPlace);
declare global {
  interface HTMLElementTagNameMap { 'mh-plan-point': MhPlanPoint; 'mh-plan-place': MhPlanPlace }
}
