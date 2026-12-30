import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { across } from '../../i18n/format';
import { NOT_YET, chosenKinds, describePermissions, morePermissions, permissionsOf, type PermissionLine, type WidgetPermission } from '../../widgets/permissions';
import type { StoreInfo } from '../../widgets/stores';
import { MAX_WIDGETS, type Faces, type WidgetFrom } from '../../widgets/widget-library';
import { ASKS, drawsKinds, fromWidgetCode, spanOf, toWidgetCode, toWidgetFileText, widgetText, WIDGET_FILE_LIMIT, type ParsedWidget, type WidgetFile, type WidgetSettingFile } from '../../widgets/widget-file';
import { ICONS, type IconName } from '../icons/icons';
import { GALLERY_WIDGETS_URL, WIDGET_FORM_READY, widgetForm } from '../../app/links';
import type { TemplateKind } from '../../templates/types';
import { copyText } from '../parts/copy-text';
import { galleryStyles } from './panel-styles';
import { sharedStyles } from '../parts/shared-styles';
import { pickListStyles } from './device-list';
import { resultListStyles } from '../parts/result-list';
import { storeName } from './stores-section';
import type { MhButton } from '../parts/button';
import '../parts/button';
import '../parts/icon';
import '../parts/note';
import '../parts/radio-list';
import '../parts/text-field';

/**
 * What the part shows: the list, taking in a widget, or sharing one. `added`: the id of the widget that was just taken in; the
 * list begins with that one in sight. `given`: a code or the text of a file to begin with.
 */
export type OwnStand = { kind: 'list'; added?: string } | { kind: 'import'; given?: string } | { kind: 'share'; id: string };

/** What the workbench is for on this screen: to make widgets in, or to read their code in. */
export type Workbench = 'yes' | 'read';
/** What `open-workbench` asks for: a new widget, one of the house, or the code of one that is not in the house yet. `read`: only to look at. */
export type OpenWorkbench = { new: true } | { id: string; read?: true } | { widget: WidgetFile; read: true };

/** What `install-widget` carries: the widget, and for one that can read a storage that is there already, whether it may. */
export interface InstallWidget { widget: WidgetFile; stores?: 'keep' | 'new' }

/** What `remove-widget` carries: the widget, and in words what becomes of its tiles. */
export interface RemoveWidget { widget: WidgetFile; goes: string }

/** What `choose-face` asks: the page in Theme where the widget for this kind of tile is chosen. */
export interface ChooseFace { kind: TemplateKind }

type Refused = Extract<ParsedWidget, { ok: false }>['reason'];

/** How much of a pasted code stays in sight: more than fits in a row. */
const START = 80;
/** So many devices a question names. */
const MOST_NAMES = 4;

const iconOf = (widget: WidgetFile): IconName => (widget.icon !== null && Object.hasOwn(ICONS, widget.icon) ? widget.icon as IconName : 'widgets');

/** What a widget would want with these permissions, in the words of version 2 of the file, so that any two files can be compared. */
const wantsWith = (widget: WidgetFile, may: ReadonlySet<WidgetPermission>, t: Translate): PermissionLine[] =>
  describePermissions({ ...widget, version: 2, sizes: spanOf(widget), permissions: [...may] }, t).wants;

/** What a newer version of a widget wants that the one before did not: every permission that came, every line that says something else of what it can read, and every line about a setting that came. */
function newWants(was: WidgetFile, now: WidgetFile, t: Translate): PermissionLine[] {
  const may = permissionsOf(now);
  const more = new Set<PermissionLine['id']>(morePermissions(was, now));
  // a tile keeps what was chosen under a name, also when the setting becomes another kind of setting or is away for a version: what that opens was never asked
  const asked = (one: WidgetSettingFile, of: WidgetFile): boolean => of.settings.some(({ id, type }) => id === one.id && type === one.type);
  const says = ({ text, help }: PermissionLine): string => `${text}\n${help}`;
  // all with the same permissions: a line that differs then differs by what can be chosen
  const lines = (widget: WidgetFile, settings: WidgetSettingFile[]): PermissionLine[] => wantsWith({ ...widget, settings }, may, t);
  // a value of a device reads no more than its device does
  const came = now.settings.filter((one) => one.type !== 'capability' && !asked(one, was));
  // what the line says of the settings that stayed, as they were and as they are now: one that asks for less can make up for one that came
  const had = new Set(lines(was, was.settings.filter((one) => asked(one, now))).map(says));
  const without = new Set(lines(now, now.settings.filter((one) => !came.includes(one))).map(says));
  // a line without a number says the same of one setting as of more
  const about = ({ id, icon, badge }: PermissionLine): string => `${id}\n${icon}\n${badge}`;
  const theirs = new Set(lines(now, came).filter((line) => came.some(({ type }) => ASKS[type] === line.id)).map(about));
  // showing only itself is nothing to want, also for one that drew a tile before
  return lines(now, now.settings).filter((line) => line.id !== 'nothing' && (more.has(line.id) || !had.has(says(line)) || !without.has(says(line)) || theirs.has(about(line))));
}

