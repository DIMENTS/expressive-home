import { LitElement, css, html, nothing, type ReactiveController, type ReactiveControllerHost } from 'lit';
import { live } from 'lit/directives/live.js';
import { isDeviceTile, type TileSpec } from '../../dashboard/types';
import type { Device } from '../../homey/types';
import type { Translate } from '../../i18n';
import { lookOf } from '../../layout/tiles';
import type { TileLayout } from '../../layout/types';
import { readTemplate } from '../../templates/check';
import { WIDGET_USE } from '../../templates/ids';
import { works } from '../../templates/library';
import type { TemplateLibrary } from '../../templates/source';
import { canTemplate, type ChosenTemplate, type ForKind, type TemplateEntry, type TemplateSlot, type TileTemplate } from '../../templates/types';
import type { Slots } from '../../value-text/types';
import { widgetOfUse, type FaceAnswer } from '../../widgets/tile-face';
import { drawsKinds, widgetText, type WidgetFile } from '../../widgets/widget-file';
import type { UiContext } from '../app/context';
import { faceOfTile, whyNoFace } from '../model/face-view';
import '../parts/button';
import type { ChoiceOption } from '../parts/choice-group';
import '../parts/icon';
import '../parts/note';
import '../parts/radio-list';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles } from './panel-styles';
import './slot-list';
import type { MhSlotList } from './slot-list';
import { templateName } from '../model/template-summary';
import { askedSlot, isFor, templatesFor, worksHere } from './template-kinds';
import type { OpenTemplate } from './templates-library';

/** The choices that are not a template; no template has such an id. */
const [AS_THEME, PLAIN] = ['as-theme', 'plain'];

/** Whether there is something to choose of what a tile is drawn with: not on a camera or a widget, and not where nobody has templates. */
export const hasLook = (ctx: UiContext | undefined, library: TemplateLibrary | undefined, spec: TileSpec): boolean =>
  ctx?.templates !== undefined && library !== undefined && library.why() !== 'none' && canTemplate(spec);

const chosenFor = (ctx: UiContext | undefined, tile: TileLayout, device: Device | undefined): ChosenTemplate =>
  ctx?.templates?.choose({ ...tile.spec, ...lookOf(tile, tile.spec) } as TileSpec, device) ?? { prepared: null, why: 'none' };

/** Who draws a tile where own widgets can; null where they draw none. */
const faceFor = (ctx: UiContext | undefined, { spec, template, size, cols, rows }: TileLayout, device: Device | undefined, panel: boolean): FaceAnswer | null => {
  if (!ctx) return null;
  const { template: _drawn, cols: _cols, rows: _rows, ...bare } = spec as TileSpec & { template?: TileTemplate };
  return faceOfTile(ctx, { ...bare, size, ...(cols === undefined ? {} : { cols }), ...(rows === undefined ? {} : { rows }), ...(template ? { template } : {}) } as TileSpec, device, panel);
};

const widgetName = (widget: WidgetFile, t: Translate): string => widgetText(widget.name, t.language);

/** The name of the own widget or the template that draws a tile now; null: it is the plain one. `panel`: it fills a panel. */
export function drawnBy(ctx: UiContext | undefined, tile: TileLayout, device: Device | undefined, panel = false): string | null {
  const face = faceFor(ctx, tile, device, panel);
  return face?.by === 'widget' ? widgetName(face.widget, ctx!.t) : templateOf(ctx, tile, device);
}

/** The name of the template that draws a tile, whatever a widget does. */
function templateOf(ctx: UiContext | undefined, tile: TileLayout, device: Device | undefined): string | null {
  const { prepared } = chosenFor(ctx, tile, device);
  return prepared && ctx ? prepared.template.name.trim() || ctx.t('templates.newName') : null;
}

/** Draws again with every change of the templates, for as long as it is on the page. */
export class HearsTemplates implements ReactiveController {
  private readonly host: ReactiveControllerHost & { readonly isConnected: boolean };
  private readonly library: () => TemplateLibrary | undefined;
  private heard: TemplateLibrary | undefined;
  private stop: (() => void) | undefined;

  constructor(host: HearsTemplates['host'], library: () => TemplateLibrary | undefined) {
    this.host = host;
    this.library = library;
    host.addController(this);
  }

  hostConnected(): void {
    this.host.requestUpdate();
  }

  hostDisconnected(): void {
    this.stop?.();
    this.stop = this.heard = undefined;
  }

  hostUpdated(): void {
    const library = this.library();
    if (library === this.heard || !this.host.isConnected) return;
    this.hostDisconnected();
    this.heard = library;
    this.stop = library?.subscribe(() => { this.host.requestUpdate(); });
  }
}

