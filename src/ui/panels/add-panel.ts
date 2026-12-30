import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { tilesFor } from '../../dashboard/classify';
import type { TileSpec, WidgetSettingValue } from '../../dashboard/types';
import { widgetRight } from '../../homey/permissions';
import type { HomeySnapshot } from '../../homey/types';
import type { BoardView } from '../../layout/board';
import { tileForValue } from '../../layout/tiles';
import { BUILT_IN_WIDGETS, type BuiltInWidget } from '../../widgets/catalog';
import { placedAtHome } from '../../widgets/settings';
import { newStoreId, type StoreClient } from '../../widgets/stores';
import { firstSize, widgetText, type WidgetFile } from '../../widgets/widget-file';
import type { TemplateKind } from '../../templates/types';
import type { WidgetFrom } from '../../widgets/widget-library';
import type { OwnStand, Workbench } from './own-widgets';
import './own-widgets';
import type { HubLayout, SectionLayout, TileLayout } from '../../layout/types';
import type { UiContext } from '../app/context';
import { deviceList, flowList, type FlowRow } from '../model/device-list';
import { guardsDrawnBy, tilesDrawnBy, tilesNaming } from '../model/face-view';
import { planChoices, type PlanChoice } from '../model/plan-choices';
import { richText } from '../parts/rich-text';
import { sharedStyles } from '../parts/shared-styles';
import { pickListStyles } from './device-list';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/note';
import '../parts/sheet';
import '../parts/text-field';
import './device-list';

/**
 * "Toevoegen aan ‹sectie›": the devices per room with a search field, and the flows. A plus on a device
 * gives the tiles the app would choose, one on a value a tile for that value; the panel reports `add-tiles` with the
 * tiles and the name for the notice, and stays open so more can be added. A floor plan stands above them: `add-plan` asks
 * for a copy of the one of the section `from`, or without that for a new one, and the window closes.
 */
export class MhAddPanel extends LitElement {
  static override properties = {
    open: { type: Boolean },
    ctx: { attribute: false },
    sectionName: { type: String },
    boardName: { type: String },
    board: { attribute: false },
    single: { type: Boolean },
    newId: { attribute: false },
    from: { attribute: false },
    workbench: { type: String },
    at: { attribute: false },
    canPlan: { type: Boolean },
    layout: { attribute: false },
    tab: { state: true },
    query: { state: true },
    own: { state: true },
    apps: { state: true },
  };

  declare open: boolean;
  declare ctx: UiContext;
  declare sectionName: string;
  declare boardName: string;
  declare board: BoardView | null;
  /** Panel mode: pick at most one tile and close immediately. */
  declare single: boolean;
  /** A fresh id for a tile. */
  declare newId: () => string;
  /** Where an own widget of the house is from, as far as that is known. */
  declare from: (id: string) => WidgetFrom | null;
  /** Whether own widgets can be made on this screen, or their code read; with `read` the window shows only those, and adds nothing. */
  declare workbench: Workbench;
  /** Where the own widgets are gone to at once, for whoever comes from elsewhere: when the window opens, and with a new one while it is open. */
  declare at: OwnStand | null;
  /** A floor plan can be made; with the layout as it is kept, for which there are and the room for one more. */
  declare canPlan: boolean;
  declare layout: HubLayout | null;
  declare tab: 'devices' | 'flows' | 'widgets';
  declare query: string;
  /** What the part with own widgets shows. */
  declare own: OwnStand;
  /** The widgets of other apps, once asked for; null before. */
  declare apps: Awaited<ReturnType<NonNullable<NonNullable<UiContext['widgets']>['apps']>>> | null;
  private stopListening: (() => void)[] = [];
  private appsAsked: Promise<void> | null = null;

  constructor() {
    super();
    this.open = false;
    this.sectionName = '';
    this.boardName = '';
    this.board = null;
    this.single = false;
    this.newId = () => '';
    this.from = () => null;
    this.workbench = 'yes';
    this.at = null;
    this.canPlan = false;
    this.layout = null;
    this.tab = 'devices';
    this.query = '';
    this.own = { kind: 'list' };
    this.apps = null;
  }

