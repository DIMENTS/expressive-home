import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { t as dutch, type Language, type MessageKey, type Translate } from '../../i18n';
import { TEMPLATE_KINDS, type TemplateKind } from '../../templates/types';
import { WIDGET_PERMISSIONS, type WidgetPermission } from '../../widgets/permissions';
import type { SettingType } from '../../widgets/settings';
import { ASKS, MAX_DEVICES, MAX_SETTINGS, settingTypes, WIDGET_KINDS, widgetText, type ParsedWidget, type WidgetSettingFile, type WidgetSpan, type WidgetText } from '../../widgets/widget-file';
import {
  addSetting, choiceLines, choicesFrom, moveSetting, parsedWork, setAbout, setDraws, setPermission, setSetting, toFormat2, type AboutFields, type Work,
} from '../../widgets/workbench/work';
import { PHONE_MAX_PX } from '../breakpoints';
import { parseNumberInput } from '../model/device-view';
import type { MenuItem } from '../parts/menu';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles, tickRowStyles } from './panel-styles';
import '../parts/button';
import '../parts/choice-group';
import '../parts/float-menu';
import '../parts/fold-row';
import '../parts/icon';
import '../parts/note';
import '../parts/stepper';
import '../parts/switch';
import '../parts/text-field';

type Raw = Record<string, unknown>;
type Choices = NonNullable<WidgetSettingFile['values']>;
interface Option { id: string; label: string; disabled?: boolean }
/** One thing to fill in. `of`: the setting it belongs to, that its name says too. `wrong`: the file cannot have what it says now. */
interface Field { key: string; label: string; of?: string; wrong?: boolean; help?: string }

const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const stringOf = (value: unknown): string => (typeof value === 'string' ? value : '');
/** A text as a file may have written it: also a plain one, that counts for both languages. */
export const textsIn = (value: unknown): WidgetText =>
  (isRecord(value) ? Object.fromEntries((['en', 'nl'] as const).flatMap((language) => (typeof value[language] === 'string' ? [[language, value[language]]] : []))) : typeof value === 'string' ? { en: value } : {});
/** That text with another one in a language; an empty one goes. */
function withText(value: unknown, language: Language, text: string): WidgetText {
  const { [language]: _, ...rest } = textsIn(value);
  return text === '' ? rest : { ...rest, [language]: text };
}

/** The most characters a file keeps of a name or a title, of what it is, of an id and a version, and of a text to begin with. */
const MOST = { name: 60, about: 200, id: 40, version: 20, start: 500 } as const;
/** The languages of a text, in the order they are asked for. */
const LANGUAGES = [{ language: 'nl', at: 'Nl' }, { language: 'en', at: 'En' }] as const;
const SPAN = { cols: { most: 4, from: 'workbench.form.colsFrom', to: 'workbench.form.colsTo' }, rows: { most: 3, from: 'workbench.form.rowsFrom', to: 'workbench.form.rowsTo' } } as const;
const FILES = ['image', 'font', 'icon'] as const;
/** The setting another one belongs to: the field that names it is the kind of setting it names. */
const BELONGS: Partial<Record<string, 'device' | 'zone'>> = { capability: 'device', class: 'zone' };

/** The sizes in a file, with what a file means where it says nothing right. */
function spanIn(raw: Raw): WidgetSpan {
  const given = isRecord(raw['sizes']) ? raw['sizes'] : {};
  const range = (name: 'cols' | 'rows'): readonly [number, number] => {
    const [least, most] = Array.isArray(given[name]) ? given[name] as unknown[] : [];
    const right = [least, most].every((one) => Number.isInteger(one) && (one as number) >= 1 && (one as number) <= SPAN[name].most) && (least as number) <= (most as number);
    return right ? [least as number, most as number] : [1, SPAN[name].most];
  };
  return { cols: range('cols'), rows: range('rows'), panel: given['panel'] === true, full: given['full'] === true } as WidgetSpan;
}

/**
 * A widget in the making as a form, for who does not write a file: what it is called, its sizes, what it may do, and what
 * its user chooses. It shows the piece of work as it is, also when that is not right yet, and reports every change as
 * `work` { work }, a new piece of work. What cannot be read as it is typed, such as half a number, waits in its field.
 */
