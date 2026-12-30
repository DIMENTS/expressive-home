import { LitElement, css, type PropertyValues } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import type { FramePool, PoolSeat } from '../../widgets/frame-pool';
import type { HostState, PointAsk } from '../../widgets/host';
import type { TileNews } from '../../widgets/tile-news';
import type { WidgetFile } from '../../widgets/widget-file';
import type { UiContext } from '../app/context';
import { setInert } from '../inert';
import type { OwnTrial } from './own-widget';
import { FACE_MARK, starting } from './starting';
import { startWidgetFrame, type WidgetFrame } from './widget-frame';

/** Whether what a widget draws can be shown now. */
export interface TileWidgetReady { ready: boolean }

/** How many tiles of each widget start now. */
const now = new Map<string, number>();
/** The mark is of the widget: its other tiles would hang the page just the same. */
const markOf = (id: string): string => `${FACE_MARK}${id}`;

function markStart(id: string): { set(): void; clear(): void } {
  const count = (by: number): number => {
    const next = (now.get(id) ?? 0) + by;
    if (next > 0) now.set(id, next); else now.delete(id);
    return next;
  };
  return {
    set() { count(1); starting.add(markOf(id)); },
    clear() { if (count(-1) <= 0) starting.remove(markOf(id)); },
  };
}

/** One that hung a page is off at once, for a page that hangs again tells nobody anything; the mark stays until somebody asks for it once more. */
function tellHung(id: string, seat: PoolSeat, pool: FramePool): void {
  if (!starting.left(markOf(id))) return;
  while (!pool.off(id)) seat.failed();
}

/** One for all of them: they hear in the order in which they stand, so the first ones on the page are the first with a frame. */
let sight: IntersectionObserver | null = null;
const watched = new Map<Element, (inSight: boolean) => void>();

/** Hears whether an element is in the part of the page that can be seen, where a browser can tell; returns how to stop. */
function watchSight(element: Element, told: (inSight: boolean) => void): () => void {
  if (typeof IntersectionObserver !== 'function') return () => {};
  sight ??= new IntersectionObserver((entries) => { for (const { target, isIntersecting } of entries) watched.get(target)?.(isIntersecting); });
  watched.set(element, told);
  sight.observe(element);
  return () => {
    if (!watched.delete(element)) return;
    sight?.unobserve(element);
    if (watched.size > 0) return;
    sight?.disconnect();
    sight = null;
  };
}

/**
 * The frame of a widget that draws a tile, and nothing else. The page hands out the places for such frames: it begins and goes
 * when that says so. Nobody can reach it, and it says with `tile-widget-ready` whether what it draws can be shown.
 */