/** A widget was chosen for this tile. */
const hasWidget = (own: TileTemplate | undefined): boolean => own !== undefined && own.use !== false && own.use.startsWith(WIDGET_USE);

/** Why a tile is not what was chosen for it, in a sentence; null when there is nothing to tell. */
function saysWhy(chosen: ChosenTemplate, { template, spec }: TileLayout, device: Device | undefined, t: Translate): string | null {
  // that sentence is about a lock or an alarm, and not about a device that is gone
  if (!chosen.prepared && chosen.why === 'cannot') return isDeviceTile(spec) && !device ? null : t('tileSettings.look.why.cannot');
  // what such a tile looks like meanwhile says nothing of the widget
  if (hasWidget(template)) return t('tileSettings.look.why.widget');
  if (chosen.prepared || chosen.why === 'none' || chosen.why === 'plain') return null;
  const { why, name, label = '' } = chosen;
  if (why === 'slot') return t(template ? 'tileSettings.look.why.slot' : 'tileSettings.look.why.themeSlot', { label });
  return t(`tileSettings.look.why.${why}`, { name: name?.trim() || t('templates.newName') });
}

/** Of the devices a tile had for its template, those that another template asks for as well. */
function slotsFor(asked: readonly TemplateSlot[], had: Slots = {}): Slots {
  return Object.fromEntries(asked.flatMap(({ name }) => (Object.hasOwn(had, name) ? [[name, had[name]!]] : [])));
}

const withSlots = (use: string, slots: Slots): TileTemplate => ({ use, ...(Object.keys(slots).length > 0 ? { slots } : {}) });

/**
 * What one tile is drawn with: as the theme says, the plain tile, an own widget or a template, with the devices of the house that this
 * template asks for. As a row it says what it is now, and why it is the plain tile when something else was chosen;
 * `pick-look` asks for all of the choices, which are there with `whole`. A choice is one `set-tile` { patch }, and
 * `template-edit` (`OpenTemplate`) opens the template in the editor, with this device as the example.
 */
export class MhTileLook extends LitElement {
  static override properties = {
    ctx: { attribute: false }, library: { attribute: false }, tile: { attribute: false }, device: { attribute: false },
    panel: { type: Boolean }, whole: { type: Boolean }, editor: { type: Boolean }, picking: { state: true },
  };

  declare ctx: UiContext | undefined;
  declare library: TemplateLibrary | undefined;
  declare tile: TileLayout | null;
  declare device: Device | undefined;
  /** The tile fills a panel. */
  declare panel: boolean;
  /** All of the choices, and not only the row that leads to them. */
  declare whole: boolean;
  /** There is an editor that `template-edit` opens. */
  declare editor: boolean;
  /** A device is being chosen, and the list for it has a heading of its own then. */
  private declare picking: boolean;
  private followed: MhSlotList | null = null;

