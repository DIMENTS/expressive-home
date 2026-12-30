import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import type { CapabilityValue } from '../../homey/types';
import type { Mode } from '../../theme/types';
import { shownValues } from '../../widgets/chart';
import { chosenOf } from '../../widgets/chosen';
import { type HostState, type PointAsk, type ProofEars, type WidgetHost, type WidgetHouse } from '../../widgets/host';
import { permissionsOf } from '../../widgets/permissions';
import type { StoreClient } from '../../widgets/stores';
import { widgetText, type WidgetFile } from '../../widgets/widget-file';
import type { UiContext } from '../app/context';
import { setInert } from '../inert';
import type { WidgetInsets } from '../model/full-view';
import { createWidgetFiles, type WidgetFiles } from '../model/widget-files';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/button';
import { guardFrame, isShut } from '../parts/frame-guard';
import '../parts/icon';
import { starting, STARTING_KEY } from './starting';
import { FRAME_PAGE, startWidgetFrame, watchSight, type WidgetFrame } from './widget-frame';

export { FRAME_PAGE, starting, STARTING_KEY };

/** One that fills the screen goes on for this long under the rest screen, where nobody sees it: also one that does not listen would work all night. */
export const FREEZE_AFTER_MS = 30_000;
/** One that fills the screen and has nothing to show for this long says that it is starting. */
const SLOW_MS = 1500;

/** How it goes with the widget on its tile. */
export type OwnState = HostState | 'crashed' | 'safe' | 'held' | 'took' | 'frozen';
/** The widget is tried out where it is made: what hears it, how it goes, and light or dark of its own instead of that of the dashboard. */
export interface OwnTrial extends ProofEars { mode: Mode; state(state: OwnState): void }

/** What there is to read around an own widget, from what every tile gets. The host looks at what the widget may have of it. */
function houseOf(ctx: UiContext, files: WidgetFiles): WidgetHouse {
  const { widgets, history } = ctx;
  const no = <Reason extends 'none' | 'unavailable'>(reason: Reason) => ({ ok: false, reason }) as const;
  return {
    snapshot: () => ctx.store.getSnapshot(),
    async history(ref, period) {
      const logs = history?.listed ? await history.listed() : await history?.sources() ?? null;
      if (!history || logs === null) return no('unavailable');
      const [value] = shownValues([ref], (id) => ctx.store.getDevice(id), logs, 1, ctx.t);
      const series = value?.source ? await history.series(value.source, period) : null;
      if (!value || !series) return no('none');
      const { start, end, step, points } = series;
      return { ok: true, value: { unit: value.cap.units, start, end, step, points } };
    },
    ...(widgets?.weather ? { weather: widgets.weather } : {}),
    ...(widgets?.energy ? { energy: widgets.energy } : {}),
    openBoard: (id) => widgets?.openBoard(id),
    asset: files.asset,
  };
}

/**
 * An own widget on its tile: its page in a sandboxed frame, run by a host that holds every permission. While editing a
 * surface lies over the frame, so a tap opens the menu of the tile and never reaches the widget.
 */
export class MhOwnWidget extends LitElement {
  static override properties = {
    spec: { attribute: false },
    ctx: { attribute: false },
    widget: { attribute: false },
    editing: { type: Boolean },
    fill: { type: Boolean, reflect: true },
    cols: { attribute: false },
    rows: { attribute: false },
    panel: { attribute: false },
    full: { type: Boolean, reflect: true },
    insets: { attribute: false },
    proof: { attribute: false },
    coverLabel: { attribute: false },
    slow: { state: true },
    state: { state: true },
    attempt: { state: true },
  };

  declare spec: WidgetTileSpec;
  declare ctx: UiContext;
  declare widget: WidgetFile;
  declare editing: boolean;
  /** Fills the available height in multi-row tiles and panel view, overriding sized height and max-height. */
  declare fill: boolean;
  /** The columns and rows the tile was given, and whether it is a whole panel. */
  declare cols: number;
  declare rows: number;
  declare panel: boolean;
  /** It fills the whole screen: there is nothing of a tile around it, and it goes while the rest screen lies over it. */
  declare full: boolean;
  /** The room it has to leave for what the dashboard draws over it; null for a usual tile. */
  declare insets: WidgetInsets | null;
  /** It is tried out; null on a dashboard. Another one with other colours goes to the frame that is there. */
  declare proof: OwnTrial | null;
  /** What the cover says while editing, when the tile says it: while sizing, what a tap does. */
  declare coverLabel: string | null;
  declare state: OwnState;
  /** Starting takes long enough to say so. */
  private declare slow: boolean;
  /** A new frame each time the button to try again is tapped. */
  declare attempt: number;
  private host: WidgetHost | null = null;
  private frame: HTMLIFrameElement | null = null;
  private stops: (() => void)[] = [];
  /** It was held when it was last started: widgets from somebody else do not start on this screen. */
  private held = false;
  /** Where the widget kept its things when it was last started; the app can be of another hub since. */
  private stores: StoreClient | null = null;
  /** The files it was given since it was last started. */
  private files: WidgetFiles | null = null;
  /** It is in the part of the page that can be seen. */
  private inSight = true;
  /** Leaves the count of the frames on the page. */
  private counted: (() => void) | null = null;
  /** Until it goes, under the rest screen. */
  private freezing: number | null = null;