export class MhTileWidget extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    widget: { attribute: false },
    news: { attribute: false },
    tileId: { attribute: false },
    of: { attribute: false },
  };

  declare ctx: UiContext;
  declare widget: WidgetFile;
  /** What the widget hears of its tile; null while the dashboard draws that itself. */
  declare news: TileNews | null;
  /** The id of that tile. */
  declare tileId: string;
  /** Of what that tile is now: another device or flow is a new frame. */
  declare of: string;
  private seat: PoolSeat | null = null;
  private pool: FramePool | undefined;
  private run: WidgetFrame | null = null;
  private stopSight: (() => void) | null = null;
  private inSight = false;
  private picture = 0;
  /** What was said last. */
  private ready = false;

  constructor() {
    super();
    this.news = null;
    this.tileId = '';
    this.of = '';
  }

  static override styles = css`
    :host { display: block; pointer-events: none; }
    iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; color-scheme: light dark; pointer-events: none; }
  `;

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.join();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.leave();
  }

  protected override updated(changed: PropertyValues<this>): void {
    const before = changed.get('widget');
    const moved = changed.has('of') && changed.get('of') !== undefined;
    if (!this.seat || moved || this.pool !== this.ctx.widgets?.pool || (before && JSON.stringify(before) !== JSON.stringify(this.widget))) this.join();
    const { trial } = this.ctx.widgets ?? {};
    if (trial && changed.has('ctx') && changed.get('ctx') && trial !== changed.get('ctx')!.widgets?.trial) this.run?.host.theme();
    if (!changed.has('news')) return;
    this.look();
    this.run?.host.tile();
    // the values of a slider are others on a tile that is on
    if (changed.get('news')?.state !== this.news?.state) this.run?.recolour();
  }

  private join(): void {
    this.leave();
    this.pool = this.ctx.widgets?.pool;
    if (!this.isConnected || !this.pool) return;
    this.seat = this.pool.join(this.widget.id, { start: () => this.start(), stop: () => this.end() });
    // where it is tried out, that is asked before it is drawn
    if (!this.ctx.widgets?.trial) tellHung(this.widget.id, this.seat, this.pool);
    this.inSight = typeof IntersectionObserver !== 'function';
    this.stopSight = watchSight(this, (inSight) => {
      this.inSight = inSight;
      this.look();
      this.run?.host.visible();
    });
    this.look();
  }

  private leave(): void {
    this.stopSight?.();
    this.stopSight = null;
    this.end();
    const { seat } = this;
    this.seat = null;
    seat?.drop();
  }

  /** One that runs stays while the dashboard draws the tile itself; one that does not run has nothing to begin for then. */
  private look(): void {
    this.seat?.seen(this.inSight && (this.run !== null || this.news !== null));
  }

  private start(): void {
    const { ctx, widget, tileId } = this;
    const spec: WidgetTileSpec = { kind: 'widget', id: tileId, size: 'single', widget: `own:${widget.id}`, settings: {} };
    const trial = (): OwnTrial | undefined => this.ctx.widgets?.trial;
    const run: WidgetFrame = startWidgetFrame({
      element: this, ctx, widget, spec, mode: () => trial()?.mode,
      mark: trial() ? { set: () => starting.add(tileId), clear: () => starting.remove(tileId) } : markStart(widget.id), seen: () => this.inSight,
      onState: (state) => { if (this.run === run) this.went(state); },
      can: {
        tile: () => this.news,
        ...(trial() ? { proof: trial()! } : {}),
        // the host refuses all of this before it comes here
        canControl: () => false, setCapability: () => {}, guard: () => {}, ask: async () => false, startFlow: async () => false, openDevice: () => {},
        focused: () => false, onHeight: () => {}, onLeave: () => {},
      },
    });
    this.run = run;
    trial()?.state('loading');
    const { frame } = run;
    // also where a browser does not know what is inert
    for (const [name, value] of [['aria-hidden', 'true'], ['tabindex', '-1']] as const) frame.setAttribute(name, value);
    setInert(frame, true);
    this.renderRoot.append(frame);
  }

  /** Asks the frame what stands somewhere, in its own pixels: only while the widget is tried out. */
  point(ask: PointAsk): void {
    this.run?.host.point(ask);
  }

  private went(state: HostState): void {
    this.ctx.widgets?.trial?.state(state);
    if (state === 'ready') {
      this.seat?.ready();
      // what it drew is only there to see after that
      const { run } = this;
      this.picture = requestAnimationFrame(() => {
        this.picture = requestAnimationFrame(() => { if (this.run === run) this.say(true); });
      });
    } else if (state !== 'loading') {
      this.end();
      this.seat?.failed();
    }
  }

  private end(): void {
    cancelAnimationFrame(this.picture);
    const { run } = this;
    this.run = null;
    run?.stop();
    this.say(false);
  }

  private say(ready: boolean): void {
    if (ready === this.ready) return;
    this.ready = ready;
    this.dispatchEvent(new CustomEvent<TileWidgetReady>('tile-widget-ready', { detail: { ready } }));
  }
}

if (!customElements.get('mh-tile-widget')) customElements.define('mh-tile-widget', MhTileWidget);
