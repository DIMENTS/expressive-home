import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { live } from 'lit/directives/live.js';
import { tilesFor } from '../../dashboard/classify';
import type { TileSpec } from '../../dashboard/types';
import type { LayoutEdit } from '../../layout/edit';
import { readTemplate } from '../../templates/check';
import { freeTemplateName, works } from '../../templates/library';
import type { TemplateLibrary } from '../../templates/source';
import { canTemplate, TEMPLATE_KINDS, type ForKind, type TemplateEntry, type TemplateKind, type TemplateKinds, type TemplateSlot } from '../../templates/types';
import type { ThemeFile } from '../../theme/look';
import { isOwnThemeId, LIMITS_LOOKS, newThemeId } from '../../theme/theme-file';
import type { Slots } from '../../value-text/types';
import type { Translate } from '../../i18n';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { whyNoFace } from '../model/face-view';
import { poorPlaces, themeName } from '../model/look-view';
import { summaryOf, templateName } from '../model/template-summary';
import '../parts/button';
import '../parts/fold-row';
import '../parts/icon';
import '../parts/note';
import '../parts/radio-list';
import type { ChoiceOption } from '../parts/choice-group';
import { sharedStyles } from '../parts/shared-styles';
import { within } from './files-list';
import { panelStyles } from './panel-styles';
import './slot-list';
import type { AskedSlot, MhSlotList } from './slot-list';
import { listed } from './template-review';
import { sayRefusal } from './templates-library';
import type { LookSave } from './theme-panel';
import { chosenWords, type MhSlotPicker } from './value-slots';
import { POOL_LIMITS } from '../../widgets/frame-pool';
import { drawsKinds, widgetText, type WidgetFile } from '../../widgets/widget-file';
import './face-list';
import type { FaceOption, MhFaceList } from './face-list';

/** What `theme-slots` asks the layout: always with every device of the theme, for they are kept as a whole. */
export interface ThemeSlotsDetail { edit: Extract<LayoutEdit, { type: 'set-theme-slots' }> }

/**
 * What `set-face` asks: that this widget draws every tile of the kind in the whole house, or with null that none does.
 * `told`: it goes with a choice of the theme that is told here, with a way back for both; then only a failure is still to be told.
 */
export interface SetFace { kind: TemplateKind; widget: string | null; told?: true }

type Use = string | false | undefined;
/** What is said after a choice, and what takes it back. */
interface Told { text: string; no?: true; undo?: () => void }
/** A device that is asked for, and by which templates. */
interface Place { asked: AskedSlot; by: readonly string[] }

const KIND_ICONS: Readonly<Record<ForKind, IconName>> = {
  light: 'lightbulb', switch: 'toggle_on', button: 'touch_app', sensor: 'sensors', multi: 'device_thermostat', tank: 'propane_tank', climate: 'thermostat',
  cover: 'blinds', media: 'speaker', guard: 'lock', fan: 'mode_fan', vacuum: 'cleaning_services', appliance: 'local_laundry_service', charger: 'ev_station',
  car: 'directions_car', mower: 'grass', fridge: 'kitchen', cooking: 'oven_gen', humidity: 'humidity_percentage', generic: 'data_object', flow: 'play_arrow', any: 'category',
};
/** Kinds that are about a value, and not about a whole device. */
const VALUES: readonly ForKind[] = ['sensor', 'multi', 'generic', 'humidity', 'tank'];
/** What has the one value that a sensor has as well, also when its own tile is another one. */
const LIKE_SENSOR: readonly ForKind[] = ['multi', 'generic'];
/** The choices of a kind that are not a template; no template has such an id. */
const [AS_ANY, PLAIN] = ['as-any', 'plain'];
/** The choices that are a widget begin with this; no template has such an id. */
const DRAWN_BY = 'widget:';