  constructor() {
    super();
    this.editing = false;
    this.fill = false;
    this.cols = 1;
    this.rows = 1;
    this.panel = false;
    this.full = false;
    this.insets = null;
    this.proof = null;
    this.coverLabel = null;
    this.slow = false;
    this.state = 'loading';
    this.attempt = 0;
  }

  static override styles = [sharedStyles, css`
    :host { display: block; position: relative; height: 100%; min-height: var(--tile-height); }
    iframe { display: block; width: 100%; height: 100%; min-height: var(--tile-height); max-height: var(--widget-max-height); border: 0; background: transparent; color-scheme: light dark; }
    :host([sized]) iframe { height: var(--widget-height); }
    :host([fill]) .slot { height: 100%; }
    :host([fill]) iframe, :host([fill][sized]) iframe { max-height: none; height: 100%; }
    iframe.inert-by-hand { pointer-events: none; }
    .cover {
      all: unset; box-sizing: border-box; position: absolute; inset: 0; cursor: grab; border-radius: var(--tile-radius);
    }
    .cover:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
    .loading { opacity: 0; }
    /* over the whole screen there is no tile around these: they lie in the middle, on the ground of one */
    .starting { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .starting span { padding: var(--space-12) var(--space-20); border-radius: var(--tile-radius); background: var(--tile-bg); color: var(--tile-fg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); }
    :host([full]) .stuck { position: absolute; inset: 0; margin: auto; width: fit-content; height: fit-content; max-width: 100%; border-radius: var(--tile-radius); background: var(--tile-bg); color: var(--tile-fg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); }
    .stuck { display: flex; flex-direction: column; justify-content: space-between; gap: var(--space-10); padding: var(--tile-pad); min-height: var(--tile-height); }
    .stuck .msg { display: flex; align-items: center; gap: var(--space-10); }
    .stuck .icon { flex: none; width: var(--tile-icon-box); height: var(--tile-icon-box); display: grid; place-items: center; border-radius: var(--shape-full);
      background: var(--tile-icon-bg); color: var(--tile-icon-fg); --icon-size: var(--icon-l); }
    .stuck .name { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
    .stuck .why { display: block; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--tile-state-fg); font-weight: var(--weight-regular); }
  `];

  private isHeld(): boolean {
    return this.ctx.widgets?.held?.(this.widget.id) ?? false;
  }

  /** Where the widget keeps its things; null for one that keeps nothing. */
  private storesNow(): StoreClient | null {
    return permissionsOf(this.widget).has('storage') ? this.ctx.widgets?.stores ?? null : null;
  }

  private get name(): string {
    return this.spec.label ?? widgetText(this.widget.name, this.ctx.t.language);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.start();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.end();
  }