/** Whether two versions of a widget can be told apart by their numbers. */
const renumbered = (was: WidgetFile, now: WidgetFile): boolean => was.widgetVersion !== '' && now.widgetVersion !== '' && was.widgetVersion !== now.widgetVersion;

/**
 * The own widgets of the house in "Toevoegen": a plus places one, "Delen" gives its code or file, and "Widget toevoegen"
 * takes one in from a code or a file, after it shows what the widget may do and where it will run, or what is new in a version
 * that comes in for the one the house has. Changes are reported as events:
 * `place-widget`, `install-widget`, `remove-widget`, `stand` (to show a back button) and `told` (a short notice). With a
 * `faces` the widgets that draw a kind of tile are chosen in Theme, to which `choose-face` (`ChooseFace`) leads. The way
 * to the workbench is `open-workbench`; what asked for it stays as it is, so the focus can come back to it.
 */
export class MhOwnWidgets extends LitElement {
  static override properties = {
    t: { attribute: false },
    widgets: { attribute: false },
    stand: { attribute: false },
    atHomeOnly: { type: Boolean },
    panel: { type: Boolean },
    latest: { type: Number },
    heldHere: { type: Boolean },
    placed: { attribute: false },
    faces: { attribute: false },
    drawn: { attribute: false },
    named: { attribute: false },
    guards: { attribute: false },
    from: { attribute: false },
    stores: { attribute: false },
    noStores: { type: Boolean },
    workbench: { type: String },
    text: { state: true },
    parsed: { state: true },
    given: { state: true },
    chosen: { state: true },
    unsent: { state: true },
  };