/** A device that a template asks for, as the list to choose one from needs it. */
export function askedSlot({ name, label, kinds, optional }: Omit<TemplateSlot, 'at'> & Partial<Pick<TemplateSlot, 'at'>>): AskedSlot {
  const isValue = kinds.length > 0 && kinds.every((kind) => VALUES.includes(kind));
  const fitting: readonly string[] = kinds.includes('sensor') ? [...kinds, ...LIKE_SENSOR] : kinds;
  return { name, label: label || name, value: isValue ? 'value' : 'device', optional, ...(kinds.includes('any') ? {} : { fits: (device) => tilesFor(device).some(({ kind }) => fitting.includes(kind)) }) };
}

/** A template among the choices: with why it is not drawn, when it is not. */
export function templateWords(entry: TemplateEntry, t: Translate): string {
  const why = !works(entry) ? t('templates.from.waiting') : summaryOf(entry.text).broken ? within(t('templates.broken')) : '';
  const name = templateName(entry.text, t);
  return why === '' ? name : t('tile.join', { a: name, b: why });
}

/** Whether a template is meant for a kind of tile. */
export function isFor(entry: TemplateEntry, kind: ForKind): boolean {
  const { kinds } = summaryOf(entry.text);
  return kinds.includes('any') || kinds.includes(kind);
}

/** Whether a template draws tiles on this device: with a yes, or because it was written here. */
export const worksHere = (entry: TemplateEntry, library: TemplateLibrary): boolean => works(entry) || library.writtenHere(entry.id, entry.text);

/** The templates that are meant for a kind of tile, as choices by their name. */
export function templatesFor(items: readonly TemplateEntry[], kind: ForKind, t: Translate): ChoiceOption[] {
  const { compare } = new Intl.Collator(t.locale, { numeric: true, sensitivity: 'base' });
  return items.filter((entry) => isFor(entry, kind)).map((entry) => ({ id: entry.id, label: templateWords(entry, t) })).sort((one, other) => compare(one.label, other.label));
}

/**
 * What a theme draws each kind of tile with, and which devices of the house its templates mean. A choice for a kind changes
 * the library itself. A choice of a device is reported as `theme-slots` (`ThemeSlotsDetail`), and a style of the app, which
 * has no choices of its own, first becomes a theme of somebody: `look-save` (`LookSave`). An own widget that draws a kind
 * is a choice of the house, beside that of any theme: `set-face` (`SetFace`).
 */
