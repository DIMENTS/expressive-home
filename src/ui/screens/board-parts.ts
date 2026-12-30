import { css, html, nothing, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import type { Section, TileSpec } from '../../dashboard/types';
import { isButton } from '../../homey/buttons';
import type { Device } from '../../homey/types';
import type { MessageKey, Translate } from '../../i18n/index';
import type { PanelView } from '../../layout/board';
import { roomIdOf } from '../../rooms/zones';
import type { Style } from '../../theme/styles';
import type { Mode, ShownDensity } from '../../theme/types';
import { ownWidgetId } from '../../widgets/widget-ref';
import type { UiContext } from '../app/context';
import { fullView, insetsOf, sameInsets, type FullAsk, type FullMeasures, type WidgetInsets } from '../model/full-view';
import { countedTiles, countsSomething, sectionCount } from '../model/layout';
import { textReadsReal } from '../model/reads-real';
import { TILE_PARTS } from '../part-names';
import { titleCounts } from '../parts/filled-text';
import type { DimDetail } from '../tiles/light-tile';
import { createTile, tileTag } from '../tiles/registry';
import type { MhWidgetTile } from '../tiles/widget-tile';
import type { TileHost } from './section';
import '../parts/button';
import '../parts/dimmer';
import '../parts/empty-state';
import '../parts/icon';

// What a dashboard draws, on the page and in a pop-up.

/** How long a dimmer takes to shrink back to its tile (motion-effects). */
export const DIM_CLOSE_MS = 200;

/** Why flows in a section cannot be started; empty when they can. */
export function flowNote(tiles: readonly TileSpec[], ctx: UiContext): string {
  const { t, store } = ctx;
  const { canStartFlows, served } = ctx.status();
  const flows = tiles.flatMap((spec) => (spec.kind === 'flow' ? [spec.flowId] : []));
  const locked = !canStartFlows && flows.some((id) => !isButton(id));
  const off = flows.some((id) => isButton(id) && store.getSnapshot()?.flows.some((flow) => flow.id === id && !flow.startable));
  return [...(locked ? [t(!served ? 'flows.locked' : store.getSnapshot()?.flowAccess === 'refused' ? 'flows.refused' : 'flows.lockedServed')] : []), ...(off ? [t('flows.off')] : [])].join(' ');
}

/** The tiles that are shown now: not those hidden by their conditions, or that do not belong on this screen. */
export const shownTiles = (section: Section, ctx: UiContext): TileSpec[] => section.tiles.filter((spec) => ctx.smart?.tile(spec.id)?.hidden !== true);

/** The section as it stands on the page: one that does not belong on this screen has only its tiles in alarm there. */
export function sectionHere(section: Section, ctx: UiContext): Section {
  const only = ctx.smart?.sectionOnly(section.id) ?? null;
  return only === null ? section : { ...section, tiles: section.tiles.filter((spec) => only.has(spec.id)) };
}

/** Whether the title of a section says of something that it is locked, open or in alarm. */
export const titleReadsReal = (section: Section, ctx: UiContext): boolean =>
  textReadsReal(section.title, (id) => ctx.store.getDevice(id), countedTiles({ ...section, tiles: shownTiles(section, ctx) }));

/** Whether a section stands as one row: it is collapsed, and there is a window it can open in. */
export const asRow = (section: Section, ctx: UiContext): boolean => section.folded === true && ctx.popups !== undefined;

/** Everything in the room a section is of. */
function inRoom(section: Section, ctx: UiContext): Device[] {
  if (section.zone === undefined) return [];
  const snapshot = ctx.store.getSnapshot();
  return snapshot ? Object.keys(snapshot.devices).flatMap((id) => ctx.store.getDevice(id) ?? []).filter((device) => roomIdOf(device, snapshot) === section.zone) : [];
}

/** What the head of a section counts or measures now, of the tiles that are shown; empty when it says nothing. */
export const headCount = (section: Section, ctx: UiContext): string =>
  (section.counter === false ? '' : sectionCount({ ...section, tiles: shownTiles(section, ctx) }, (id) => ctx.store.getDevice(id), ctx.t, inRoom(section, ctx)));

/** The devices the head of a section says something of; those its title names are not among them. */
export function headDeviceIds(section: Section, ctx: UiContext): string[] {
  if (!titleCounts(section) && (section.counter === false || !countsSomething(section))) return [];
  return [...new Set([...section.tiles.flatMap((spec) => ('deviceId' in spec ? [spec.deviceId] : [])), ...inRoom(section, ctx).map((device) => device.id)])];
}

const live = new WeakMap<UiContext, UiContext>();

/**
 * What a window over the page gives what is in it: the cameras on the page stand still under it, those in it do not.
 * The same object as long as that of the page is the same, or everything it is given to is drawn anew.
 */
export function withLiveCamera(ctx: UiContext): UiContext {
  if (!ctx.camera) return ctx;
  const known = live.get(ctx);
  if (known) return known;
  const { still: _still, onStill: _onStill, ...camera } = ctx.camera;
  const above = { ...ctx, camera };
  live.set(ctx, above);
  return above;
}

/** Whether a panel is drawn over the whole screen now: by the file of the own widget on it, and what else is asked of it. */
export function fullPanel(panel: PanelView | null, ctx: UiContext, asked: Omit<FullAsk, 'panel' | 'widget'>): ReturnType<typeof fullView> {
  const id = panel?.tile?.kind === 'widget' ? ownWidgetId(panel.tile.widget) : null;
  const widget = id === null ? undefined : ctx.widgets?.own?.().find((one) => one.id === id);
  return fullView({ ...asked, panel, widget: widget ?? null });
}

/** The safe edges of the screen as the padding of a piece nobody sees: the frame of a widget cannot ask for them, so the page does. */
export const safeEdgeStyles = css`
  .safe-edges {
    position: fixed; visibility: hidden; pointer-events: none;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  }
`;
export const safeEdges = html`<div class="safe-edges" aria-hidden="true"></div>`;

/** What that piece measures; nothing while it is not there. */
export function measureSafeEdges(root: ParentNode | null): FullMeasures['safe'] {
  const piece = root?.querySelector('.safe-edges');
  const { paddingTop, paddingRight, paddingBottom, paddingLeft } = piece ? getComputedStyle(piece) : { paddingTop: '', paddingRight: '', paddingBottom: '', paddingLeft: '' };
  const [top, right, bottom, left] = [paddingTop, paddingRight, paddingBottom, paddingLeft].map((length) => Number.parseFloat(length) || 0) as [number, number, number, number];
  return { top, right, bottom, left };
}

/**
 * The room a widget leaves for what is drawn over it: measured each time its host is drawn, when the window gets another
 * size, and when `measure` is called. It is told only when it is another; null while there is nothing to `read`, and then
 * nobody listens to the window either.
 */
export class RoomToLeave implements ReactiveController {
  now: WidgetInsets | null = null;
  private readonly read: () => FullMeasures | null;
  private readonly tell: (insets: WidgetInsets | null) => void;
  /** What is not on the page has no measures. */
  private here = false;

  constructor(host: ReactiveControllerHost, read: () => FullMeasures | null, tell: (insets: WidgetInsets | null) => void) {
    this.read = read;
    this.tell = tell;
    host.addController(this);
  }

  hostConnected(): void {
    this.here = true;
    this.measure();
  }

  hostDisconnected(): void {
    this.here = false;
    window.removeEventListener('resize', this.measure);
  }

  hostUpdated(): void {
    this.measure();
  }

  readonly measure = (): void => {
    if (!this.here) return;
    const measures = this.read();
    if (measures) window.addEventListener('resize', this.measure);
    else window.removeEventListener('resize', this.measure);
    const next = measures && insetsOf(measures);
    if (sameInsets(next, this.now)) return;
    this.now = next;
    this.tell(next);
  };
}

/** Tells the tile of a widget whether it is over the whole screen, and the room it leaves there; any other tile knows of neither. */
export function setFull(tile: TileHost | undefined, full: boolean, insets: WidgetInsets | null): void {
  if (tile?.localName !== tileTag('widget')) return;
  const widget = tile as TileHost & Pick<MhWidgetTile, 'full' | 'insets'>;
  if (widget.full !== full) widget.full = full;
  if (widget.insets !== insets) widget.insets = insets;
}

/** Said in the place of a panel that is hidden now, or `elsewhere`: no condition brings back what does not belong on this screen. */
const awayNote = (t: Translate, elsewhere: boolean, back: MessageKey): TemplateResult =>
  html`<mh-empty-state icon="visibility_off" heading=${t(elsewhere ? 'screens.notHere' : 'panel.hiddenTitle')}>${t(elsewhere ? 'popup.empty' : back)}</mh-empty-state>`;

/** What a panel says while the section with its floor plan is hidden; null where that is there. */
export const planAway = ({ id }: Section, { smart, t }: UiContext): TemplateResult | null =>
  (smart?.sectionHidden(id) === true ? awayNote(t, smart.sectionElsewhere(id), 'panel.hiddenPlan') : null);

export interface PanelParts {
  panel: PanelView;
  ctx: UiContext;
  density: ShownDensity;
  /** Where its element is kept. */
  tiles: Map<string, TileHost>;
  /** The dashboards there are, for a widget that leads to one, where the widgets do not know them. */
  boards: readonly { id: string }[];
  editing: boolean;
  /** It was just put there. */
  fresh: boolean;
  /** Asks for something to put there; null where nobody can. */
  pick: (() => void) | null;
  /** It is over the whole screen. */
  full: boolean;
  /** The room it leaves for what is drawn over it; null for a usual panel. */
  insets: WidgetInsets | null;
  /** It goes on to the lower edge of the screen, in a window from below. */
  edge?: boolean;
}

/** The one tile of a panel, which fills the place it is in; without a tile to show, what there is to say instead. */
export function panelTile({ panel, ctx, density, tiles, boards, editing, fresh, pick, full, insets, edge }: PanelParts): TileHost | TemplateResult {
  const { t } = ctx;
  const spec = panel.tile;
  if (!spec && !panel.missing) {
    return html`<mh-empty-state icon="fit_width" heading=${t('panel.emptyTitle')}>${t('panel.emptyBody')}${pick ? html`<mh-button slot="actions" @click=${pick}><mh-icon name="add"></mh-icon>${t('panel.pick')}</mh-button>` : nothing}</mh-empty-state>`;
  }
  const ownId = spec?.kind === 'widget' ? ownWidgetId(spec.widget) : null;
  const known = typeof ctx.widgets?.boards === 'function' ? ctx.widgets.boards() : null;
  const widgetMissing = spec?.kind === 'widget' && (
    (spec.widget === 'board' && (known !== null || boards.length > 0)
      && !(known ?? boards).some((b) => b.id === (typeof spec.settings['board'] === 'string' ? spec.settings['board'] : '')))
    || (ownId !== null && typeof ctx.widgets?.own === 'function' && !ctx.widgets.own().some((w) => w.id === ownId))
  );
  if (panel.missing || !spec || widgetMissing) {
    return html`<mh-empty-state icon="error" heading=${t('panel.missingTitle')}>${t('panel.missingBody')}${pick ? html`<mh-button slot="actions" @click=${pick}><mh-icon name="swap_horiz"></mh-icon>${t('panel.replace')}</mh-button>` : nothing}</mh-empty-state>`;
  }
  const smart = ctx.smart?.tile(spec.id);
  if (!editing && smart?.hidden === true) return awayNote(t, smart.elsewhere, 'panel.hiddenBody');
  let tile = tiles.get(spec.id);
  if (!tile || tile.localName !== tileTag(spec.kind)) {
    tile = createTile(spec, ctx, density) as TileHost;
    tile.setAttribute('exportparts', TILE_PARTS);
    tiles.set(spec.id, tile);
  }
  if (tile.spec !== spec) tile.spec = spec;
  if (tile.ctx !== ctx) tile.ctx = ctx;
  if (tile.density !== density) tile.density = density;
  if (tile.editing !== editing) tile.editing = editing;
  if (tile.sizing) tile.sizing = false;
  if (!tile.panel) tile.panel = true;
  if (!tile.wide) tile.wide = true;
  if (!tile.alone) tile.alone = true;
  setFull(tile, full, insets);
  if (tile.localName === tileTag('widget')) (tile as TileHost & Pick<MhWidgetTile, 'edge'>).edge = edge === true;
  tile.dataset['tileId'] = spec.id;
  tile.removeAttribute('data-dragged');
  tile.toggleAttribute('data-fresh', fresh);
  return tile;
}

/**
 * The dimmer over everything: a lamp tile that is held grows out of its place. It stands outside the section or window
 * the tile is in, as that is the frame of what is fixed inside it.
 */
export class DimLayer implements ReactiveController {
  private readonly host: ReactiveControllerHost;
  private dim: (DimDetail & { closing: boolean }) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: ReactiveControllerHost) {
    this.host = host;
    host.addController(this);
  }

  /** The lamp tile that is held and dimmed. */
  get tileId(): string | null {
    return this.dim?.tileId ?? null;
  }

  hostDisconnected(): void {
    this.end();
  }

  readonly onDim = (event: CustomEvent<DimDetail>): void => {
    if (event.detail.phase !== 'start' && this.dim === null) return;
    this.stopTimer();
    const closing = event.detail.phase === 'end';
    this.set({ ...event.detail, closing });
    if (closing) this.timer = setTimeout(() => this.end(), DIM_CLOSE_MS);
  };

  end(): void {
    this.stopTimer();
    this.set(null);
  }

  private stopTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private set(dim: (DimDetail & { closing: boolean }) | null): void {
    if (dim === this.dim) return;
    this.dim = dim;
    this.host.requestUpdate();
  }

  /** `seed`: the own colour of the section the tile is in, or null for that of the dashboard. */
  render({ seed, mode, look }: { seed: string | null; mode: Mode; look: Style }): TemplateResult | typeof nothing {
    const { dim } = this;
    if (!dim) return nothing;
    return html`<mh-dimmer .box=${dim.box} .from=${dim.from} .level=${dim.level} .percent=${dim.percent} name=${dim.name} icon=${dim.icon} .seed=${seed} mode=${mode} .look=${look} ?closing=${dim.closing}></mh-dimmer>`;
  }
}