  constructor() {
    super();
    this.ctx = undefined;
    this.library = undefined;
    this.tile = null;
    this.device = undefined;
    this.panel = false;
    this.whole = false;
    this.editor = false;
    this.picking = false;
    new HearsTemplates(this, () => this.library);
  }

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); color: var(--c-on-surface); }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .row > mh-icon { color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .label { overflow-wrap: anywhere; }
    .edit { justify-self: start; }
  `];

  /** One step back, for the window around it; false when no device is being chosen. */
  back(): boolean {
    return this.shadowRoot?.querySelector<MhSlotList>('mh-slot-list')?.back() ?? false;
  }

  protected override updated(): void {
    const list = this.shadowRoot!.querySelector<MhSlotList>('mh-slot-list');
    if (list === this.followed) return;
    this.followed = list;
    if (!list) { this.picking = false; return; }
    list.addController({ hostUpdated: () => { if (list === this.followed) this.picking = list.picking !== null; } });
  }

  private widget(id: string | null | undefined): WidgetFile | undefined {
    return id == null ? undefined : this.ctx?.widgets?.own?.().find((one) => one.id === id);
  }

  /** The own widgets that are for this kind of tile; none where widgets draw no tiles. */
  private widgets(ctx: UiContext, kind: ForKind): WidgetFile[] {
    return ctx.widgets?.faces ? (ctx.widgets.own?.() ?? []).filter((widget) => (drawsKinds(widget) as readonly string[]).includes(kind)) : [];
  }

  /** Why the widget that was chosen, for this tile or for the house, does not draw it; null when it does, or when there is none. */
  private saysFace(face: FaceAnswer | null, { template, spec }: TileLayout, t: Translate): string | null {
    if (face?.by !== 'theme' || !face.why || (face.why === 'cannot' && (!template || (isDeviceTile(spec) && !this.device)))) return null;
    if (face.why === 'contrast') return t('tileSettings.look.why.contrast');
    const widget = this.widget(face.id);
    return t(`tileWidget.${face.why}`, { name: widget ? widgetName(widget, t) : face.id ?? '' });
  }

  private find(id: string | undefined): TemplateEntry | undefined {
    return this.library?.list().items.find((entry) => entry.id === id);
  }

  /** What the text of a template asks for, once it may be used here. */
  private asks(id: string | undefined): readonly TemplateSlot[] {
    const entry = this.find(id);
    return entry && worksHere(entry, this.library!) ? readTemplate(entry.text).template?.slots ?? [] : [];
  }

  private give(template: TileTemplate | null): void {
    this.dispatchEvent(new CustomEvent('set-tile', { detail: { patch: { template } }, bubbles: true, composed: true }));
  }

  private choose(id: string, own: TileTemplate | undefined): void {
    if (id === AS_THEME) this.give(null);
    else if (id === PLAIN) this.give({ use: false });
    else if (own?.use !== id) this.give(withSlots(id, slotsFor(this.asks(id), own?.use ? own.slots : undefined)));
  }

  /** What stands for the choice that was made, in the list and in the row; `lost`: a sentence is all there is to say of it. */
  private saysOwn(own: TileTemplate | undefined, t: Translate): { label: string; lost: boolean } {
    if (!own) return { label: t('tileSettings.look.theme'), lost: false };
    if (own.use === false) return { label: t('tileSettings.look.plain'), lost: false };
    const entry = this.find(own.use);
    if (entry) return { label: templateName(entry.text, t), lost: false };
    if (hasWidget(own) && this.ctx?.widgets?.faces) {
      const widget = this.widget(widgetOfUse(own.use));
      if (widget) return { label: t('tileWidget.name', { name: widgetName(widget, t) }), lost: false };
      // on the safe page nothing is known of the widgets
      return { label: t(this.ctx.widgets.safe?.() ? 'tileWidget.safe' : 'tileWidget.missing'), lost: true };
    }
    return { label: t(hasWidget(own) ? 'tileSettings.look.why.widget' : 'tileSettings.look.why.gone'), lost: true };
  }

  /** What the tile has when it follows the theme. */
  private themeNow(ctx: UiContext, tile: TileLayout): string {
    const { template: _own, ...plain } = tile;
    const face = faceFor(ctx, plain, this.device, this.panel);
    if (face?.by === 'widget') return ctx.t('tileWidget.follows', { name: widgetName(face.widget, ctx.t) });
    return ctx.t('tileSettings.look.themeNow', { name: templateOf(ctx, plain, this.device) ?? ctx.t('tileSettings.look.plain') });
  }

  private options(ctx: UiContext, tile: TileLayout): ChoiceOption[] {
    const { t } = ctx;
    const { spec, template: own } = tile;
    const kind = spec.kind as ForKind;
    const { items } = this.library!.list();
    const entry = own?.use ? this.find(own.use) : undefined;
    const no = whyNoFace(ctx) !== null;
    const drawing = this.widgets(ctx, kind).map((widget): ChoiceOption => ({ id: `${WIDGET_USE}${widget.id}`, label: t('tileWidget.name', { name: widgetName(widget, t) }), ...(no ? { disabled: true } : {}) }));
    // what was chosen stays in sight, also when it is no longer there or no longer for this kind
    const lost = own?.use && !(entry && isFor(entry, kind)) && !drawing.some(({ id }) => id === own.use) ? [{ id: own.use, label: this.saysOwn(own, t).label }] : [];
    return [{ id: AS_THEME!, label: t('tile.join', { a: t('tileSettings.look.theme'), b: this.themeNow(ctx, tile) }) }, { id: PLAIN!, label: t('tileSettings.look.plain') }, ...templatesFor(items, kind, t), ...drawing, ...lost];
  }

  private edit(entry: TemplateEntry): void {
    const { device } = this;
    this.dispatchEvent(new CustomEvent<OpenTemplate>('template-edit', { detail: { id: entry.id, text: entry.text, ...(device ? { deviceId: device.id } : {}) }, bubbles: true, composed: true }));
  }

  override render() {
    const { ctx, library, tile, whole } = this;
    if (!ctx || !library || !tile || !hasLook(ctx, library, tile.spec)) return nothing;
    const { t } = ctx;
    const why = library.why();
    if (why !== null) {
      const sentence = t(why === 'wait' ? 'templates.why.wait' : 'templates.why.update');
      return whole ? html`<p role="status">${sentence}</p>` : this.renderRow(t, sentence, null, false);
    }
    const chosen = chosenFor(ctx, tile, this.device);
    const face = faceFor(ctx, tile, this.device, this.panel);
    // where widgets draw tiles, one that was chosen has a sentence of its own, or none when all is well
    const sentence = face && hasWidget(tile.template) ? this.saysFace(face, tile, t) : this.saysFace(face, tile, t) ?? saysWhy(chosen, tile, this.device, t);
    const never = chosen.prepared === null && chosen.why === 'cannot' && sentence !== null;
    return whole ? this.renderWhole(ctx, tile, chosen, sentence, never, face) : this.renderNow(ctx, tile, sentence, never);
  }

  private renderRow(t: Translate, label: string, small: string | null, more: boolean) {
    const title = t('tileSettings.look');
    return html`<section><h3>${title}</h3><div class="row"><mh-icon name="palette"></mh-icon><span class="label">${label}${small === null ? nothing : html` <small>${small}</small>`}</span>
      ${more ? html`<mh-button variant="tonal" small label=${t('valueSlots.changeOf', { name: title })} @click=${() => { this.dispatchEvent(new CustomEvent('pick-look', { bubbles: true, composed: true })); }}>${t('tileSettings.change')}</mh-button>` : nothing}</div></section>`;
  }

  private renderNow(ctx: UiContext, tile: TileLayout, sentence: string | null, never: boolean) {
    const { t } = ctx;
    const { label, lost } = this.saysOwn(tile.template, t);
    return this.renderRow(t, lost || never ? drawnBy(ctx, tile, this.device, this.panel) ?? t('tileSettings.look.plain') : label, sentence ?? (tile.template ? null : this.themeNow(ctx, tile)), !never);
  }

  private renderWhole(ctx: UiContext, tile: TileLayout, chosen: ChosenTemplate, sentence: string | null, never: boolean, face: FaceAnswer | null) {
    const { t } = ctx;
    if (never) return html`<mh-note icon="info">${sentence}</mh-note>`;
    const { picking } = this;
    const own = tile.template;
    const use = own ? own.use : undefined;
    const asked = use ? this.asks(use) : [];
    const value = use === undefined ? AS_THEME! : use === false ? PLAIN! : use;
    const drawn = this.editor ? this.find(use || (use === undefined ? chosen.prepared?.id : undefined)) : undefined;
    // one that waits is opened where it can be looked over first
    const entry = drawn && (works(drawn) || this.library!.where() === 'away') ? drawn : undefined;
    const stuck = face?.by === 'theme' && face.why === 'off' ? face.id : undefined;
    // what cannot be chosen says why, unless that is said of the one that was
    const no = sentence === null && this.widgets(ctx, tile.spec.kind as ForKind).some(({ id }) => use !== `${WIDGET_USE}${id}`) ? whyNoFace(ctx) : null;
    return html`${picking ? nothing : html`
      <div class="row stack"><mh-radio-list label=${t('tileSettings.look.pick')} .options=${this.options(ctx, tile)} .value=${live(value)}
        @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.choose(event.detail.value, own); }}></mh-radio-list></div>
      ${this.widgets(ctx, tile.spec.kind as ForKind).length > 0 ? html`<p class="maker">${t('tileWidget.maker')}</p>` : nothing}
      ${sentence === null || this.saysOwn(own, t).lost ? nothing : html`<mh-note icon="info" role="status">${sentence}</mh-note>`}
      ${stuck === undefined ? nothing : html`<mh-button class="edit" variant="tonal" @click=${() => { ctx.widgets?.pool?.again(stuck); this.requestUpdate(); }}><mh-icon name="refresh"></mh-icon>${t('widget.again')}</mh-button>`}
      ${no ? html`<mh-note icon="info">${no.text}</mh-note>` : nothing}
      ${entry ? html`<mh-button class="edit" variant="tonal" @click=${() => { this.edit(entry); }}><mh-icon name="edit"></mh-icon>${t('tileSettings.look.edit')}</mh-button>` : nothing}`}
      ${asked.length > 0 ? html`<section>${picking ? nothing : html`<h3>${t('tileSettings.look.slots')}</h3>`}
        <mh-slot-list .ctx=${ctx} .asked=${asked.map(askedSlot)} .slots=${(own?.use && own.slots) || {}}
          @slots=${(event: CustomEvent<{ slots: Slots }>) => { event.stopPropagation(); this.give(withSlots(use as string, event.detail.slots)); }}></mh-slot-list></section>` : nothing}`;
  }
}

if (!customElements.get('mh-tile-look')) customElements.define('mh-tile-look', MhTileLook);

declare global {
  interface HTMLElementTagNameMap { 'mh-tile-look': MhTileLook }
}