  protected override firstUpdated(): void {
    this.start();
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('full')) this.followRest();
    if (changed.has('state')) this.proof?.state(this.state);
    if (changed.has('proof') && changed.get('proof')) this.host?.theme();
    // one that is gone starts with all that is new when somebody is there
    const restart = this.state !== 'frozen' && ((changed.has('spec') && changed.get('spec') !== undefined && JSON.stringify(changed.get('spec')?.settings) !== JSON.stringify(this.spec.settings))
      || (changed.has('widget') && changed.get('widget') !== undefined && JSON.stringify(changed.get('widget')) !== JSON.stringify(this.widget)) || (changed.has('attempt') && changed.get('attempt') !== undefined)
      // the same file can have come in again, from somebody else
      || this.held !== this.isHeld() || this.stores !== this.storesNow() || (this.files?.changed() ?? false));
    if (restart) this.startAnew();
    else if (changed.has('ctx') && changed.get('ctx')?.files !== this.ctx.files) void this.lateFiles();
    if (this.frame) this.count();
    if (changed.has('editing')) this.shut();
    // the news of the one takes the other along
    if (changed.has('insets')) this.host?.insets(this.insets);
    if (changed.has('cols') || changed.has('rows') || changed.has('panel') || changed.has('full')) this.host?.place();
    const slot = this.renderRoot.querySelector('.slot');
    if (this.frame && slot && this.frame.parentElement !== slot) slot.append(this.frame);
  }

  /** What did not come when the widget asked for it can be here now: then it starts anew, to ask again. */
  private async lateFiles(): Promise<void> {
    const { files } = this;
    if (await files?.arrived() && this.files === files) this.restart();
  }

  /** Asks the frame what stands somewhere, in its own pixels: only while the widget is tried out. */
  point(ask: PointAsk): void {
    this.host?.point(ask);
  }

  /** Nobody can tap in the frame while editing, or while it may not have the focus. */
  private shut(): void {
    if (this.frame) setInert(this.frame, this.editing || isShut(this));
  }

  /** As on a page that just opened: what the widget asked for before is not for this one; version 1 keeps it until it asks again. */
  private startAnew(): void {
    if (this.widget.version === 2) {
      this.removeAttribute('sized');
      this.dispatchEvent(new CustomEvent('widget-anew', { bubbles: true, composed: true }));
    }
    this.start();
  }

  private end(): void {
    this.stopFreezing();
    for (const stop of this.stops.splice(0)) stop();
    this.host = null;
    this.frame = null;
    this.files = null;
  }

  private stopFreezing(): void {
    if (this.freezing !== null) window.clearTimeout(this.freezing);
    this.freezing = null;
  }

  /** One that fills the screen goes when the rest screen has been over it for a while, and comes back with whoever is there. A usual tile keeps its frame. */
  private followRest(): void {
    if (!this.full || this.ctx.widgets?.resting?.() !== true) {
      this.stopFreezing();
      if (this.state === 'frozen') this.startAnew();
    } else if (this.frame) this.freezing ??= window.setTimeout(() => this.freeze(), FREEZE_AFTER_MS);
  }

  /** Nothing of it is left; it still hears when somebody is there again. */
  private freeze(): void {
    this.end();
    this.state = 'frozen';
    const stopResting = this.ctx.widgets?.onResting?.(() => this.followRest());
    if (stopResting) this.stops.push(stopResting);
  }

  /** Its frame is one of those on the page; who counts them can come after it. */
  private count(): void {
    this.counted ??= this.ctx.widgets?.pool?.ordinary() ?? null;
  }

  /** A new frame and a new host; a widget that was starting when the page went waits for the button to try again. */
  private start(): void {
    this.end();
    if (!this.isConnected || !this.widget) return;
    this.held = this.isHeld();
    this.stores = this.storesNow();
    if (this.ctx.widgets?.safe?.()) { this.state = 'safe'; return; }
    if (this.held) { this.state = 'held'; return; }
    if (this.attempt === 0 && starting.left(this.spec.id)) { this.state = 'crashed'; return; }
    this.state = 'loading';
    this.slow = false;
    if (this.full) {
      const slow = window.setTimeout(() => { this.slow = true; }, SLOW_MS);
      this.stops.push(() => window.clearTimeout(slow));
    }
    const { ctx, spec } = this;
    this.inSight = true;
    this.files = createWidgetFiles(ctx);
    const chosen = this.stores ? chosenOf(this.widget, spec, null).store : null;
    this.count();
    this.stops.push(() => { this.counted?.(); this.counted = null; });
    const run: WidgetFrame = startWidgetFrame({
      element: this, ctx, widget: this.widget, spec, mode: () => this.proof?.mode,
      mark: { set: () => starting.add(spec.id), clear: () => starting.remove(spec.id) },
      seen: () => this.inSight, onRest: () => this.followRest(),
      place: (size) => ({ cols: this.cols, rows: this.rows, panel: this.panel, full: this.full, ...size }),
      onState: (state) => {
        // a host of an earlier frame says nothing about this one
        if (this.host !== run.host) return;
        this.state = state;
        if (state !== 'stuck' && state !== 'left') return;
        if (this.frame === run.frame) this.frame = null;
        this.counted?.();
      },
      can: {
        canControl: () => ctx.status().canControl,
        setCapability: (deviceId, capabilityId, value) => ctx.actions.setCapability(deviceId, capabilityId, value),
        guard: (deviceId, capabilityId, value) => ctx.actions.guard(deviceId, capabilityId, value),
        ask: (deviceId, capabilityId, value: CapabilityValue, widgetName) => ctx.widgets?.ask?.(deviceId, capabilityId, value, widgetName) ?? Promise.resolve(false),
        startFlow: async (flowId) => {
          const flow = ctx.store.getSnapshot()?.flows.find((f) => f.id === flowId);
          return flow ? ctx.actions.startFlow(flow.id, flow.kind) : false;
        },
        openDevice: (deviceId) => ctx.actions.openDevice(deviceId),
        focused: () => this.shadowRoot?.activeElement === run.frame,
        // the browser counts a tap in a frame for the page around it too; one of before does not say
        busy: () => (navigator as Partial<Navigator>).userActivation?.isActive,
        onHeight: (px) => {
          this.style.setProperty('--widget-height', `${Math.max(0, Math.round(px))}px`);
          this.toggleAttribute('sized', true); this.dispatchEvent(new CustomEvent('widget-height', { detail: { px }, bubbles: true, composed: true }));
        },
        onInput: () => ctx.widgets?.used?.(),
        onLeave: () => this.dispatchEvent(new CustomEvent('widget-leave', { bubbles: true, composed: true })),
        house: houseOf(ctx, this.files),
        ...(this.stores && chosen !== null ? { store: this.stores.open(spec.widget, chosen) } : {}),
        insets: () => this.insets,
        ...(this.proof ? { proof: this.proof } : {}),
      },
    });
    const { frame, host } = run;
    frame.title = this.name;
    [this.frame, this.host] = [frame, host];
    this.stops.push(run.stop, guardFrame(this, frame, { follow: () => this.shut(), stop: () => { this.end(); this.state = 'took'; } }));
    this.shut();
    this.stops.push(this.followDevices(host, ctx), watchSight(this, (inSight) => { this.inSight = inSight; host.visible(); }));
    this.followRest();
    this.requestUpdate();
  }

  /**
   * Tells the host of every change of the devices of the widget; returns how to stop. Those of a widget of version 2 change
   * with the house: what comes into its room is followed from then on, and what leaves it no longer.
   */
  private followDevices(host: WidgetHost, ctx: UiContext): () => void {
    const followed = new Map<string, () => void>();
    const follow = (): void => {
      const ids = new Set(host.chosen.devices);
      for (const [id, stop] of followed) if (!ids.has(id)) { stop(); followed.delete(id); }
      for (const id of ids) {
        if (!followed.has(id)) followed.set(id, ctx.store.subscribeDevice(id, () => { const device = ctx.store.getDevice(id); if (device) host.device(device); }));
      }
    };
    follow();
    const stopHouse = this.widget.version === 2 ? ctx.store.subscribeStructure(() => {
      // the house can still be telling of a change while the widget goes
      if (this.host !== host) return;
      host.structure();
      follow();
    }) : null;
    return () => {
      stopHouse?.();
      for (const stop of followed.values()) stop();
      followed.clear();
    };
  }

  private restart(): void {
    starting.remove(this.spec.id);
    this.attempt += 1;
  }

  /** `again`: with the button to try again; `long`: the reason under the icon, as wide as the tile. */
  private renderStopped(icon: 'error' | 'shield', name: string, why: string, how: 'again' | 'long' | null = null) {
    const { t } = this.ctx;
    const reason = html`<span class="why">${why}</span>`;
    return html`<div class="stuck"><div class="msg"><span class="icon"><mh-icon name=${icon}></mh-icon></span>
      <span class="name">${name}${how === 'long' ? nothing : reason}</span></div>
      ${how === 'long' ? reason : nothing}${how === 'again' && !this.editing ? html`<mh-button variant="tonal" @click=${() => this.restart()}><mh-icon name="refresh"></mh-icon>${t('widget.again')}</mh-button>` : nothing}</div>`;
  }

  override render() {
    const { t } = this.ctx;
    const cover = this.editing ? html`<button class="cover" aria-label=${this.coverLabel ?? t('edit.tile.open', { name: this.name })}
      @click=${() => this.dispatchEvent(new CustomEvent('cover-tap', { bubbles: true, composed: true }))}></button>` : nothing;
    const { name } = this;
    if (this.state === 'safe') return html`${this.renderStopped('shield', name, t('widget.safe'))}${cover}`;
    // no button to try again: it would be held again
    if (this.state === 'held') return html`${this.renderStopped('shield', name, t('widget.held'), 'long')}${cover}`;
    if (this.state === 'crashed') return html`${this.renderStopped('error', t('widget.stuck', { name }), t('widget.crashed'), 'again')}${cover}`;
    if (this.state === 'stuck') return html`${this.renderStopped('error', t('widget.stuck', { name }), t('widget.stuckWhy'), 'again')}${cover}`;
    if (this.state === 'took') return html`${this.renderStopped('error', t('widget.left', { name }), t('widget.tookWhy'), 'again')}${cover}`;
    // no button to try again: it would only leave again
    if (this.state === 'left') return html`${this.renderStopped('error', t('widget.left', { name }), t('widget.leftWhy'))}${cover}`;
    const starts = this.slow && this.full && this.state === 'loading';
    return html`<div class="slot ${this.state === 'loading' ? 'loading' : ''}"></div>${starts ? html`<div class="starting" role="status"><span>${t('corner.starting', { name })}</span></div>` : nothing}${cover}`;
  }
}

if (!customElements.get('mh-own-widget')) customElements.define('mh-own-widget', MhOwnWidget);