  declare t: Translate;
  declare widgets: WidgetFile[];
  declare stand: OwnStand;
  /** A page paired from outside: own widgets are placed and shared here, and only changed at home. */
  declare atHomeOnly: boolean;
  /** A widget is picked for a panel: one that cannot fill it has no plus. */
  declare panel: boolean;
  /** The latest version of the file that the app on the hub knows. */
  declare latest: 1 | 2;
  /** A widget from somebody else does not start on this screen. */
  declare heldHere: boolean;
  /** On how many tiles the widget with this id stands, also when the house no longer has it. */
  declare placed: (id: string) => number;
  /** Which widget draws a kind of tile in the whole house; null where widgets draw none. */
  declare faces: Faces | null;
  /** How many tiles the widget with this id draws now, of every kind or of one. */
  declare drawn: (id: string, kind?: TemplateKind) => number;
  /** How many tiles name the widget with this id themselves, also when the house no longer has it. */
  declare named: (id: string) => number;
  /** The names of the locks, doors and alarms one draws, of these kinds. */
  declare guards: (id: string, kinds: readonly TemplateKind[]) => string[];
  /** Where the widget with this id is from, as far as that is known. */
  declare from: (id: string) => WidgetFrom | null;
  /** What the widgets of the house keep; null as long as that is not read. */
  declare stores: readonly StoreInfo[] | null;
  /** Nothing can be kept in this house now, so nobody can say either what an earlier widget left there. */
  declare noStores: boolean;
  /** Where widgets are made or read; `read`: nothing is added or changed from here. */
  declare workbench: Workbench;
  declare text: string;
  declare parsed: ParsedWidget | null;
  /** How the widget that was read came in: the name of its file, or how its code begins. */
  declare given: { start: string; file: boolean } | null;
  /** What somebody chose for the storage that is there already; null: nothing yet. */
  declare chosen: 'keep' | 'new' | null;
  /** Why the widget that is shared could not be sent in. */
  private declare unsent: MessageKey | null;
  /** What comes into the field next is pasted, and not typed. */
  private pasting = false;
  /** The widget that was just taken in, until the list shows it; `waits`: the focus is at the list until the house has it. */
  private came: { id: string; waits: boolean } | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.widgets = [];
    this.stand = { kind: 'list' };
    this.atHomeOnly = false;
    this.panel = false;
    this.latest = 2;
    this.heldHere = false;
    this.placed = () => 0;
    this.faces = null;
    this.drawn = () => 0;
    this.named = () => 0;
    this.guards = () => [];
    this.unsent = null;
    this.from = () => null;
    this.stores = [];
    this.noStores = false;
    this.workbench = 'yes';
    this.text = '';
    this.parsed = null;
    this.given = null;
    this.chosen = null;
  }

  static override styles = [sharedStyles, pickListStyles, resultListStyles, galleryStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .icon { --icon-size: var(--icon-m); }
    .group { margin: var(--space-16) 0 var(--space-4) var(--space-4); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); color: var(--c-primary); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    /* the way to the workbench stands under the text of its row, which leaves the names as wide as they were */
    .benched { flex-wrap: wrap; padding-bottom: var(--space-4); }
    .benched .row-main { padding-bottom: 0; }
    .bench { flex: 1 0 100%; box-sizing: border-box; padding-left: calc(var(--space-12) + var(--pick-icon-box) - var(--space-4)); }
    .more-widgets { margin-top: var(--space-16); }
    .may { display: grid; gap: var(--space-8); margin: var(--space-8) 0; padding: 0; list-style: none; }
    .may li { display: flex; gap: var(--space-10); align-items: flex-start; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); --icon-size: var(--icon-m); }
    .may .yes mh-icon { color: var(--c-primary); }
    .may .no mh-icon { color: var(--c-on-surface-variant); }
    .code { font-family: var(--share-code-font); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); overflow-wrap: anywhere; max-height: calc(var(--field-height) * 2); overflow: hidden;
      padding: var(--space-10) var(--space-12); border-radius: var(--shape-md); background: var(--sheet-row-bg); color: var(--c-on-surface-variant); user-select: all; }
    .given { gap: var(--space-12); padding: var(--space-8) var(--space-8) var(--space-8) var(--space-16); --icon-size: var(--icon-m); }
    .given .start { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .given .start.typed { font-family: var(--share-code-font); }
    .own-list { outline: none; }
    .checked { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); outline: none; }
    .other, .made { justify-self: start; display: inline-flex; align-items: center; gap: var(--space-6); margin-top: var(--space-4); padding: var(--space-4) var(--space-12); border-radius: var(--shape-full);
      background: var(--c-tertiary-container); color: var(--c-on-tertiary-container); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); --icon-size: var(--icon-s); }
    .made { background: var(--c-secondary-container); color: var(--c-on-secondary-container); }
    .results.wants { gap: var(--space-4); }
    .results.wants li { padding: var(--space-6) var(--space-8); background: none; }
    .wants small { display: block; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .results.wants .no { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    .results.wants .no mh-icon { color: var(--c-on-surface-variant); }
    .results.wants .marked { background: var(--tile-warn-bg); color: var(--tile-warn-fg); }
    .results.wants .marked mh-icon, .wants .marked small { color: inherit; }
    .storage { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-4); padding: var(--space-10) var(--space-16); border-radius: var(--shape-md); background: var(--sheet-row-bg); }
    .storage p { margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); overflow-wrap: anywhere; }
    .help { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('stand')) return;
    this.unsent = null;
    this.came = this.stand.kind === 'list' && this.stand.added !== undefined ? { id: this.stand.added, waits: false } : null;
    if (this.stand.kind !== 'import' || this.stand.given === undefined) return;
    this.startOver();
    this.check(this.stand.given);
  }

  protected override updated(): void {
    if (this.came) void this.showCame(this.came);
  }

  /**
   * The widget that was just taken in stands far down the window: it comes into sight, at once and not slowly, with the
   * focus on its button, as the button that had it is gone. The house has it only after a moment, or not at all: until
   * then the focus is at the heading of the list, and for whoever moved it from there nothing moves any more.
   */
  private async showCame(came: { id: string; waits: boolean }): Promise<void> {
    const heading = this.shadowRoot!.querySelector<HTMLElement>('.own-list');
    if (!heading) return;
    const row = [...this.shadowRoot!.querySelectorAll<HTMLElement>('[data-own]')].find(({ dataset }) => dataset.own === came.id);
    if (!row) {
      if (came.waits) return;
      came.waits = true;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'nearest' });
      return;
    }
    this.came = null;
    if (came.waits && this.shadowRoot!.activeElement !== heading) return;
    const button = row.querySelector<MhButton>('.add, .choose') ?? row.querySelector('mh-button')!;
    await button.updateComplete;
    button.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'center' });
  }

  /** The focus to a part that is drawn next, as what has it now goes away; with `from` the window begins there: a part taller than the window would stay as far down as it is. */
  private focusOn(selector: string, from?: string): void {
    void this.updateComplete.then(async () => {
      const part = this.shadowRoot?.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>(selector);
      await part?.updateComplete;
      if (from === undefined) part?.focus();
      else {
        part?.focus({ preventScroll: true });
        this.bring(from);
      }
    });
  }

  private bring(selector: string): void {
    this.shadowRoot?.querySelector(selector)?.scrollIntoView({ block: 'nearest' });
  }

  private emit(type: string, detail: unknown = null): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private startOver(): void {
    this.text = '';
    this.parsed = null;
    this.given = null;
    this.chosen = null;
  }

  private go(stand: OwnStand): void {
    this.startOver();
    this.emit('stand', stand);
  }

  private name(widget: WidgetFile): string {
    return widgetText(widget.name, this.t.language);
  }

  /** Who made a widget of the house, as far as that is known. */
  private renderFrom(id: string): TemplateResult | typeof nothing {
    const from = this.from(id);
    if (from === null) return nothing;
    return from === 'house' ? html`<span class="made"><mh-icon name="home"></mh-icon>${this.t('ownWidgets.made')}</span>` : this.renderOther();
  }

  private renderOther(): TemplateResult {
    return html`<span class="other"><mh-icon name="person"></mh-icon>${this.t('ownWidgets.fromOther')}</span>`;
  }

  /** The way of one widget to the workbench, to go on with it or only to read it. */
  private renderBench(id: string, name: string): TemplateResult {
    const { t } = this;
    const reads = this.workbench === 'read';
    const label = reads ? t('tile.join', { a: t('ownWidgets.seeCode'), b: name }) : t('ownWidgets.openInSay', { name });
    return html`<span class="bench"><mh-button variant="text" label=${label} @click=${() => this.openWorkbench(reads ? { id, read: true } : { id })}><mh-icon name="code"></mh-icon>${t(reads ? 'ownWidgets.seeCode' : 'ownWidgets.openIn')}</mh-button></span>`;
  }

  private openWorkbench(ask: OpenWorkbench): void {
    this.emit('open-workbench', ask);
  }

  /** The kinds of tile a widget draws, by name; empty for one that is a tile itself, and where none draws tiles. */
  private kindsOf(widget: WidgetFile): readonly TemplateKind[] {
    return this.faces ? drawsKinds(widget) : [];
  }

  private saysKinds(kinds: readonly TemplateKind[], key: 'ownWidgets.draws' | 'ownWidgets.update.drawsLess' = 'ownWidgets.draws'): string {
    return this.t(key, { kinds: kinds.map((kind) => this.t(`css.kind.${kind}`)).join(', ') });
  }

  /** The way of a widget that draws tiles to where it is chosen. */
  private renderChoose(kind: TemplateKind, name: string): TemplateResult {
    const { t } = this;
    return html`<span class="bench"><mh-button class="choose" variant="text" label=${t('tile.join', { a: t('ownWidgets.drawsOpen'), b: name })} @click=${() => this.emit('choose-face', { kind } satisfies ChooseFace)}><mh-icon name="palette"></mh-icon>${t('ownWidgets.drawsOpen')}</mh-button></span>`;
  }

  private renderRow(widget: WidgetFile): TemplateResult {
    const { t } = this;
    const kinds = this.kindsOf(widget);
    const draws = kinds.length > 0;
    const reads = this.workbench === 'read';
    const name = this.name(widget);
    const about = widgetText(widget.description, t.language) || t('ownWidgets.version', { version: widget.widgetVersion || '–' });
    const fits = draws || !this.panel || spanOf(widget).panel;
    return html`<div data-own=${widget.id}><div class="row benched">
      <span class="row-main"><span class="icon"><mh-icon name=${iconOf(widget)}></mh-icon></span><span class="text">${name}<small>${about}</small>${draws ? html`<small class="draws">${this.saysKinds(kinds)}</small>` : nothing}${fits ? nothing : html`<small class="needs">${t('ownWidgets.noPanel')}</small>`}${this.renderFrom(widget.id)}</span></span>
      <mh-button variant="icon" label=${t(reads ? 'ownWidgets.share' : 'ownWidgets.shareOne', { name })} @click=${() => this.go({ kind: 'share', id: widget.id })}><mh-icon name="share"></mh-icon></mh-button>
      ${fits && !reads && !draws ? html`<mh-button class="add" variant="icon" label=${t('add.add', { name })} @click=${() => this.emit('place-widget', { widget })}><mh-icon name="add_circle" filled></mh-icon></mh-button>` : nothing}
      ${draws && !reads ? this.renderChoose(kinds[0]!, name) : nothing}${this.renderBench(widget.id, name)}
    </div></div>`;
  }

  private renderList(): TemplateResult {
    const { t, workbench } = this;
    // where they can only be read the window around them has this heading itself
    return html`${workbench === 'read' ? nothing : html`<h3 class="group own-list" tabindex="-1">${t('ownWidgets.title')}</h3>`}
      ${workbench === 'yes' ? html`<div class="actions"><mh-button @click=${() => this.openWorkbench({ new: true })}><mh-icon name="add"></mh-icon>${t('ownWidgets.new')}</mh-button></div>` : nothing}
      ${this.widgets.length === 0 ? html`<p class="help">${t('ownWidgets.none')}</p>` : html`<div class="list">${this.widgets.map((widget) => this.renderRow(widget))}</div>`}
      ${workbench === 'read' ? html`<mh-note icon="computer">${t('ownWidgets.bigger')}</mh-note>`
        : this.atHomeOnly ? html`<mh-note icon="home">${t('ownWidgets.atHome')}</mh-note>` : html`<div class="actions"><mh-button variant="tonal" @click=${() => this.go({ kind: 'import' })}><mh-icon name="download"></mh-icon>${t('ownWidgets.add')}</mh-button></div>
      <mh-note icon="code">${t('ownWidgets.makeHere')}</mh-note>${this.renderMore()}`}`;
  }

  /** The way to widgets of other people: only a link, and nothing comes in from there by itself. */
  private renderMore(): TemplateResult | typeof nothing {
    const { t } = this;
    return WIDGET_FORM_READY ? html`<div class="gallery more-widgets"><p>${t('gallery.widgetsLead')}</p>
      <a class="link" href=${GALLERY_WIDGETS_URL} target="_blank" rel="noopener noreferrer">${t('gallery.widgets')}<span class="unseen">${t('gallery.newTab')}</span><mh-icon name="open_in_new"></mh-icon></a></div>` : nothing;
  }

  // ----- taking one in -----

  /** Reads a code, or the text of a file. A good one folds away, so what the widget wants is in sight; a wrong code stays, to see what is wrong with it. */
  private check(text: string, file: string | null = null): void {
    // letter by letter only the first can bring something new: whoever corrects a code stays where the letters are
    const typing = file === null && !this.pasting && this.parsed !== null;
    this.pasting = false;
    this.text = file === null ? text : '';
    const parsed = text.trim() === '' ? null : fromWidgetCode(text);
    this.given = parsed?.ok ? { start: file ?? text.trim().slice(0, START), file: file !== null } : null;
    if (this.given) this.focusOn('.checked', '.given');
    if (parsed?.ok === false && !typing) this.refuse(parsed.reason);
    else this.parsed = parsed;
  }

  /** Says why something cannot be read. That stands under the field, which is as tall as what is in it. */
  private refuse(reason: Refused): void {
    this.parsed = { ok: false, reason };
    void this.updateComplete.then(async () => {
      await this.shadowRoot?.querySelector('mh-text-field')?.updateComplete;
      this.bring('[role="alert"]');
    });
  }

  private onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const chosen = input.files?.[0];
    input.value = '';
    if (!chosen) return;
    if (chosen.size > WIDGET_FILE_LIMIT * 2) { this.refuse('too-big'); return; }
    const reader = new FileReader();
    reader.onload = () => { this.check(typeof reader.result === 'string' ? reader.result : '', chosen.name); };
    reader.onerror = () => { this.refuse('damaged'); };
    reader.readAsText(chosen);
  }

  /** One thing a widget wants; `marked` stands out by its colour and its icon. */
  private renderWant({ icon, text, help }: Pick<PermissionLine, 'icon' | 'text' | 'help'>, marked: boolean): TemplateResult {
    return html`<li class=${marked ? 'marked' : nothing}><mh-icon name=${marked ? 'warning' : icon} ?filled=${marked}></mh-icon><span><b>${text}</b>${help ? html`<small>${help}</small>` : nothing}</span></li>`;
  }

  /** What a widget of version 2 wants, a line for each thing, and what it never gets. */
  private renderWants(widget: WidgetFile): TemplateResult {
    const { t } = this;
    const { wants, never } = describePermissions(widget, t);
    return html`<h3 class="group">${t('ownWidgets.wants')}</h3><ul class="results wants">
      ${wants.map((line) => this.renderWant(line, line.marked ?? false))}
      ${never.map((line) => html`<li class="no"><mh-icon name="block"></mh-icon><span><span class="unseen">${t('ownWidgets.wants.no')} </span>${line}</span></li>`)}
    </ul>`;
  }

  /** What the widget may do, before it is taken in. */
  private renderMay(widget: WidgetFile): TemplateResult {
    if (widget.version === 2) return this.renderWants(widget);
    const { t } = this;
    const kinds = chosenKinds(widget);
    return html`<h3 class="group">${t('ownWidgets.may')}</h3><ul class="may">
      ${kinds.devices > 0 ? html`<li class="yes"><mh-icon name="check_circle" filled></mh-icon><span>${t('ownWidgets.mayRead', { n: kinds.devices })}</span></li>
        <li class="yes"><mh-icon name="check_circle" filled></mh-icon><span>${t('ownWidgets.mayControl')}</span></li>` : html`<li class="yes"><mh-icon name="check_circle" filled></mh-icon><span>${t('ownWidgets.mayNothing')}</span></li>`}
      ${kinds.flows > 0 ? html`<li class="yes"><mh-icon name="check_circle" filled></mh-icon><span>${t('ownWidgets.mayFlows', { n: kinds.flows })}</span></li>` : nothing}
      <li class="no"><mh-icon name="block"></mh-icon><span>${t('ownWidgets.mayNot')}</span></li>
    </ul>`;
  }

  /** The version of a widget, after the one it takes the place of, how large its file is, and the sizes it can have. */
  private aboutOf(widget: WidgetFile, was: WidgetFile | undefined): string {
    const { t } = this;
    const { cols, rows, panel } = spanOf(widget);
    const [from, to] = [across(cols[0], rows[0]), across(cols[1], rows[1])];
    const span = from === to ? from : t('ownWidgets.span', { from, to });
    const size = Math.max(1, Math.round(JSON.stringify(widget).length / 1000));
    const version = was && renumbered(was, widget) ? t('ownWidgets.update.versions', { from: was.widgetVersion, to: widget.widgetVersion }) : widget.widgetVersion || '–';
    return t('tile.join', { a: t('ownWidgets.about', { version, size }), b: panel ? t('ownWidgets.spanPanel', { size: span }) : span });
  }

  /** Why a widget cannot be taken in now; null when it can. */
  private refusal(widget: WidgetFile, known: boolean): MessageKey | null {
    if ([...permissionsOf(widget)].some((one) => NOT_YET.has(one))) return 'ownWidgets.tooNew';
    if (widget.version > this.latest) return 'ownWidgets.oldApp';
    // it could not keep anything, and would read what is there of an earlier one as soon as the hub can, without a question
    if (this.noStores && permissionsOf(widget).has('storage')) return 'ownWidgets.noStores';
    return !known && this.widgets.length >= MAX_WIDGETS ? 'ownWidgets.full' : null;
  }

  /** Where a widget that is new to the house will run: nowhere yet, or at once on the tiles that one with its id left. */
  private whereItRuns(widget: WidgetFile): string {
    const { id } = widget;
    const draws = this.kindsOf(widget).length > 0;
    const n = draws ? this.named(id) : this.placed(id);
    return n === 0 ? this.t(draws ? 'ownWidgets.drawsWhere' : 'ownWidgets.runsLater') : n === 1 ? this.t('ownWidgets.runsNowOne', { id }) : this.t('ownWidgets.runsNow', { n, id });
  }

  /**
   * The storage that a widget would read once it comes in: what the one with its id kept, also when that was taken out of
   * the house, or the storage out of the settings, from where it can be put back. What is closed it cannot read. Null as
   * long as nobody knows.
   */
  private storesFor(widget: WidgetFile): readonly StoreInfo[] | null {
    if (!permissionsOf(widget).has('storage')) return [];
    return this.stores?.filter((one) => one.widget === `own:${widget.id}` && !one.closed) ?? null;
  }

  /** Whether a widget goes on with that storage, unless somebody chooses otherwise: only as the next version of what it was. */
  private storesChoice({ id }: WidgetFile, old: WidgetFile | undefined): 'keep' | 'new' {
    return this.chosen ?? (!old || this.from(id) === 'house' ? 'new' : 'keep');
  }

  /** Asks whether a widget may read what is there; the choice is for all of it. */
  private renderStorage(widget: WidgetFile, old: WidgetFile | undefined): TemplateResult | typeof nothing {
    const { t } = this;
    const stores = this.storesFor(widget);
    if (stores === null) return html`<p class="help" role="status">${t('widget.reading')}</p>`;
    const [first] = stores;
    if (!first) return nothing;
    const bytes = stores.reduce((all, one) => all + one.bytes, 0);
    // without a widget that kept it nobody knows whose it was, and it is not of the one that wants to come in
    const name = storeName(first, t, () => old && this.name(old));
    const question = t(old ? 'ownWidgets.update.store' : 'ownWidgets.update.storeLeft', {
      name: stores.length > 1 ? t('files.andMore', { first: name, count: stores.length - 1 }) : name, size: bytes === 0 ? 0 : Math.max(1, Math.round(bytes / 1024)),
    });
    const value = this.storesChoice(widget, old);
    return html`<div class="storage"><p aria-hidden="true">${question}</p>
      <mh-radio-list label=${question} .value=${value} .options=${[{ id: 'keep', label: t('ownWidgets.update.keep') }, { id: 'new', label: t('ownWidgets.update.fresh') }]}
        @change=${(e: CustomEvent<{ value: 'keep' | 'new' }>) => { e.stopPropagation(); this.chosen = e.detail.value; }}></mh-radio-list>
      ${value === 'new' ? html`<p role="status">${t('ownWidgets.update.freshHelp')}</p>` : nothing}</div>`;
  }

  /** Takes a widget in, with what was chosen for the storage it finds there. */
  private install(widget: WidgetFile, old: WidgetFile | undefined): void {
    const stores = this.storesFor(widget);
    if (stores === null) return;
    this.emit('install-widget', { widget, ...(stores.length > 0 ? { stores: this.storesChoice(widget, old) } : {}) } satisfies InstallWidget);
    this.go({ kind: 'list', added: widget.id });
  }

  /** What happens to the widget the house has. What has to be answered before the new version can come in belongs here: between what it wants and the button. */
  private renderUpdate(old: WidgetFile, next: WidgetFile): TemplateResult {
    const { t } = this;
    const may = permissionsOf(next);
    const less = this.kindsOf(old).filter((kind) => !drawsKinds(next).includes(kind) && (this.faces?.[kind] === old.id || this.drawn(old.id, kind) > 0));
    const away = permissionsOf(old).has('storage-away') && !may.has('storage-away');
    // what is no longer drawn has a sentence of its own
    const guards = this.guards(old.id, this.kindsOf(next));
    const names = guards.length > MOST_NAMES ? t('ownWidgets.update.guardsMore', { names: guards.slice(0, MOST_NAMES).join(', '), count: guards.length - MOST_NAMES }) : new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(guards);
    return html`<mh-note icon="info">${t('ownWidgets.replaces')}</mh-note>
      ${guards.length > 0 ? html`<mh-note class="guards" icon="shield">${t('ownWidgets.update.guards', { names })}</mh-note>` : nothing}
      ${less.length > 0 ? html`<mh-note icon="info">${this.saysKinds(less, 'ownWidgets.update.drawsLess')}</mh-note>` : nothing}
      ${away ? html`<mh-note icon="cloud_off">${t(may.has('control') || may.has('flows') ? 'ownWidgets.update.awayOff' : 'ownWidgets.update.awayGone')}</mh-note>` : nothing}
      ${this.renderStorage(next, old)}`;
  }

  private renderChecked(widget: WidgetFile): TemplateResult {
    const { t } = this;
    const name = this.name(widget);
    const old = this.widgets.find((other) => other.id === widget.id);
    const more = old ? newWants(old, widget, t) : [];
    const kinds = this.kindsOf(widget);
    // a kind that came is new, but nothing draws it until somebody chooses that
    const came = old ? kinds.filter((kind) => !drawsKinds(old).includes(kind)) : [];
    const refusal = this.refusal(widget, old !== undefined);
    const install = !old ? 'ownWidgets.install' : more.length > 0 ? 'ownWidgets.update.allow' : renumbered(old, widget) ? 'ownWidgets.update.do' : 'ownWidgets.replace';
    return html`<div class="checked" role="group" aria-label=${name} tabindex="-1">
      <div class="list"><div class="row"><span class="row-main"><span class="icon"><mh-icon name=${iconOf(widget)}></mh-icon></span>
        <span class="text">${name}<small class="about">${this.aboutOf(widget, old)}</small>${kinds.length > 0 ? html`<small class="draws">${this.saysKinds(kinds)}</small>` : nothing}${this.renderOther()}</span></span></div></div>
      ${more.length + came.length > 0 ? html`<h3 class="group">${t('ownWidgets.update.more')}</h3><ul class="results wants more">${more.map((line) => this.renderWant(line, true))}${came.length > 0 ? this.renderWant({ icon: 'widgets', text: this.saysKinds(came), help: '' }, false) : nothing}</ul>` : nothing}
      ${this.renderMay(widget)}
      ${refusal ? html`<mh-note icon="warning" tone="error">${t(refusal)}</mh-note>`
        : old ? this.renderUpdate(old, widget) : html`<mh-note icon="person">${t('ownWidgets.trust')} ${this.whereItRuns(widget)}</mh-note>${this.renderStorage(widget, undefined)}`}
      ${kinds.length > 0 && !refusal ? html`<mh-note icon="info">${t('tileWidget.maker')}</mh-note>` : nothing}
      ${this.heldHere && !refusal ? html`<mh-note icon="shield">${t('ownWidgets.heldHere')}</mh-note>` : nothing}
      <div class="actions"><mh-button class="see-code" variant="tonal" @click=${() => this.openWorkbench({ widget, read: true })}><mh-icon name="code"></mh-icon>${t('ownWidgets.seeCode')}</mh-button>
        ${refusal ? nothing : html`<mh-button ?disabled=${this.storesFor(widget) === null} @click=${() => this.install(widget, old)}>${t(install)}</mh-button>`}</div>
    </div>`;
  }

  private renderImport(): TemplateResult {
    const { t, given, parsed: result } = this;
    const reasons = { 'not-a-widget': 'ownWidgets.notWidget', 'too-new': 'ownWidgets.tooNew', 'too-big': 'ownWidgets.tooBig', 'bad-field': 'ownWidgets.badField', 'damaged': 'ownWidgets.damaged' } as const;
    if (given && result?.ok) {
      return html`<div class="row given"><mh-icon name=${given.file ? 'upload' : 'content_copy'}></mh-icon><span class="start ${given.file ? '' : 'typed'}">${given.start}</span>
          <mh-button variant="text" @click=${() => { this.startOver(); this.focusOn('mh-text-field'); }}>${t('ownWidgets.otherCode')}</mh-button></div>
        ${this.renderChecked(result.widget)}`;
    }
    return html`<mh-text-field label=${t('ownWidgets.paste')} multiline .value=${this.text} @paste=${() => { this.pasting = true; }}
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.check(e.detail.value); }}></mh-text-field>
      <mh-button variant="tonal" @click=${() => this.shadowRoot?.querySelector<HTMLInputElement>('input[type="file"]')?.click()}><mh-icon name="upload"></mh-icon>${t('ownWidgets.file')}</mh-button>
      <input type="file" accept=".json,application/json" hidden tabindex="-1" aria-hidden="true" @change=${(e: Event) => { e.stopPropagation(); this.onFile(e); }}>
      ${result === null || result.ok ? nothing : html`<mh-note icon="error" tone="error" role="alert">${t(reasons[result.reason])}</mh-note>`}`;
  }

  // ----- sharing one -----

  private async copy(widget: WidgetFile): Promise<void> {
    try {
      await navigator.clipboard.writeText(toWidgetCode(widget));
      this.emit('told', this.t('ownWidgets.copied'));
    } catch {
      const text = this.shadowRoot?.querySelector('.code');
      if (!text) return;
      const range = document.createRange();
      range.selectNodeContents(text);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    }
  }

  private download(widget: WidgetFile): void {
    const fileName = `${widget.id}.widget.json`;
    const url = URL.createObjectURL(new Blob([toWidgetFileText(widget)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    this.emit('told', this.t('ownWidgets.saved', { file: fileName }));
  }

  /** The code on the clipboard and the form of the gallery beside this page: sending it is done there, by hand. */
  private submit(widget: WidgetFile): void {
    const code = toWidgetCode(widget);
    const form = widgetForm(this.name(widget), code);
    this.unsent = null;
    if (form.kind === 'too-big') { this.unsent = 'workbench.submitBig'; return; }
    const copied = copyText(code, this.shadowRoot!);
    // at once: a browser opens a tab only right after a press
    window.open(form.url, '_blank', 'noopener');
    void copied.then((isCopied) => {
      if (isCopied) this.emit('told', this.t('ownWidgets.copied'));
      // a short code is in the form already
      else if (form.kind === 'name-only') this.unsent = 'workbench.submitNotCopied';
    });
  }

  /** What becomes of the tiles that a widget draws when it goes; empty when it draws none. */
  private saysDrawn(widget: WidgetFile): string {
    const n = this.kindsOf(widget).length > 0 ? this.drawn(widget.id) : 0;
    return n === 0 ? '' : n === 1 ? this.t('ownWidgets.removeDrawsOne') : this.t('ownWidgets.removeDraws', { n });
  }

  /** The same, with the tiles that it is itself. */
  private goesFrom(widget: WidgetFile): string {
    const [n, drawn] = [this.placed(widget.id), this.saysDrawn(widget)];
    return [n > 0 || drawn === '' ? this.t('ownWidgets.removeText', { n }) : '', drawn].filter(Boolean).join(' ');
  }

  private renderDrawn(widget: WidgetFile): TemplateResult | typeof nothing {
    const drawn = this.saysDrawn(widget);
    return drawn === '' ? nothing : html`<p class="help">${drawn}</p>`;
  }

  private renderShare(id: string): TemplateResult {
    const { t } = this;
    const widget = this.widgets.find((item) => item.id === id);
    if (!widget) return this.renderList();
    return html`<div class="code">${toWidgetCode(widget)}</div>
      <div class="actions">
        <mh-button variant="tonal" @click=${() => { void this.copy(widget); }}><mh-icon name="content_copy"></mh-icon>${t('ownWidgets.copy')}</mh-button>
        <mh-button variant="tonal" @click=${() => this.download(widget)}><mh-icon name="download"></mh-icon>${t('ownWidgets.saveFile')}</mh-button>
        ${WIDGET_FORM_READY && this.from(id) === 'house' ? html`<mh-button variant="tonal" label=${t('tile.join', { a: t('workbench.submit'), b: t('workbench.submitSay') })} @click=${() => this.submit(widget)}><mh-icon name="share"></mh-icon>${t('workbench.submit')}</mh-button>` : nothing}
      </div>
      ${this.unsent ? html`<mh-note icon="error" tone="error" role="alert">${t(this.unsent)}</mh-note>` : nothing}
      ${this.renderMay(widget)}
      ${this.workbench === 'read' ? nothing : html`${this.renderDrawn(widget)}<mh-button variant="danger" @click=${() => { this.emit('remove-widget', { widget, goes: this.goesFrom(widget) } satisfies RemoveWidget); this.go({ kind: 'list' }); }}><mh-icon name="delete"></mh-icon>${t('ownWidgets.remove')}</mh-button>`}`;
  }

  override render() {
    switch (this.stand.kind) {
      case 'import': return this.workbench === 'read' ? this.renderList() : this.renderImport();
      case 'share': return this.renderShare(this.stand.id);
      default: return this.renderList();
    }
  }
}

if (!customElements.get('mh-own-widgets')) customElements.define('mh-own-widgets', MhOwnWidgets);

declare global {
  interface HTMLElementTagNameMap { 'mh-own-widgets': MhOwnWidgets }
}