export class MhWidgetForm extends LitElement {
  static override properties = { work: { attribute: false }, t: { attribute: false }, readonly: { type: Boolean }, typed: { state: true }, unfolded: { state: true } };

  declare work: Work;
  declare t: Translate;
  /** Everything can be read, and nothing changes. */
  declare readonly: boolean;
  /** What stands in a field as it was typed, where the file has it in another way; `waits`: the file does not have it yet. */
  private declare typed: Readonly<Record<string, { text: string; waits: boolean }>>;
  /** The kinds of tiles are there to choose. */
  private declare unfolded: boolean;
  /** The last piece of work it made itself: any other comes from elsewhere. */
  private own: Work | null = null;
  /** The setting that is getting another name now, and those that belong to it. */
  private renaming: { index: number; along: number[] } | null = null;
  /**
   * The choices of a setting as they were, by its place in the list: a line that is cut, or that is another one for as long as
   * somebody types, has the title in the other language back once it is there again.
   */
  private were: Record<number, Choices> = {};
  /** What the file is now, or what is wrong with it. */
  private parsed: ParsedWidget | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.readonly = false;
    this.typed = {};
    this.unfolded = false;
    this.addEventListener('focusout', () => {
      this.renaming = null;
      const waiting = Object.entries(this.typed).filter(([, { waits }]) => waits);
      if (waiting.length < Object.keys(this.typed).length) this.typed = Object.fromEntries(waiting);
    });
  }

  static override styles = [sharedStyles, panelStyles, tickRowStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-24); color: var(--c-on-surface); }
    .two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-8) var(--space-12); align-items: start; }
    .wide { grid-column: 1 / -1; }
    .field { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-6); min-width: 0; }
    .name { margin-left: var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-strong); color: var(--field-label-fg); }
    .switch { display: flex; align-items: center; gap: var(--space-12); min-height: var(--target-min); }
    .switch .name { flex: 1; min-width: 0; }
    .choice { padding-bottom: var(--space-8); }
    .select {
      position: relative; display: grid; border-radius: var(--field-radius); background: var(--field-bg); color: var(--field-fg);
      box-shadow: inset 0 0 0 var(--field-outline-width) transparent; transition: box-shadow var(--motion-effects);
    }
    .select:focus-within { box-shadow: inset 0 0 0 var(--field-outline-width) var(--field-focus); }
    .select.wrong { box-shadow: inset 0 0 0 var(--field-outline-width) var(--field-error); }
    select {
      all: unset; box-sizing: border-box; cursor: pointer; min-width: 0; height: var(--field-height); padding: 0 calc(var(--space-14) + var(--icon-m) + var(--space-8)) 0 var(--space-16);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--type-body-l-size); line-height: var(--field-height);
    }
    select:focus-visible { outline: none; }
    option { background: var(--field-list-bg); color: var(--c-on-surface); }
    .select mh-icon { position: absolute; right: var(--space-14); top: calc((100% - var(--icon-m)) / 2); pointer-events: none; color: var(--field-label-fg); --icon-size: var(--icon-m); }
    .said { margin: 0 0 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .said.wrong, .status p { color: var(--field-error); }
    .status p { display: flex; gap: var(--space-8); margin: var(--space-8) var(--space-4) 0; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); --icon-size: var(--icon-s); }
    .check .label { overflow-wrap: anywhere; }
    .check[aria-disabled="true"] { cursor: default; background: var(--sheet-row-bg); }
    .said.why { margin-top: var(--space-8); }
    .convert { margin-top: var(--space-12); }
    .cards { display: grid; gap: var(--space-12); margin-bottom: var(--space-12); }
    .card { padding: var(--space-8) var(--space-16) var(--space-16); border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); --field-bg: var(--c-surface); --choice-bg: var(--c-surface); }
    .head { display: flex; align-items: center; min-height: var(--target-min); margin-bottom: var(--space-4); }
    h4 { flex: 1; min-width: 0; margin: 0 0 0 var(--space-4); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; }
    .read { margin: 0 var(--space-4); min-width: 0; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); overflow-wrap: anywhere; }
    .read .name { display: block; margin: 0; }
    .read .is { white-space: pre-wrap; }
    @media (width < ${PHONE_MAX_PX}px) { .two { grid-template-columns: minmax(0, 1fr); } }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('work') || !this.work) return;
    if (this.work !== this.own) {
      this.typed = {};
      this.were = {};
      this.renaming = null;
    }
    this.parsed = parsedWork(this.work);
  }

  /** Goes on at a setting, counted from 0, and shows it. */
  async goTo(index: number): Promise<void> {
    await this.focusOn(`[data-setting="${index}"] ${this.readonly ? 'h4' : 'mh-text-field:not([disabled])'}`);
  }

  /** The first field that is wrong, as reading the file names it. */
  private get wrong(): string {
    return (this.parsed?.ok === false && this.parsed.field) || '';
  }

  protected override updated(): void {
    // only once its options are there can a list show which one it is
    for (const select of this.shadowRoot!.querySelectorAll('select')) select.value = select.dataset['value']!;
  }

  // --- what it changes --------------------------------------------------------------------------------------------------

  private change(work: Work): void {
    // what was chosen and cannot be goes back to what it was
    if (this.readonly || work === this.work) { this.requestUpdate(); return; }
    this.own = work;
    this.work = work;
    this.dispatchEvent(new CustomEvent('work', { detail: { work }, bubbles: true, composed: true }));
  }

  private about(change: Partial<AboutFields>): void {
    this.change(setAbout(this.work, change));
  }

  /** The least or the most columns or rows; the other end goes along where it has to. */
  private span(name: 'cols' | 'rows', end: 0 | 1, to: number): void {
    const { [name]: [least, most], ...rest } = spanIn(this.work.raw);
    this.sizes({ ...rest, [name]: end === 0 ? [to, Math.max(to, most)] : [Math.min(least, to), to] } as unknown as WidgetSpan);
  }

  private sizes(sizes: WidgetSpan): void {
    const was = this.work.raw['sizes'];
    this.about({ sizes: { ...(isRecord(was) ? was : {}), ...sizes } });
  }

  private set(index: number, change: Partial<WidgetSettingFile>): void {
    this.change(setSetting(this.work, index, change));
  }

  /** Another name in the code; the settings that belong to it go along, all the time that it is typed. */
  private rename(index: number, id: string): void {
    const settings = this.settings();
    const { id: was, type } = settings[index]!;
    if (this.renaming?.index !== index) {
      const only = settings.filter((one) => one['id'] === was).length === 1;
      this.renaming = { index, along: settings.flatMap((one, at) => (only && at !== index && BELONGS[stringOf(one['type'])] === type && one[stringOf(type)] === was ? [at] : [])) };
    }
    this.change(this.renaming.along.reduce((work, at) => setSetting(work, at, { [stringOf(type)]: id }), setSetting(this.work, index, { id })));
  }

  /** Other choices from their lines. */
  private choices(index: number, lines: string, now: Choices): void {
    const { language } = this.t;
    const were = [...now, ...(this.were[index] ?? []).filter(({ id }) => !now.some((one) => one.id === id))];
    this.were = { ...this.were, [index]: were };
    this.set(index, { values: choicesFrom(lines, language, were) });
  }

  private write(key: string, text: string, waits: boolean): void {
    this.typed = { ...this.typed, [key]: { text, waits } };
  }

  // --- the list of settings ---------------------------------------------------------------------------------------------

  /** The settings as the file has them; what is no setting at all stands there as an empty one. */
  private settings(): Raw[] {
    const { settings } = this.work.raw;
    return Array.isArray(settings) ? settings.map((one) => (isRecord(one) ? one : {})) : [];
  }

  /** What a setting is called: its title, or what it has of a name. */
  private titleOf(setting: Raw): string {
    const type = stringOf(setting['type']);
    return widgetText(textsIn(setting['title']), this.t.language).trim() || stringOf(setting['id']) || (this.types().includes(type as SettingType) ? this.typeName(type) : type);
  }

  private types(): readonly SettingType[] {
    return settingTypes(this.work.raw['version'] === 2 ? 2 : 1);
  }

  private typeName(type: string): string {
    return this.t(`workbench.type.${type}` as MessageKey);
  }

  /** What stands in the fields belongs to a place in the list: when the places change, it goes. */
  private relist(work: Work): void {
    this.renaming = null;
    this.typed = {};
    this.were = {};
    this.change(work);
  }

  private async move(index: number, by: -1 | 1): Promise<void> {
    this.relist(moveSetting(this.work, index, by));
    const at = index + by;
    const last = this.settings().length - 1;
    await this.focusOn(`[data-setting="${at}"] [data-act="${by === -1 ? (at === 0 ? 'down' : 'up') : at === last ? 'up' : 'down'}"]`);
  }

  private async takeOut(index: number): Promise<void> {
    this.relist(setSetting(this.work, index, null));
    const { length } = this.settings();
    await this.focusOn(length === 0 ? '.add' : `[data-setting="${Math.min(index, length - 1)}"] [data-act="remove"]`);
  }

  private async add(opener: HTMLElement): Promise<void> {
    const { t } = this;
    const items: MenuItem[] = this.kinds(null).map(({ id, label, disabled }) => ({ id, label, checked: null, ...(disabled ? { disabled } : {}) }));
    const type = await this.shadowRoot!.querySelector('mh-float-menu')!.ask(opener, t('workbench.form.add'), [{ kind: 'items', id: 'types', title: '', items }]);
    if (type === null) return;
    const at = this.settings().length;
    this.change(addSetting(this.work, type as SettingType));
    if (this.settings().length > at) await this.focusOn(`[data-field="${at}-title-${t.language}"] mh-text-field`);
  }

  private async convert(): Promise<void> {
    this.change(toFormat2(this.work));
    await this.focusOn('[data-field="cols-0"] mh-choice-group');
  }

  private async focusOn(selector: string): Promise<void> {
    await this.updateComplete;
    const element = this.shadowRoot?.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>(selector);
    await element?.updateComplete;
    element?.focus();
  }

  /** The kinds of settings there are here; a store is there once at most. */
  private kinds(index: number | null): Option[] {
    const store = this.settings().some((one, at) => at !== index && one['type'] === 'store');
    return this.types().map((id) => ({ id, label: this.typeName(id), ...(id === 'store' && store ? { disabled: true } : {}) }));
  }

  // --- one field --------------------------------------------------------------------------------------------------------

  private nameOf({ label, of }: Field): string {
    return of === undefined ? label : this.t('tile.join', { a: label, b: of });
  }

  private renderName({ label }: Field): TemplateResult {
    return html`<span class="name" aria-hidden="true">${label}</span>`;
  }

  private wrongText({ wrong, help, label }: Field): string {
    return wrong ? help ?? this.t('workbench.problem.field', { field: label }) : help ?? '';
  }

  private renderRead({ label }: Field, text: string): TemplateResult {
    return html`<p class="read"><span class="name">${label}</span> <span class="is">${text.trim() === '' ? this.t('template.option.none') : text}</span></p>`;
  }

  private renderText(field: Field, value: string, write: (text: string) => void, { most = 0, decimals = false, multiline = false, off = false } = {}): TemplateResult {
    if (this.readonly) return this.renderRead(field, value);
    const alone = field.of === undefined;
    // the text field shows the name of a field that stands on its own; of a setting it only knows it
    return html`<div class="field ${multiline && !alone ? 'wide' : ''}" data-field=${field.key}>${alone ? nothing : this.renderName(field)}
      <mh-text-field label=${this.nameOf(field)} ?hideLabel=${!alone} .value=${value} .maxlength=${most} ?decimals=${decimals} ?multiline=${multiline} ?disabled=${off}
        state=${field.wrong ? 'error' : 'idle'} help=${this.wrongText(field)}
        @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); write(event.detail.value); }} @submit=${(event: Event) => event.stopPropagation()}></mh-text-field></div>`;
  }

  /** A number, that is in the file only once it is one. */
  private renderNumber(field: Field, value: unknown, write: (value: number | undefined) => void): TemplateResult {
    const { t } = this;
    const typed = this.typed[field.key];
    const shown = typeof value === 'number' ? String(value).replace('.', t.language === 'nl' ? ',' : '.') : '';
    return this.renderText({ ...field, ...(typed?.waits ? { wrong: true, help: t('panel.invalidNumber') } : {}) }, typed?.text ?? shown, (text) => {
      const number = parseNumberInput(text, t.language);
      const empty = text.trim() === '';
      this.write(field.key, text, number === null && !empty);
      if (number !== null) write(number);
      else if (empty) write(undefined);
    }, { decimals: true });
  }

  private renderSelect(field: Field, options: readonly Option[], value: string, choose: (id: string) => void): TemplateResult {
    // what it cannot be stands there as it is written
    const all = options.some(({ id }) => id === value) ? options : [...options, { id: value, label: value || this.t('template.option.none') }];
    if (this.readonly) return this.renderRead(field, all.find(({ id }) => id === value)!.label);
    return html`<div class="field" data-field=${field.key}>${this.renderName(field)}
      <div class="select ${field.wrong ? 'wrong' : ''}"><select data-value=${value} aria-label=${this.nameOf(field)} aria-invalid=${field.wrong ? 'true' : 'false'} aria-describedby=${field.wrong ? `said-${field.key}` : nothing}
        @change=${(event: Event) => { choose((event.target as HTMLSelectElement).value); this.requestUpdate(); }}>
        ${all.map((option) => html`<option value=${option.id} ?disabled=${option.disabled}>${option.label}</option>`)}
      </select><mh-icon name="keyboard_arrow_down"></mh-icon></div>
      ${field.wrong ? html`<p class="said wrong" id="said-${field.key}">${this.wrongText(field)}</p>` : nothing}</div>`;
  }

  private renderChoice(field: Field, options: readonly Option[], value: string, choose: (id: string) => void): TemplateResult {
    if (this.readonly) return this.renderRead(field, options.find(({ id }) => id === value)?.label ?? value);
    return html`<div class="field choice" data-field=${field.key}>${this.renderName(field)}
      <mh-choice-group label=${this.nameOf(field)} .options=${options} .value=${live(value)}
        @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); choose(event.detail.value); }}></mh-choice-group></div>`;
  }

  private renderSwitch(field: Field, on: boolean, turn: (on: boolean) => void, off = false): TemplateResult {
    if (this.readonly) return this.renderRead(field, this.t(on ? 'tile.on' : 'tile.off'));
    return html`<div class="switch" data-field=${field.key}>${this.renderName(field)}<mh-switch label=${this.nameOf(field)} .checked=${live(on)} ?disabled=${off}
      @change=${(event: CustomEvent<{ checked: boolean }>) => { event.stopPropagation(); turn(event.detail.checked); }}></mh-switch></div>`;
  }

  // --- the widget itself ------------------------------------------------------------------------------------------------

  /** A text in two languages, each in a field of its own. */
  private renderTexts(name: 'name' | 'description' | 'title', value: unknown, field: Omit<Field, 'label'>, write: (text: WidgetText) => void): TemplateResult[] {
    const texts = textsIn(value);
    return LANGUAGES.map(({ language, at }) => this.renderText({ ...field, key: `${field.key}-${language}`, label: this.t(`workbench.form.${name}${at}`) }, texts[language] ?? '',
      (text) => write(withText(value, language, text)), name === 'description' ? { most: MOST.about, multiline: true } : { most: MOST.name }));
  }

  private renderAbout(): TemplateResult {
    const { t, work: { raw } } = this;
    const version = stringOf(raw['widgetVersion']);
    // one that is no version is not refused, but goes
    const lost = this.parsed?.ok === true && this.parsed.widget.widgetVersion !== version;
    return html`<section><h3>${t('workbench.form.about')}</h3><div class="two">
      ${this.renderTexts('name', raw['name'], { key: 'name', wrong: this.wrong === 'name' }, (name) => this.about({ name }))}
      ${this.renderTexts('description', raw['description'], { key: 'description' }, (description) => this.about({ description }))}
      ${this.renderText({ key: 'id', label: t('workbench.form.id'), wrong: this.wrong === 'id', help: t('workbench.form.idHelp') }, stringOf(raw['id']), (id) => this.about({ id }), { most: MOST.id })}
      ${this.renderText({ key: 'version', label: t('workbench.form.version'), wrong: lost }, version, (widgetVersion) => this.about({ widgetVersion }), { most: MOST.version })}
    </div></section>`;
  }

  private renderSizes(): TemplateResult {
    const { t } = this;
    const span = spanIn(this.work.raw);
    const end = (name: 'cols' | 'rows', at: 0 | 1): TemplateResult => this.renderChoice({ key: `${name}-${at}`, label: t(SPAN[name][at === 0 ? 'from' : 'to']) },
      Array.from({ length: SPAN[name].most }, (_, index) => ({ id: String(index + 1), label: String(index + 1) })), String(span[name][at]), (id) => this.span(name, at, Number(id)));
    return html`<section><h3>${t('workbench.form.sizes')}</h3><div class="two">
      ${(['cols', 'rows'] as const).map((name) => html`${end(name, 0)}${end(name, 1)}`)}
      ${this.renderSwitch({ key: 'panel', label: t('workbench.form.panel') }, span.panel, (panel) => this.sizes({ ...span, panel }))}
      ${this.renderSwitch({ key: 'full', label: t('workbench.form.full') }, span.full, (full) => this.sizes({ ...span, full }), this.draws.length > 0 && !span.full)}
    </div></section>`;
  }

  /** The kinds of tiles it draws, as its file says. */
  private get draws(): readonly unknown[] {
    const { draws } = this.work.raw;
    return isRecord(draws) && Array.isArray(draws['kinds']) ? draws['kinds'] : [];
  }

  /** One thing of a list of which any number can be chosen. */
  private renderCheck(label: string, on: boolean, off: boolean, turn: () => void): TemplateResult {
    return html`<button type="button" class="row check" role="checkbox" aria-checked=${on ? 'true' : 'false'}
      aria-disabled=${this.readonly || off ? 'true' : nothing} @click=${() => { if (!off) turn(); }}><mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon><span
      class="label">${label}</span></button>`;
  }

  private renderDraws(): TemplateResult {
    const { t, draws } = this;
    const turn = (kind: TemplateKind): void => this.change(setDraws(this.work, TEMPLATE_KINDS.filter((one) => (one === kind) !== draws.includes(one))));
    const chosen = TEMPLATE_KINDS.filter((kind) => draws.includes(kind)).map((kind) => t(`css.kind.${kind}`)).join(', ');
    return html`<section><mh-fold-row class="draws" named icon="category" heading=${t('workbench.draws')} sub=${chosen || t('template.option.none')} ?open=${this.unfolded}
      @toggle=${(event: CustomEvent<{ open: boolean }>) => { event.stopPropagation(); this.unfolded = event.detail.open; }}>${this.unfolded ? html`<div class="two" role="group" aria-label=${t('workbench.draws')}>
        ${TEMPLATE_KINDS.map((kind) => this.renderCheck(t(`css.kind.${kind}`), draws.includes(kind), false, () => turn(kind)))}</div>` : nothing}</mh-fold-row>
      <div role="status">${draws.length > 0 ? html`<p class="said why">${t('workbench.drawsWhy')}</p>` : nothing}</div></section>`;
  }

  /** What the file refuses about its rights, that it only calls wrong: rights that cannot go together, and settings that ask for one. */
  private refused(has: ReadonlySet<unknown>): string[] {
    const { t } = this;
    const asked = new Map<WidgetPermission, string[]>();
    for (const setting of this.settings()) {
      const right = this.types().includes(setting['type'] as SettingType) ? ASKS[setting['type'] as SettingType] : undefined;
      if (right !== undefined && !has.has(right)) asked.set(right, [...(asked.get(right) ?? []), this.titleOf(setting)]);
    }
    return [
      ...(has.has('storage-away') && (has.has('control') || has.has('flows')) ? [t('workbench.form.awayNot')] : []),
      ...[...asked].map(([right, names]) => t('workbench.form.neededFor', { names: new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(names), right: t(`workbench.form.right.${right}`) })),
    ];
  }

  private renderRights(): TemplateResult {
    const { t, work } = this;
    const given = work.raw['permissions'];
    const has = new Set<unknown>(Array.isArray(given) ? given : []);
    return html`<section><h3 id="rights">${t('workbench.form.rights')}</h3>
      <div class="two" role="group" aria-labelledby="rights">${WIDGET_PERMISSIONS.map((one) =>
        this.renderCheck(t(`workbench.form.right.${one}`), has.has(one), this.draws.length > 0 && !has.has(one), () => this.change(setPermission(this.work, one, !has.has(one)))))}</div>
      <div class="status" role="status">${this.refused(has).map((text) => html`<p><mh-icon name="error" filled></mh-icon><span>${text}</span></p>`)}</div></section>`;
  }

  // --- what its user chooses --------------------------------------------------------------------------------------------

  /** The settings before one of a kind that it can belong to. */
  private earlier(index: number, type: 'device' | 'zone'): Option[] {
    return this.settings().slice(0, index).flatMap((one) => (one['type'] === type ? [{ id: stringOf(one['id']), label: this.titleOf(one) }] : []));
  }

  /** What only a kind of setting has. */
  private renderMore(setting: Raw, index: number, of: string): unknown {
    const { t } = this;
    const field = (name: string, label: MessageKey, more: Partial<Field> = {}): Field => ({ key: `${index}-${name}`, label: t(label), of, ...more });
    const put = (change: Partial<Record<keyof WidgetSettingFile, unknown>>): void => this.set(index, change as Partial<WidgetSettingFile>);
    const wrong = (name: string): boolean => this.wrong.startsWith(`settings[${index}].${name}`);
    const start = field('default', 'workbench.form.default');
    const now = setting['default'];
    const any = { id: '', label: t('workbench.form.any') };
    const kind = (): TemplateResult => this.renderSelect(field('kind', 'workbench.form.only', { wrong: wrong('kind') }), [any, ...WIDGET_KINDS.map((id) => ({ id, label: t(`ownWidgets.kind.${id}`) }))], stringOf(setting['kind']), (id) => put({ kind: id || undefined }));
    switch (setting['type']) {
      case 'text': case 'textarea': return this.renderText(start, stringOf(now), (text) => put({ default: text || undefined }), { most: MOST.start, multiline: setting['type'] === 'textarea' });
      case 'number': return html`${(['min', 'max'] as const).map((end) => this.renderNumber(field(end, `workbench.form.${end}`), setting[end], (value) => put({ [end]: value })))}
        ${this.renderNumber(start, now, (value) => put({ default: value }))}`;
      case 'checkbox': return this.renderSwitch(start, now === true, (on) => put({ default: on }));
      case 'dropdown': {
        const values: Choices = (Array.isArray(setting['values']) ? setting['values'] : []).filter(isRecord).map((one) => ({ id: stringOf(one['id']), title: textsIn(one['title']) }));
        const lines = field('values', 'workbench.form.choices', { wrong: wrong('values'), ...(wrong('values') ? {} : { help: t('workbench.form.choicesHelp') }) });
        const { language } = t;
        return html`${this.renderText(lines, this.typed[lines.key]?.text ?? choiceLines(values, language), (text) => { this.write(lines.key, text, false); this.choices(index, text, values); }, { multiline: true })}
          ${this.renderSelect(start, [{ id: '', label: t('template.option.none') }, ...values.map(({ id, title }) => ({ id, label: widgetText(title, language) || id }))], stringOf(now), (id) => put({ default: id || undefined }))}`;
      }
      case 'devices': return html`${kind()}${this.renderMost(field('max', 'workbench.form.most'), setting['max'], (max) => put({ max }))}`;
      case 'capability': return this.renderSelect(field('device', 'workbench.form.of', { wrong: wrong('device'), help: t('workbench.form.above') }), this.earlier(index, 'device'), stringOf(setting['device']), (device) => put({ device }));
      case 'class': return html`${kind()}${this.renderSelect(field('zone', 'workbench.form.of', { wrong: wrong('zone'), help: t('workbench.form.above') }), [any, ...this.earlier(index, 'zone')], stringOf(setting['zone']), (id) => put({ zone: id || undefined }))}`;
      case 'asset': return this.renderChoice(field('file', 'workbench.type.asset'), FILES.map((id) => ({ id, label: t(`workbench.form.fileKind.${id}`) })), stringOf(setting['file']) || 'image', (file) => put({ file }));
      default: return nothing;
    }
  }

  /** How many devices can be chosen at most. */
  private renderMost(field: Field, given: unknown, choose: (most: number) => void): TemplateResult {
    const { t } = this;
    const most = typeof given === 'number' ? given : MAX_DEVICES;
    if (this.readonly) return this.renderRead(field, String(most));
    const name = this.nameOf(field);
    return html`<div class="field" data-field=${field.key}>${this.renderName(field)}<mh-stepper value=${String(most)} spoken=${t('numberDialog.spoken', { name, value: most })}
      less=${t('numberDialog.lower', { name })} more=${t('numberDialog.higher', { name })} ?atLeast=${most <= 1} ?atMost=${most >= MAX_DEVICES}
      @step=${(event: CustomEvent<{ steps: number }>) => { event.stopPropagation(); choose(Math.min(MAX_DEVICES, Math.max(1, Math.round(most) + event.detail.steps))); }}></mh-stepper></div>`;
  }

  private renderSetting(setting: Raw, index: number, count: number): TemplateResult {
    const { t } = this;
    const name = this.titleOf(setting);
    const type = stringOf(setting['type']);
    const wrong = (field: string): boolean => this.wrong === `settings[${index}].${field}`;
    const act = (id: 'up' | 'down' | 'remove', icon: string, off: boolean, run: () => void): TemplateResult =>
      html`<mh-button variant="icon" data-act=${id} label=${t(`workbench.form.${id}`, { name })} ?disabled=${off} @click=${run}><mh-icon name=${icon}></mh-icon></mh-button>`;
    return html`<div class="card" role="group" aria-labelledby="setting-${index}" data-setting=${index}>
      <div class="head"><h4 id="setting-${index}" tabindex="-1">${name}</h4>${this.readonly ? nothing : html`${act('up', 'arrow_upward', index === 0, () => void this.move(index, -1))}
        ${act('down', 'arrow_downward', index === count - 1, () => void this.move(index, 1))}${act('remove', 'delete', false, () => void this.takeOut(index))}`}</div>
      <div class="two">
        ${this.renderSelect({ key: `${index}-type`, label: t('workbench.form.type'), of: name, wrong: wrong('type') }, this.kinds(index), type, (id) => this.relist(setSetting(this.work, index, { type: id as SettingType })))}
        ${this.renderText({ key: `${index}-id`, label: t('workbench.form.settingId'), of: name, wrong: wrong('id') }, stringOf(setting['id']), (id) => this.rename(index, id), { most: MOST.id, off: type === 'store' && setting['id'] === 'store' })}
        ${this.renderTexts('title', setting['title'], { key: `${index}-title`, of: name, wrong: wrong('title') }, (title) => this.set(index, { title }))}
        ${this.renderMore(setting, index, name)}
      </div></div>`;
  }

  private renderSettings(): TemplateResult {
    const { t } = this;
    const settings = this.settings();
    const full = settings.length >= MAX_SETTINGS;
    return html`<section><h3>${t('workbench.form.settings')}</h3>
      ${settings.length === 0 ? html`<p class="said none">${t('workbench.form.none')}</p>` : html`<div class="cards">${settings.map((setting, index) => this.renderSetting(setting, index, settings.length))}</div>`}
      ${this.readonly ? nothing : html`<mh-button class="add" variant="tonal" ?disabled=${full || this.draws.length > 0} @click=${(event: Event) => void this.add(event.currentTarget as HTMLElement)}><mh-icon name="add"></mh-icon>${t('workbench.form.add')}</mh-button>
        ${full ? html`<p class="said">${t('workbench.form.settingsMost', { n: MAX_SETTINGS })}</p>` : nothing}<mh-float-menu .t=${t}></mh-float-menu>`}</section>`;
  }

  override render() {
    const { t, work } = this;
    if (!work) return nothing;
    if (work.broken !== null) return html`<mh-note icon="info">${t('workbench.form.broken')}</mh-note>`;
    const { version } = work.raw;
    return html`${this.renderAbout()}
      ${version === 1 ? html`<section><mh-note icon="info">${t('workbench.form.format1')}</mh-note>
        ${this.readonly ? nothing : html`<mh-button class="convert" variant="tonal" @click=${() => void this.convert()}>${t('workbench.form.convert')}</mh-button>`}</section>` : nothing}
      ${version === 2 ? html`${this.renderDraws()}${this.renderSizes()}${this.renderRights()}` : nothing}
      ${this.renderSettings()}`;
  }
}

if (!customElements.get('mh-widget-form')) customElements.define('mh-widget-form', MhWidgetForm);

declare global {
  interface HTMLElementTagNameMap { 'mh-widget-form': MhWidgetForm }
}