  static override styles = [sharedStyles, pickListStyles, css`
    .icon { --icon-size: var(--icon-m); }
    .plans { margin-bottom: var(--space-16); }
    .group { margin: var(--space-16) 0 var(--space-8) var(--space-4); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); color: var(--c-primary); }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open')) {
      this.listen(null);
      if (this.open) this.startOver();
    }
    if (this.open && this.at && (changed.has('open') || changed.has('at'))) [this.tab, this.own] = ['widgets', this.at];
    this.followStores(this.open && this.tab === 'widgets' ? this.ctx?.widgets?.stores ?? null : null);
  }

  private startOver(): void {
    this.apps = null;
    this.appsAsked = null;
    this.own = { kind: 'list' };
    this.tab = this.workbench === 'read' ? 'widgets' : 'devices';
    this.query = '';
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.stopListening.splice(0)) stop();
    this.followStores(null);
  }

  /** While open the panel follows what is on the hub, and the values of the device whose row is open. */
  private listen(deviceId: string | null): void {
    for (const stop of this.stopListening.splice(0)) stop();
    if (!this.open || !this.ctx) return;
    const redraw = () => this.requestUpdate();
    this.stopListening = [this.ctx.store.subscribeStructure(redraw), ...(deviceId === null ? [] : [this.ctx.store.subscribeDevice(deviceId, redraw)])];
  }

  private emitTiles(tiles: TileLayout[], name: string): void {
    if (tiles.length === 0) return;
    this.dispatchEvent(new CustomEvent('add-tiles', { detail: { tiles, name }, bubbles: true, composed: true }));
    if (this.single) this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  private add(specs: TileSpec[], source: TileLayout['source'], name: string): void {
    const picked = this.single ? specs.slice(0, 1) : specs;
    const tiles = picked.map((spec): TileLayout => {
      const id = this.newId();
      // a sensor tile placed now shows its history behind the value once it is wide; tiles from before do not
      const made = spec.kind === 'sensor' ? { ...spec, id, trend: true } : { ...spec, id };
      return {
        id, spec: made, size: spec.size,
        ...(spec.cols === undefined ? {} : { cols: spec.cols }),
        ...(spec.rows === undefined ? {} : { rows: spec.rows }),
        label: null, icon: null, source,
      };
    });
    this.emitTiles(tiles, name);
  }

  private addDevice(deviceId: string): void {
    const device = this.ctx.store.getDevice(deviceId);
    if (device) this.add(tilesFor(device), 'device', device.name);
  }

  private addValue(deviceId: string, capabilityId: string): void {
    const device = this.ctx.store.getDevice(deviceId);
    const spec = device ? tileForValue(device, capabilityId, '') : null;
    if (device && spec) this.add([spec], 'value', this.ctx.t('tile.join', { a: device.name, b: device.capabilities[capabilityId]?.title ?? '' }));
  }

  private addFlow(flow: FlowRow): void {
    const found = this.ctx.store.getSnapshot()?.flows.find((f) => f.id === flow.id);
    if (found) this.add([{ kind: 'flow', id: '', flowId: found.id, flowKind: found.kind, size: 'single' }], 'device', flow.name);
  }

  /** A widget of the app: added with its defaults, and with its size as it is usually best. */
  private addWidget(widget: BuiltInWidget): void {
    // a list keeps its lines in a store of its own, until somebody chooses another one for it
    const settings: Record<string, WidgetSettingValue> = widget.id === 'list' ? { store: newStoreId() } : {};
    this.add([{ kind: 'widget', id: '', size: widget.sizes[0]!, widget: widget.id, settings }], 'device', this.ctx.t(widget.name));
  }

  /** Whether a list can be placed here: not where nothing can be kept, and `wait` until the hub said what it can do. */
  private get lists(): 'yes' | 'no' | 'wait' {
    return this.ctx.widgets?.stores?.offered() ?? 'no';
  }

  /** The stores that are listened to while the widgets are listed, and what stops that. */
  private followed: StoreClient | null = null;
  private stopStores: (() => void) | null = null;

  private followStores(stores: StoreClient | null): void {
    if (stores === this.followed) return;
    this.stopStores?.();
    this.followed = stores;
    this.stopStores = stores?.infos.listen(() => this.requestUpdate()) ?? null;
    stores?.infos.refresh();
  }

  /** A widget of the app; one that needs a right this key lacks is offered all the same, as the layout is of the whole house. */
  private renderWidget(widget: BuiltInWidget) {
    const { t } = this.ctx;
    const name = t(widget.name);
    const right = widgetRight(widget.id);
    const lacks = right !== null && (this.ctx.status().missingWidgets ?? []).includes(right);
    const atHome = placedAtHome(widget.id) && (this.ctx.widgets?.ownAtHomeOnly?.() ?? false);
    const waits = widget.id === 'list' && this.lists === 'wait';
    return html`<div data-widget=${widget.id}><div class="row">
      <span class="row-main"><span class="icon"><mh-icon name=${widget.icon}></mh-icon></span><span class="text">${name}<small>${t(widget.about)}</small>${atHome
        ? html`<small class="needs">${t('add.atHome')}</small>` : waits ? html`<small class="needs">${t('widget.reading')}</small>` : lacks ? html`<small class="needs">${t(`widget.needs.${right}`)}</small>` : nothing}</span></span>
      ${atHome || waits ? nothing : html`<mh-button class="add" variant="icon" label=${t('add.add', { name })} @click=${() => this.addWidget(widget)}><mh-icon name="add_circle" filled></mh-icon></mh-button>`}
    </div></div>`;
  }

  /** On how many tiles an own widget stands. */
  private readonly placed = (id: string): number => this.ctx.widgets?.ownPlaced?.(id) ?? 0;

  /** How many tiles an own widget draws, and how many name it themselves; nothing without the layout. */
  private readonly drawn = (id: string, kind?: TemplateKind): number => {
    const snapshot = this.ctx.store.getSnapshot();
    return this.layout && snapshot ? tilesDrawnBy(this.ctx, this.layout, snapshot, id, kind) : 0;
  };
  private readonly guards = (id: string, kinds: readonly TemplateKind[]): string[] => {
    const snapshot = this.ctx.store.getSnapshot();
    return this.layout && snapshot ? guardsDrawnBy(this.ctx, this.layout, snapshot, id, kinds) : [];
  };
  private readonly named = (id: string): number => (this.layout ? tilesNaming(this.layout, id) : 0);

  /** An own widget on this section, with its first size; its settings open at once. */
  private placeOwn(widget: WidgetFile): void {
    const id = this.newId();
    const { size, ...span } = firstSize(widget);
    const keeps = widget.settings.some(({ type }) => type === 'store');
    this.emitTiles([{ id, spec: { kind: 'widget', id, size, widget: `own:${widget.id}`, settings: keeps ? { store: newStoreId() } : {} }, size, ...span, label: null, icon: null, source: 'device' }], widgetText(widget.name, this.ctx.t.language));
  }

  private renderWidgets() {
    const { t } = this.ctx;
    const own = html`<mh-own-widgets .t=${t} .widgets=${this.ctx.widgets?.own?.() ?? []} .stand=${this.own} ?atHomeOnly=${this.ctx.widgets?.ownAtHomeOnly?.() ?? false} ?panel=${this.single}
      .latest=${this.ctx.widgets?.ownLatest?.() ?? 2} .placed=${this.placed} .faces=${this.ctx.widgets?.faces?.() ?? null} .drawn=${this.drawn} .guards=${this.guards} .named=${this.named} ?heldHere=${this.ctx.widgets?.held?.() ?? false}
      .from=${this.from} .workbench=${this.workbench} .stores=${this.ctx.widgets?.stores?.infos.get() ?? null} ?noStores=${this.lists === 'no'}
      @stand=${(e: CustomEvent<OwnStand>) => { e.stopPropagation(); this.own = e.detail; }}
      @place-widget=${(e: CustomEvent<{ widget: WidgetFile }>) => { e.stopPropagation(); this.placeOwn(e.detail.widget); }}></mh-own-widgets>`;
    if (this.own.kind !== 'list' || this.workbench === 'read') return own;
    return html`<h3 class="group">${t('add.widgetsOfApp')}</h3><div class="list">${BUILT_IN_WIDGETS.filter(({ id }) => id !== 'list' || this.lists !== 'no').map((widget) => this.renderWidget(widget))}</div>${own}${this.renderApps()}`;
  }

  /** Widgets of other apps (a trial): only with the app on the hub, and only with a key that may do everything. */
  private renderApps() {
    const { t } = this.ctx;
    const list = this.ctx.widgets?.apps;
    if (!list) return nothing;
    if (this.apps === null) {
      // asked once while the panel is open, however often it draws meanwhile
      this.appsAsked ??= list().then((apps) => { this.apps = apps; }, () => { this.apps = { state: 'unreachable', widgets: [] }; });
      return html`<h3 class="group">${t('appWidgets.title')}</h3><mh-note icon="apps">${t('appWidgets.trial')}</mh-note>`;
    }
    const rows = this.apps.widgets;
    return html`<h3 class="group">${t('appWidgets.title')}</h3>
      <mh-note icon="apps">${t('appWidgets.trial')} ${t(this.apps.state === 'ok' ? (rows.length === 0 ? 'appWidgets.none' : 'appWidgets.look') : this.apps.state === 'refused' ? 'appWidgets.refused' : this.apps.state === 'no-key' ? 'appWidgets.noKey' : 'appWidgets.unreachable')}</mh-note>
      ${rows.length === 0 ? nothing : html`<div class="list">${rows.map((row) => {
        const name = widgetText(row.name, t.language) || row.ref;
        return html`<div data-app-widget=${row.ref}><div class="row">
          <span class="row-main"><span class="icon"><mh-icon name="apps"></mh-icon></span><span class="text">${name}<small>${row.app}</small></span></span>
          <mh-button class="add" variant="icon" label=${t('add.add', { name })} @click=${() => this.addApp(row.ref, name)}><mh-icon name="add_circle" filled></mh-icon></mh-button>
        </div></div>`;
      })}</div>`}`;
  }

  private addApp(ref: string, name: string): void {
    const id = this.newId();
    const tile: TileLayout = { id, spec: { kind: 'widget', id, size: 'single', widget: ref, settings: {} }, size: 'single', label: name, icon: null, source: 'device' };
    this.emitTiles([tile], name);
  }

  /** Worked out anew only when something of it changed: weighing the plans of a house takes a while, and typing draws this each time. */
  private plans: { of: readonly unknown[]; choices: PlanChoice[] } | null = null;

  private planRows(): PlanChoice[] {
    const { layout, board, single, ctx: { t } } = this;
    if (!this.canPlan || !layout || !board) return [];
    const of = [layout, board.id, single, t];
    if (!this.plans || of.some((one, i) => one !== this.plans!.of[i])) this.plans = { of, choices: planChoices(layout, { dashboardId: board.id, panel: single }, t) };
    return this.plans.choices;
  }

  private addPlan(from: SectionLayout | null): void {
    this.dispatchEvent(new CustomEvent('add-plan', { detail: { from }, bubbles: true, composed: true }));
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  private renderPlans() {
    const rows = this.planRows();
    if (rows.length === 0) return nothing;
    const { t } = this.ctx;
    return html`<div class="list plans">${rows.map(({ from, name, about, no }) => html`<div data-plan=${from?.id ?? ''}><div class="row">
      <span class="row-main"><span class="icon"><mh-icon name="map"></mh-icon></span><span class="text">${name}<small>${about}</small>${no ? html`<small class="needs">${t(no)}</small>` : nothing}</span></span>
      ${no ? nothing : html`<mh-button class="add" variant="icon" label=${t('add.add', { name })} @click=${() => this.addPlan(from)}><mh-icon name="add_circle" filled></mh-icon></mh-button>`}
    </div></div>`)}</div>`;
  }

  private renderFlow(flow: FlowRow) {
    const { t } = this.ctx;
    return html`<div data-flow=${flow.id}><div class="row">
      <span class="row-main"><span class="icon"><mh-icon name="play_arrow"></mh-icon></span><span class="text">${flow.name}<small>${flow.where.length > 0
        ? html`<mh-icon name="check_circle" filled></mh-icon>${t('add.onBoard', { sections: flow.where.join(', ') })}` : t(flow.button ? 'add.flowButton' : 'add.flowStartable')}</small></span></span>
      <mh-button class="add" variant="icon" label=${t('add.add', { name: flow.name })} @click=${() => this.addFlow(flow)}><mh-icon name="add_circle" filled></mh-icon></mh-button>
    </div></div>`;
  }

  private renderNoFlows() {
    const { t } = this.ctx;
    return this.ctx.status().served ? html`<mh-note icon="touch_app">${richText(t('add.noButtons'))}</mh-note>` : html`<p class="none">${t('add.noFlows')}</p>`;
  }

  private renderBody() {
    if (this.workbench === 'read') return this.renderWidgets();
    const { t, store } = this.ctx;
    const snapshot = store.getSnapshot();
    if (!snapshot || !this.board) return nothing;
    const tabs = html`<mh-choice-group label=${t('add.what')} .value=${this.tab}
      .options=${[{ id: 'devices', label: t('add.devices'), icon: 'devices_other' }, { id: 'flows', label: t('add.flows'), icon: 'play_circle' }, { id: 'widgets', label: t('add.widgets'), icon: 'widgets' }]}
      @change=${(e: CustomEvent<{ value: 'devices' | 'flows' | 'widgets' }>) => { e.stopPropagation(); [this.tab, this.own] = [e.detail.value, { kind: 'list' }]; }}></mh-choice-group>`;
    if (this.tab === 'widgets' && this.own.kind !== 'list') return this.renderWidgets();
    // one template around every list: the choice stays the same element, so the focus stays on what was clicked
    return html`${this.renderPlans()}${tabs}${this.renderList(snapshot, this.board)}`;
  }

  private renderList(snapshot: HomeySnapshot, board: BoardView) {
    const { t } = this.ctx;
    if (this.tab === 'widgets') return this.renderWidgets();
    if (this.tab === 'flows') {
      const flows = flowList(snapshot, board, t);
      return html`<div class="list">${flows.length === 0 ? this.renderNoFlows() : flows.map((flow) => this.renderFlow(flow))}</div>`;
    }
    return html`
      <mh-text-field label=${t('add.search')} placeholder=${t('add.search')} icon="search" type="search" quiet .value=${this.query}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.query = e.detail.value; }}></mh-text-field>
      <mh-device-list mode="add" .t=${t} .groups=${deviceList(snapshot, board, this.query, t)}
        @expand=${(e: CustomEvent<{ deviceId: string | null }>) => { e.stopPropagation(); this.listen(e.detail.deviceId); }}
        @add-device=${(e: CustomEvent<{ deviceId: string }>) => { e.stopPropagation(); this.addDevice(e.detail.deviceId); }}
        @add-value=${(e: CustomEvent<{ deviceId: string; capabilityId: string }>) => { e.stopPropagation(); this.addValue(e.detail.deviceId, e.detail.capabilityId); }}></mh-device-list>`;
  }

  override render() {
    const { t } = this.ctx;
    const reads = this.workbench === 'read';
    const own = this.tab === 'widgets' ? this.own : { kind: 'list' as const };
    const shared = own.kind === 'share' ? this.ctx.widgets?.own?.().find((widget) => widget.id === own.id) : undefined;
    const target = this.sectionName || (this.single ? t('tileSettings.panelSub') : '');
    const heading = own.kind === 'import' ? t('ownWidgets.add') : shared ? t('ownWidgets.share', { name: widgetText(shared.name, t.language) }) : reads ? t('ownWidgets.title') : t('add.title', { name: target });
    return html`<mh-sheet .t=${t} ?open=${this.open} heading=${heading} subheading=${reads ? '' : this.boardName} icon=${own.kind === 'list' ? (reads ? 'widgets' : 'add') : own.kind === 'import' ? 'download' : 'share'}
      .back=${own.kind !== 'list'} @back=${(e: Event) => { e.stopPropagation(); this.own = { kind: 'list' }; }}
      @close=${(e: Event) => { e.stopPropagation(); this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })); }}>
      ${this.open ? this.renderBody() : nothing}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-add-panel')) customElements.define('mh-add-panel', MhAddPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-add-panel': MhAddPanel }
}