export class MhTemplateKinds extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    library: { attribute: false },
    file: { attribute: false },
    used: { attribute: false },
    slots: { attribute: false },
    seed: { type: String },
    names: { attribute: false },
    full: { type: Boolean },
    at: { attribute: false },
    opened: { state: true },
    place: { state: true },
    picking: { state: true },
    told: { state: true },
  };

  declare ctx: UiContext;
  /** Absent: there are no templates here, and then there is nothing. */
  declare library: TemplateLibrary | undefined;
  /** The theme it is about. */
  declare file: ThemeFile;
  /** The kinds of the tiles on the dashboards, see `kindsOn`. */
  declare used: ReadonlySet<TemplateKind>;
  /** Every device of this theme in this house, also those that no template asks for; absent where nobody can keep them. */
  declare slots: Slots | undefined;
  /** The base colour, to say how well the new theme can be read. */
  declare seed: string;
  /** What the themes are called that are there. */
  declare names: readonly string[];
  /** There are as many themes as there can be. */
  declare full: boolean;
  /** The kind that is open at once, with the focus; null: none is. */
  declare at: TemplateKind | null;
  private declare opened: ReadonlySet<ForKind>;
  /** The device that is being chosen, by the name it has in a template. */
  private declare place: string | null;
  /** The list with devices has a heading of its own then. */
  private declare picking: boolean;
  private declare told: Told | null;
  /** The theme that was made here, until it is the one that is shown. */
  private made: string | null = null;
  private stop: (() => void) | null = null;
  /** One change after the other: each of them has what the one before made of it. */
  private last: Promise<void> = Promise.resolve();
  /** What was chosen and is not kept yet: who goes on with the keys goes on from there. */
  private readonly pending = new Map<ForKind, { use: Use }>();
  /** The same of a widget, until the house says what it has. */
  private readonly pendingFaces = new Map<TemplateKind, string | null>();

  constructor() {
    super();
    this.library = undefined;
    this.used = new Set();
    this.slots = undefined;
    this.seed = '';
    this.names = [];
    this.full = false;
    this.at = null;
    this.opened = new Set();
    this.place = null;
    this.picking = false;
    this.told = null;
    this.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.back()) return;
      // one step back, and the window around it stays
      event.preventDefault();
      event.stopPropagation();
    });
  }

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); min-width: 0; color: var(--c-on-surface); }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .places p { margin-bottom: var(--space-8); }
    .place { box-sizing: border-box; width: 100%; border: 0; text-align: start; cursor: pointer; color: inherit; font: inherit; --icon-size: var(--icon-l); }
    .place:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--sheet-row-bg)); }
    .place:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .place mh-icon { flex: none; color: var(--c-on-surface-variant); }
    .place .label { overflow-wrap: anywhere; }
    .head { display: flex; align-items: center; gap: var(--space-4); }
    .head h3 { margin: 0; }
    .head h3:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); border-radius: var(--shape-sm); }
    .own { display: grid; justify-items: start; gap: var(--space-12); }
    /* over a long list, whatever is in sight of it */
    .told { position: sticky; bottom: var(--space-4); }
    .told:empty { display: none; }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) { this.listen(); this.requestUpdate(); }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop?.();
    this.stop = null;
  }

  private listen(): void {
    this.stop?.();
    this.stop = this.library?.subscribe(() => { this.requestUpdate(); }) ?? null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('library') && this.isConnected) this.listen();
    if (changed.has('ctx')) this.pendingFaces.clear();
    if (changed.has('at') && this.at) {
      this.opened = new Set([this.at]);
      void this.focusOn(`[data-kind="${this.at}"]`);
    }
    if (changed.has('file') && changed.get('file')?.id !== this.file.id) {
      this.told = null;
      this.place = null;
      this.pending.clear();
    }
  }

  protected override updated(): void {
    if (this.made === null || this.made !== this.file.id) return;
    this.made = null;
    void this.focusOn('mh-fold-row');
  }

  private get kinds(): TemplateKinds {
    return this.library?.list().themes[this.file.id]?.kinds ?? {};
  }

  private find(id: Use): TemplateEntry | undefined {
    return this.library?.list().items.find((entry) => entry.id === id);
  }

  /** The first of these that is there gets the focus. */
  private async focusOn(...places: string[]): Promise<void> {
    await this.updateComplete;
    const found = places.map((place) => this.shadowRoot?.querySelector<HTMLElement>(place)).find((one) => one != null);
    await (found as Partial<LitElement> | undefined)?.updateComplete;
    found?.focus();
  }

  /** One step back, for the window around it; false when there is none. */
  back(): boolean {
    const { place } = this;
    if (place === null) return false;
    this.place = null;
    void this.focusOn(`[data-slot="${place}"]`, 'mh-fold-row');
    return true;
  }

  // ----- the kinds -----

  /** What a kind has, in words. */
  private saysUse(kind: ForKind, use: Use): string {
    const { t } = this.ctx;
    if (use === undefined) return t(kind === 'any' ? 'templateKinds.plain' : 'templateKinds.asAny');
    if (use === false) return t('templateKinds.plain');
    const entry = this.find(use);
    if (!entry) return t('tileSettings.look.why.gone');
    return isFor(entry, kind) ? templateWords(entry, t) : t('tileSettings.look.why.kind', { name: templateName(entry.text, t) });
  }

  private optionsFor(kind: ForKind): ChoiceOption[] {
    const { t } = this.ctx;
    const use = this.kinds[kind];
    const fitting = templatesFor(this.library?.list().items ?? [], kind, t);
    // what was chosen stays in sight, also when it is no longer there or no longer for this kind
    const lost = typeof use === 'string' && !fitting.some(({ id }) => id === use) ? [{ id: use, label: this.saysUse(kind, use) }] : [];
    return [...(kind === 'any' ? [] : [{ id: AS_ANY!, label: t('templateKinds.asAny') }]), { id: PLAIN!, label: t('templateKinds.plain') }, ...fitting, ...lost];
  }

  private kindName(kind: ForKind): string {
    return this.ctx.t(kind === 'any' ? 'templateKinds.any' : `css.kind.${kind}`);
  }

  /** `face`: the widget that this choice takes the place of. */
  private choose(kind: ForKind, use: Use, quiet = false, face: string | null = null): Promise<void> {
    const { library, file: { id: theme }, ctx: { t } } = this;
    const mine = { use };
    this.pending.set(kind, mine);
    const next = async (): Promise<void> => {
      const kinds = library!.list().themes[theme]?.kinds ?? {};
      const { [kind]: was, ...others } = kinds;
      const done = was === use ? null : await library!.change([{ kinds: { theme, kinds: use === undefined ? others : { ...others, [kind]: use } } }]);
      if (this.pending.get(kind) === mine) this.pending.delete(kind);
      this.requestUpdate();
      if (!done) return;
      // another theme can be shown by now
      if (theme === this.file.id) {
        this.told = !done.ok ? { text: sayRefusal(done.error, t), no: true }
          : quiet ? null : { text: t('tile.join', { a: this.kindName(kind), b: this.saysUse(kind, use) }), undo: () => { void this.undoKind(kind, was, face); } };
      }
    };
    this.last = this.last.then(next);
    return this.last;
  }

  private async undoKind(kind: ForKind, was: Use, face: string | null): Promise<void> {
    if (face !== null) this.setFace(kind as TemplateKind, face, true);
    await this.choose(kind, was, true);
    await this.focusOn(`[data-kind="${kind}"]`);
  }

  /** What somebody took of the choices of a kind. */
  private take(kind: ForKind, id: string): void {
    void this.choose(kind, this.useOf(kind, id));
  }

  /** The plain tile is what every other kind has when nothing is chosen for it. */
  private useOf(kind: ForKind, id: string): Use {
    return id === AS_ANY || (id === PLAIN && kind === 'any') ? undefined : id === PLAIN ? false : id;
  }

  // ----- the widgets of the house -----

  /** The own widgets that draw a kind; none where the app cannot let one do that. */
  private drawing(kind: ForKind): WidgetFile[] {
    const { widgets } = this.ctx;
    return kind === 'any' || !widgets?.faces ? [] : (widgets.own?.() ?? []).filter((widget) => drawsKinds(widget).includes(kind));
  }

  /** The widget that draws a kind in this house. */
  private faceOf(kind: ForKind): string | null {
    if (kind === 'any') return null;
    const waits = this.pendingFaces.get(kind);
    return waits !== undefined ? waits : this.ctx.widgets?.faces?.()[kind] ?? null;
  }

  private widgetName(id: string): string {
    const widget = this.ctx.widgets?.own?.().find((one) => one.id === id);
    return widget ? widgetText(widget.name, this.ctx.t.language) : id;
  }

  private setFace(kind: TemplateKind, widget: string | null, told = false): void {
    this.pendingFaces.set(kind, widget);
    this.dispatchEvent(new CustomEvent<SetFace>('set-face', { detail: { kind, widget, ...(told ? { told } : {}) }, bubbles: true, composed: true }));
    this.requestUpdate();
  }

  /** What somebody took of the choices of a kind that a widget can draw. */
  private takeFace(kind: TemplateKind, id: string): void {
    const was = this.faceOf(kind);
    if (id.startsWith(DRAWN_BY)) {
      this.told = null;
      this.setFace(kind, id.slice(DRAWN_BY.length));
      return;
    }
    if (!isOwnThemeId(this.file.id)) { this.setFace(kind, null); return; }
    const use = this.useOf(kind, id);
    const same = (this.pending.get(kind) ?? { use: this.kinds[kind] }).use === use;
    if (was !== null) this.setFace(kind, null, !same);
    if (!same) void this.choose(kind, use, false, was);
    else this.told = null;
  }

  private renderFaces(kind: TemplateKind, themed: readonly ChoiceOption[], value: string) {
    const { t, screen } = this.ctx;
    const why = whyNoFace(this.ctx);
    const face = this.faceOf(kind);
    const fixed = face !== null && why?.fixed === true;
    const options: FaceOption[] = [...(fixed ? themed.map((option) => ({ ...option, disabled: true })) : themed), ...this.drawing(kind).map(({ id, name, widgetVersion }): FaceOption => {
      const called = widgetText(name, t.language);
      return { id: `${DRAWN_BY}${id}`, label: widgetVersion === '' ? t('tileWidget.name', { name: called }) : t('tileWidget.option', { name: called, version: widgetVersion }), widget: true, ...(why ? { disabled: true } : {}) };
    })];
    const small = screen?.phone ? 'tileWidget.limitPhone' : screen?.wall ? 'tileWidget.limitTablet' : null;
    const [n, other] = small ? [POOL_LIMITS.small, POOL_LIMITS.laptop] : [POOL_LIMITS.laptop, POOL_LIMITS.small];
    const notes: MhFaceList['notes'] = [...(why ? [{ icon: 'warning', text: why.text } as const] : []), { icon: 'info', text: t('tileWidget.keeps') }, { icon: 'person', text: t('tileWidget.maker') }, { icon: 'speed', text: t(small ?? 'tileWidget.limitLaptop', { n, other }) }];
    return html`<mh-face-list .t=${t} label=${this.kindName(kind)} .options=${options} .notes=${notes} .value=${live(face === null ? value : `${DRAWN_BY}${face}`)}
      @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.takeFace(kind, event.detail.value); }}></mh-face-list>`;
  }

  // ----- a style of the app -----

  private makeOwn(): void {
    const { file: base, ctx: { t }, seed } = this;
    if (this.full) return;
    const name = freeTemplateName(t('templates.copyName', { name: themeName(base, t) }), this.names, LIMITS_LOOKS.nameLength);
    const file: ThemeFile = { ...base, id: newThemeId(), name, maker: '', knobs: { ...base.knobs }, app: __APP_VERSION__ };
    this.made = file.id;
    this.dispatchEvent(new CustomEvent<LookSave>('look-save', { detail: { file, poor: poorPlaces(file, seed) }, bubbles: true, composed: true }));
  }

  // ----- the devices -----

  /** The devices that the templates of this theme ask for, each of them once, in the order of the kinds. */
  private places(): Place[] {
    const { kinds, ctx: { t } } = this;
    const chosen = [...new Set([...TEMPLATE_KINDS, 'any' as const].map((kind) => kinds[kind]))].flatMap((use) => {
      const entry = this.find(use);
      const template = entry && worksHere(entry, this.library!) ? readTemplate(entry.text).template : null;
      return template ? [{ slots: template.slots, name: templateName(entry!.text, t) }] : [];
    });
    const found = new Map<string, { slot: TemplateSlot; by: string[] }>();
    for (const { slots, name } of chosen) {
      for (const slot of slots) {
        const there = found.get(slot.name);
        if (!there) found.set(slot.name, { slot, by: [name] });
        else {
          there.slot = { ...there.slot, kinds: [...new Set([...there.slot.kinds, ...slot.kinds])], optional: there.slot.optional && slot.optional };
          there.by.push(name);
        }
      }
    }
    return [...found.values()].map(({ slot, by }) => ({ asked: askedSlot(slot), by: [t('templates.for', { kinds: listed(by, t) })] }));
  }

  private saysPlace(name: string, label: string, slots: Slots): string {
    const { ctx } = this;
    const binding = Object.hasOwn(slots, name) ? slots[name] : undefined;
    return binding ? ctx.t('templateKinds.slotIs', { slot: label, device: chosenWords(binding, ctx).what }) : ctx.t('templateKinds.slotOpen', { slot: label });
  }

  private async openPlace(name: string): Promise<void> {
    this.told = null;
    this.place = name;
    this.picking = true;
    await this.updateComplete;
    const list = this.shadowRoot!.querySelector<MhSlotList>('mh-slot-list');
    if (!list) return;
    let chose = false;
    const follow = (): void => {
      if (!list.isConnected) return;
      const now = list.picking !== null;
      // whoever is done with a device is done with this list, unless it still has to say that there is no room
      if (chose && !now) { this.back(); return; }
      chose ||= now;
      this.picking = now;
    };
    list.addController({ hostUpdated: follow });
    await list.updateComplete;
    follow();
    const picker = list.shadowRoot!.querySelector<MhSlotPicker>('mh-slot-picker');
    if (picker) await picker.focusFirst();
    else await this.focusOn('.head h3');
  }

  private setSlots(slots: Slots): void {
    this.slots = slots;
    this.dispatchEvent(new CustomEvent<ThemeSlotsDetail>('theme-slots', { detail: { edit: { type: 'set-theme-slots', themeId: this.file.id, slots } }, bubbles: true, composed: true }));
  }

  private changed(slots: Slots, places: readonly Place[]): void {
    const was = this.slots ?? {};
    const other = [...new Set([...Object.keys(was), ...Object.keys(slots)])].filter((name) => JSON.stringify(was[name]) !== JSON.stringify(slots[name]));
    const [name] = other;
    if (name === undefined) return;
    this.setSlots(slots);
    const label = places.find(({ asked }) => asked.name === name)?.asked.label ?? name;
    this.told = { text: this.saysPlace(name, label, slots), undo: () => { this.undoSlots(other, was); } };
  }

  /** Only what was changed goes back: another device can have been chosen since. */
  private undoSlots(names: readonly string[], was: Slots): void {
    const kept = Object.entries(this.slots ?? {}).filter(([name]) => !names.includes(name));
    this.setSlots(Object.fromEntries([...kept, ...Object.entries(was).filter(([name]) => names.includes(name))]));
    this.told = null;
    void this.focusOn(`[data-slot="${names[0]}"]`, 'mh-fold-row');
  }

  // ----- what is to be seen -----

  override render() {
    const { ctx, library, file, place, slots } = this;
    const why = library?.why() ?? null;
    if (!ctx || !file || !library || why === 'none') return nothing;
    const { t } = ctx;
    if (why !== null) return why === 'wait' ? html`<p role="status">${t('templates.why.wait')}</p>` : html`<mh-note icon="info">${t(`templates.why.${why}`)}</mh-note>`;
    const own = isOwnThemeId(file.id);
    const places = own && slots ? this.places() : [];
    if (place !== null && places.length > 0) return html`${this.renderSlots(places, slots!)}${this.renderTold()}`;
    return html`${own ? this.renderKinds() : html`${this.renderMake()}${this.renderHouse()}`}
      ${places.length > 0 ? this.renderPlaces(places, slots!) : nothing}
      ${this.renderTold()}`;
  }

  private renderTold() {
    const { told, ctx: { t } } = this;
    return html`<div class="told" aria-live="polite">${told ? html`<mh-note icon=${told.no ? 'error' : 'check'} tone=${told.no ? 'error' : 'ok'} role=${told.no ? 'alert' : nothing}>${told.text}
      ${told.undo ? html`<mh-button variant="text" @click=${() => { told.undo?.(); }}><mh-icon name="undo"></mh-icon>${t('edit.undo')}</mh-button>` : nothing}</mh-note>` : nothing}</div>`;
  }

  private renderMake() {
    const { ctx: { t }, file, full } = this;
    return html`<div class="own"><p>${t('templateKinds.builtIn', { name: themeName(file, t) })}</p>
      ${full ? html`<mh-note icon="warning" tone="error">${t('import.full')}</mh-note>` : nothing}
      <mh-button ?disabled=${full} @click=${() => { this.makeOwn(); }}><mh-icon name="palette"></mh-icon>${t('templateKinds.make')}</mh-button></div>`;
  }

  /** With a style of the app only the kinds that a widget of the house can draw have something to choose. */
  private renderHouse() {
    const kinds = TEMPLATE_KINDS.filter((kind) => this.drawing(kind).length > 0);
    return kinds.length === 0 ? nothing : html`<div class="rows house">${kinds.map((kind) => this.renderKind(kind))}</div>`;
  }

  private renderKinds() {
    const { ctx: { t }, file, used } = this;
    const [top, others] = [TEMPLATE_KINDS.filter((kind) => used.has(kind)), TEMPLATE_KINDS.filter((kind) => !used.has(kind))];
    return html`<p>${t('templateKinds.lead', { name: themeName(file, t) })}</p>
      <div class="rows used">${[...top, 'any' as const].map((kind) => this.renderKind(kind))}</div>
      ${others.length > 0 ? html`<details ?open=${this.at !== null && others.includes(this.at)}><summary><mh-icon name="chevron_right"></mh-icon>${t('templateKinds.all')}</summary>
        <div class="rows others">${others.map((kind) => this.renderKind(kind))}</div></details>` : nothing}`;
  }

  private renderKind(kind: ForKind) {
    const { ctx: { t }, opened } = this;
    const own = isOwnThemeId(this.file.id);
    // a style of the app has the plain tile for every kind
    const use = own ? (this.pending.get(kind) ?? { use: this.kinds[kind] }).use : false;
    const open = opened.has(kind);
    const name = this.kindName(kind);
    const face = this.faceOf(kind);
    const sub = face === null ? this.saysUse(kind, use) : t('tileWidget.name', { name: this.widgetName(face) });
    const value = use === undefined ? (kind === 'any' ? PLAIN! : AS_ANY!) : use === false ? PLAIN! : use;
    return html`<mh-fold-row data-kind=${kind} icon=${KIND_ICONS[kind]} heading=${name} sub=${sub} .open=${live(open)}
      @toggle=${(event: CustomEvent<{ open: boolean }>) => { event.stopPropagation(); this.opened = new Set(event.detail.open ? [...opened, kind] : [...opened].filter((one) => one !== kind)); }}>
      ${!open ? nothing : kind !== 'any' && this.drawing(kind).length > 0
        ? this.renderFaces(kind, own ? this.optionsFor(kind) : [{ id: PLAIN!, label: t('templateKinds.plain') }], value)
        : html`<mh-radio-list label=${t('templateKinds.of', { kind: name })} .options=${this.optionsFor(kind)} .value=${live(value)}
        @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.take(kind, event.detail.value); }}></mh-radio-list>`}</mh-fold-row>`;
  }

  private renderPlaces(places: readonly Place[], slots: Slots) {
    const { t } = this.ctx;
    return html`<section class="places"><h3>${t('templateKinds.slots')}</h3><p>${t('templateKinds.slotsHelp')}</p>
      <div class="rows">${places.map(({ asked: { name, label }, by }) => html`<button class="row place" data-slot=${name} @click=${() => this.openPlace(name)}>
        <mh-icon name=${Object.hasOwn(slots, name) ? 'link' : 'link_off'}></mh-icon><span class="label">${this.saysPlace(name, label, slots)} <small>${by}</small></span><mh-icon name="chevron_right"></mh-icon></button>`)}</div></section>`;
  }

  /** Every device of the theme goes along, asked for or not: they are kept as a whole. */
  private renderSlots(places: readonly Place[], slots: Slots) {
    const { ctx, place, picking } = this;
    return html`${picking ? nothing : html`<div class="head"><mh-button variant="icon" label=${ctx.t('picker.back')} @click=${() => { this.back(); }}><mh-icon name="arrow_back"></mh-icon></mh-button><h3 tabindex="-1">${ctx.t('templateKinds.slots')}</h3></div>`}
      <mh-slot-list .ctx=${ctx} .asked=${places.map(({ asked }) => asked)} .slots=${slots} .picking=${place}
        @slots=${(event: CustomEvent<{ slots: Slots }>) => { event.stopPropagation(); this.changed(event.detail.slots, places); }}></mh-slot-list>`;
  }
}

if (!customElements.get('mh-template-kinds')) customElements.define('mh-template-kinds', MhTemplateKinds);

declare global {
  interface HTMLElementTagNameMap { 'mh-template-kinds': MhTemplateKinds }
}
