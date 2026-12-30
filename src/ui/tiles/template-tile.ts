import { css, html, nothing, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import { houseNet } from '../../dashboard/hero';
import type { DeviceTileSpec, FlowTileSpec } from '../../dashboard/types';
import type { Device } from '../../homey/types';
import type { Store } from '../../state/store';
import { drawFace, type DrawFacts, type DrawnFace } from '../../templates/draw';
import { faceSizeOf } from '../../templates/faces';
import type { PreparedTemplate } from '../../templates/types';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { signSet } from '../icons/sign-set';
import type { TileState, TileView } from '../model/tile-view';
import { WatchedPlay } from '../own-play';
import { TemplateControls } from './template-controls';
import type { MhTemplateFace } from './template-face';
import { templateControlStyles } from './template-styles';
import './template-face';
import '../parts/icon';

/** What a tile knows of itself when it is drawn; one that starts a flow has no device. `state`: by its device alone, whatever limits the owner set; `plain`: it takes no template now; `runs`: its icon may move. */
export interface TileFacts { ctx: UiContext; spec: DeviceTileSpec | FlowTileSpec; device: Device | undefined; view: TileView; state: TileState; wide: boolean; rows: number; editing: boolean; plain: boolean; runs: boolean }

/** What is drawn now, and what of the house it is made of. */
interface Drawing { face: DrawnFace; prepared: PreparedTemplate; sheet: CSSStyleSheet | null; follows: ReadonlySet<string> }

/** What went wrong and was told of already: once for each version of a template, however many tiles have it. */
const told = new WeakSet<object>();

/**
 * The template of a tile: which one it has now, what that draws, what can be set on it, and what it is drawn again for beside
 * its own device. Nothing of it is there on a plain tile. What goes wrong in it gives the plain tile until it is written anew.
 */
export class TemplateTile implements ReactiveController {
  private facts: TileFacts | null = null;
  private drawing: Drawing | null = null;
  private controls: TemplateControls | null = null;
  /** What could not be drawn here. */
  private readonly broken = new WeakSet<object>();
  /** The face whose motion is held while it is out of view. */
  private shown: MhTemplateFace | null = null;
  private followed: { store: Store; key: string } | null = null;
  private stops: (() => void)[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly host: ReactiveControllerHost & HTMLElement) {
    host.addController(this);
  }

  /** Whether a template draws the tile now. */
  get draws(): boolean {
    return this.drawing !== null;
  }

  /** Which version of which template that is; '' without one. */
  get key(): string {
    const prepared = this.drawing?.prepared;
    return prepared ? `${prepared.id}@${prepared.rev}` : '';
  }

  /** What it says besides the dashboard, for a screen reader; nothing while the tile is arranged. */
  get said(): string {
    return this.drawing && !this.facts!.editing ? this.drawing.face.said.trim() : '';
  }

  /** Works out what the tile is drawn with, before it is drawn. */
  prepare(facts: TileFacts): void {
    this.facts = facts;
    this.drawing = facts.plain ? null : this.work(facts);
    this.host.toggleAttribute('templated', this.draws);
    if (this.draws) this.dress();
  }

  /** The looks of what can be set on it: a tile without a template has nothing of them. */
  private dress(): void {
    const root = this.host.shadowRoot!;
    const looks = templateControlStyles.styleSheet!;
    if (!root.adoptedStyleSheets.includes(looks)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, looks];
  }

  private work({ ctx, spec, device, view, state, wide, rows, editing }: TileFacts): Drawing | null {
    const { templates, store, t } = ctx;
    if (!templates) return null;
    let from: object = templates;
    try {
      const chosen = templates.choose(spec, device);
      if (!chosen.prepared || this.broken.has(chosen.prepared)) return null;
      const { prepared, slots, house } = chosen;
      from = prepared;
      const { route, canControl } = ctx.status();
      const snapshot = store.getSnapshot();
      const net = prepared.needs.net && snapshot ? houseNet(snapshot, t.locale) : null;
      const facts: DrawFacts = {
        spec, ...(device ? { device } : {}), view: { ...view, state }, slots, now: new Date(), t, snapshot, net, getDevice: (id) => store.getDevice(id),
        canControl: canControl && route !== null, editing, house,
      };
      const face = drawFace(prepared, faceSizeOf({ size: wide ? 'wide' : 'single', cols: undefined, rows }), facts);
      if (!face) return null;
      const given = prepared.needs.slots.flatMap((name) => slots[name]?.deviceId ?? []);
      return { face, prepared, sheet: templates.sheet(prepared), follows: new Set([...given, ...(net ? [net.solar.deviceId, net.consumption.deviceId] : [])]) };
    } catch (error) {
      this.fail(from, error);
      return null;
    }
  }

  private fail(what: object, error: unknown): void {
    this.broken.add(what);
    if (told.has(what)) return;
    told.add(what);
    console.error(error);
  }

  // ----- what is drawn of it -----

  /** What the template draws. */
  renderFace(): TemplateResult {
    const { face, sheet } = this.drawing!;
    const { state, runs, view } = this.facts!;
    return html`<mh-template-face .drawn=${face} .sheet=${sheet} .on=${state === 'on'} .living=${runs ? view.icon : null} .media=${this.facts}></mh-template-face>`;
  }

  /** What can be set on it, over the places the template has for that. `parts`: the names a slider hands up. */
  renderControls(parts: string | typeof nothing): TemplateResult | typeof nothing {
    const { ctx, spec, view, state, editing } = this.facts!;
    if (spec.kind === 'flow') return nothing;
    this.controls ??= new TemplateControls(this.host, () => this.host.shadowRoot!.querySelector('.layer > .foot'));
    const { face, prepared } = this.drawing!;
    try {
      return this.controls.render({ ctx, spec, view: { ...view, state }, drawn: face, editing, parts });
    } catch (error) {
      this.fail(prepared, error);
      return nothing;
    }
  }

  /**
   * What the dashboard says itself, at the bottom of the tile: the real state, that it does not answer, and what asks for
   * attention, each in words. `room`: the same once more, unseen, so that as much is kept free under what the template draws.
   */
  renderFoot(all: { why: string; icon: IconName | null; text: string } | null, room = false): TemplateResult | typeof nothing {
    const { ctx, view: { limit, warn } } = this.facts!;
    const said = all?.why === 'real' || all?.why === 'away' || all?.why === 'problem' ? all : null;
    if (!said && !limit && !warn) return nothing;
    const why = limit ? html`<span class="why"><mh-icon name="warning" .set=${'material'}></mh-icon><span class="words">${limit.text}</span></span>` : nothing;
    const battery = warn ? html`<mh-icon class="warn" name="battery_alert" filled></mh-icon>` : nothing;
    return html`<div class=${room ? 'foot room' : 'foot'} aria-hidden="true">${said
      ? html`<span class=${said.why === 'real' ? 'pill strip' : said.why === 'problem' ? 'pill mark attention' : 'pill mark'}><span class="why">${said.icon ? html`<mh-icon name=${said.icon} .set=${signSet(said.icon)}></mh-icon>` : nothing}<span class="words">${said.text}</span>${battery}</span>${why}</span>`
      : html`${limit ? html`<span class="pill mark attention">${why}</span>` : nothing}${warn ? html`<span class="pill mark attention"><span class="why"><mh-icon name="battery_alert" filled></mh-icon><span class="words">${ctx.t('tile.lowBattery')}</span></span></span>` : nothing}`}</div>`;
  }

  // ----- what it is drawn again for -----

  hostConnected(): void {
    // what changed while it was off the page was not heard
    if (this.draws) this.host.requestUpdate();
  }

  hostUpdated(): void {
    const { drawing } = this;
    const shown = drawing ? this.host.shadowRoot!.querySelector('mh-template-face') : null;
    if (drawing && shown) {
      // what goes wrong on the page itself is only known when that is drawn
      shown.updateComplete.catch((error: unknown) => {
        this.fail(drawing.prepared, error);
        this.host.requestUpdate();
      });
      if (shown !== this.shown) new WatchedPlay(shown, () => true);
    }
    // it went wrong while the tile was drawn
    if (drawing && this.broken.has(drawing.prepared)) this.host.requestUpdate();
    this.shown = shown;
    this.follow();
  }

  hostDisconnected(): void {
    this.stop();
  }

  private stop(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.followed = null;
  }

  /** The devices it was given and the clock; its own device the tile hears of itself, as it does of a device that comes or goes. */
  private follow(): void {
    const { drawing, facts, host } = this;
    if (!drawing || !facts || !host.isConnected) {
      this.stop();
      return;
    }
    const { ctx: { store }, spec } = facts;
    const { follows, prepared: { needs: { clock } } } = drawing;
    const key = [clock, ...follows].join('\n');
    if (this.followed?.store === store && this.followed.key === key) return;
    this.stop();
    this.followed = { store, key };
    this.stops = [...follows].filter((id) => spec.kind === 'flow' || id !== spec.deviceId).map((id) => store.subscribeDevice(id, () => host.requestUpdate()));
    if (clock) this.tick();
  }

  /** Draws again on the next whole minute, and each one after it. */
  private tick(): void {
    this.timer = setTimeout(() => {
      this.tick();
      this.host.requestUpdate();
    }, 60_000 - (Date.now() % 60_000));
  }
}

/**
 * A tile with a template: what that draws gives the tile its height, from that of its rows up to one tile more; what is higher
 * is cut off. In a row of higher ones it is as high as those. Over it lies the same as on any tile whose inside is drawn by
 * somebody else, and at the bottom what the dashboard says itself, for which there is room under what the template draws.
 * What is said for a kind of tile is about its own drawing, so this goes before it.
 */
export const templateTileStyles = css`
  :host([templated]) { --_rows: 1; --_high: calc(var(--tile-height) * var(--_rows) + var(--tile-gap) * (var(--_rows) - 1)); min-height: var(--_high); }
  :host([templated][data-rows="2"]) { --_rows: 2; }
  :host([templated][data-rows="3"]) { --_rows: 3; }
  :host([templated][panel]) { min-height: 0; }
  /*
   * However round the tile is, what the dashboard says itself and what is touched or set on it are whole: only what the template
   * draws is cut off to its corners. So that has all of the tile to itself, and keeps the space around it within that.
   */
  :host([templated][density]) .tile.templated {
    display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); align-items: stretch; padding: 0 !important; overflow: visible; contain: none;
  }
  :host([templated]:not([panel])) .tile.templated { min-height: 100%; max-height: calc(var(--_high) + var(--tile-height)); }
  :host([templated]) .tile.templated > .inside {
    z-index: var(--layer-box-inside); display: grid; grid-template: 1fr / minmax(0, 1fr); gap: var(--space-8); min-width: 0; pointer-events: none;
    box-sizing: border-box; padding: var(--tile-pad); border-radius: inherit; overflow: clip; contain: paint;
  }
  /* in a row nothing runs under the button or the grip beside it */
  :host([templated][gestures]:is([density="compact"], [density="phone"]:not([wide]))) .tile.templated > .inside { padding-right: var(--tile-more-room); }
  :host([templated][editing][density="compact"]) .tile.templated > .inside { padding-right: calc(var(--icon-m) + var(--space-16)); }
  /* a tank in a row shows how full it is in its ground: here the template says that, or nobody does */
  :host([templated]) .tank.templated { background: var(--_bg); }
  :host([templated]) .tank.templated:hover { background: color-mix(in srgb, var(--_fg) var(--state-hover), var(--_bg)); }

  .templated > .layer { box-sizing: border-box; display: flex; align-items: flex-end; padding: var(--tile-pad); }
  .templated .foot { display: flex; flex-wrap: wrap; align-self: end; gap: var(--space-4); min-width: 0; }
  .templated .foot > .pill { flex-wrap: wrap; min-width: 0; }
  .templated .foot .why { display: flex; align-items: center; gap: var(--box-state-gap); min-width: 0; }
  .templated .foot mh-icon { flex: none; --icon-size: var(--box-state-icon); }
  /* the whole of it, on as many lines as that takes */
  .templated .foot .words { overflow: visible; white-space: normal; overflow-wrap: anywhere; }

  /* the button of the window and the grip have a corner of their own in every size, where what the template draws may run under them */
  :host([templated]) .tile.templated > .more.hit { top: var(--space-6); right: var(--space-6); transform: none; background: var(--_bg); }
  :host([templated]) .tile.templated > .more.hit:hover { background: color-mix(in srgb, currentColor var(--state-pressed), var(--_bg)); }
  :host([templated][gestures]) .tile.templated > .more.hit { top: 0; right: 0; }
  /* under the veil of a device that does not answer nothing is as clear as that button */
  :host([templated][state="unavailable"]) .tile.templated > .more.hit:not(:hover) { background: none; }
  .tile.templated > .grip { border-radius: var(--shape-full); background: var(--_bg); }
`;
