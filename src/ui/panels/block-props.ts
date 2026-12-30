import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { guardOf } from '../../controls/guard';
import type { DeviceTileSpec } from '../../dashboard/types';
import { assetName } from '../../files/resolve';
import type { SeenFile } from '../../files/types';
import type { Device } from '../../homey/types';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { blockRules, insideOf, isBlock, isControl, isOwnProp, type PropRule } from '../../templates/block-rules';
import { canBe } from '../../templates/check';
import { aboutOption, aboutProp, valueWords, type AskedFor } from '../../templates/complete';
import { askDevice, blockAt, type BlockPath, type TemplateEditor } from '../../templates/edit';
import type { TagNode } from '../../templates/markup';
import { TEMPLATE_LIMITS, type BlockKind } from '../../templates/types';
import { controlledOf, mainOf, numberOf, type ControlKind } from '../../templates/values';
import { putSlot } from '../../value-text/complete';
import { parseValueText, type Place } from '../../value-text/parse';
import type { ValueScope } from '../../value-text/scope';
import type { FilesContext, UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { ICON_LIBRARY, isLibraryIcon } from '../icons/library';
import { iconFor } from '../model/icon-for';
import { sharedStyles } from '../parts/shared-styles';
import { pickFile } from './pick-file';
import type { MhValueTextField } from './value-text-field';
import '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/icon-picker';
import '../parts/note';
import '../parts/photo';
import '../parts/switch';
import '../parts/text-field';
import './value-text-field';

/** The tile a template is shown on while it is being written; null without one. */
export type ShownOn = { spec: DeviceTileSpec; device: Device } | null;

/** What each kind of block looks like in a list. */
export const BLOCK_ICONS: Readonly<Record<BlockKind, IconName>> = {
  stack: 'view_agenda', row: 'view_column', grid: 'grid_view', layer: 'layers', spacer: 'space_bar', icon: 'category', name: 'label', state: 'chat_bubble', value: 'pin', text: 'text_fields',
  image: 'image', chart: 'show_chart', bar: 'linear_scale', ring: 'radio_button_checked', chip: 'sell', slider: 'tune', dial: 'donut_large', toggle: 'toggle_on', buttons: 'view_quilt',
};

/** What a property of a tag says as it is written; undefined without it. */
export const propOf = (node: TagNode, name: string): string | undefined => {
  const prop = node.props.find((one) => one.name === name);
  return prop && (prop.bare ? 'true' : prop.value);
};
/** The text of a block, with its values as they are written. */
export const textOf = (node: TagNode): string => node.children.map((child) => (child.type === 'text' ? child.text : '')).join('');

/** What a block is in a few words: its kind, what is chosen for it, and the text it shows. */
export function sayBlock(node: TagNode, t: Translate): { name: string; about: string; text: string } {
  const kind = node.tag as BlockKind;
  const [of, gap, size, src, icon] = ['of', 'gap', 'size', 'src', kind === 'icon' ? 'name' : 'icon'].map((name) => propOf(node, name));
  const isOwn = (kind === 'icon' || kind === 'name' || kind === 'state') && of === undefined && src === undefined && icon === undefined;
  const about = [
    of, icon && iconWords(icon, t), src && (assetName(src) ?? src), propOf(node, 'columns'),
    gap && t('template.says.gap', { size: aboutOption('gap', gap, t).toLowerCase() || gap.toUpperCase() }), size?.toUpperCase(),
  ];
  return { name: t(isOwn ? `template.is.${kind}` : `template.block.${kind}`), about: about.filter(Boolean).join(' · '), text: insideOf(kind) === 'text' ? textOf(node).trim() : '' };
}

function iconWords(name: string, t: Translate): string {
  return ICON_LIBRARY.flatMap(({ icons }) => icons).find((icon) => icon.name === name)?.[t.language] ?? name;
}

/** The devices a template asks for, as it says them. */
export const askedIn = (root: TagNode): AskedFor[] =>
  root.children.flatMap((child) => (child.type === 'tag' && child.tag === 'slot' && propOf(child, 'name') ? { name: propOf(child, 'name')!, label: propOf(child, 'label') ?? '' } : []));

/** What the house has under the name of a photo or an icon, also when that cannot lie on a tile. */
export function fileOf(files: FilesContext | undefined, ref: string, kind: 'photo' | 'icon'): SeenFile | undefined {
  const name = assetName(ref);
  return name === null ? undefined : files?.source.view().files.find((file) => file.kind === kind && (file.name === name || file.aliases.includes(name)));
}
/** Why one of someone else that looks like an alarm cannot. */
export const NO_TILE = { photo: 'tileSettings.photoOther', icon: 'template.iconOther' } as const satisfies Record<'photo' | 'icon', MessageKey>;

/** A device of the house in the words of a text, to ask for. */
export const deviceWord = (t: Translate): string => { const word = t('valueSlots.fallback'); return word.charAt(0).toLocaleUpperCase(t.locale) + word.slice(1); };

/** The blocks that show one value or are about one device; the others say it in their text, or hold blocks that do. */
const ABOUT_ONE: readonly BlockKind[] = ['icon', 'name', 'state', 'value', 'chart', 'bar', 'ring', 'slider', 'dial', 'toggle', 'buttons'];
/** What a property says when it is not there, where a word for that is among its options. */
const USUAL: Readonly<Record<string, string>> = { colour: 'auto', unit: 'normal', range: '24h' };
/** What every block can have, in the order it is shown; what only some have comes before it. */
const FOR_EVERY = ['size', 'colour', 'align', 'when', 'part'] as const;

interface Choice { id: string; label: string }

/** How a list to choose from and what is under a label look, for whoever draws such fields. */
export const fieldStyles = css`
  .field { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-6); }
  label, .label { margin-left: var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-strong); color: var(--field-label-fg); }
  .select {
    position: relative; display: grid; border-radius: var(--field-radius); background: var(--field-bg); color: var(--field-fg);
    box-shadow: inset 0 0 0 var(--field-outline-width) transparent; transition: box-shadow var(--motion-effects);
  }
  .select:focus-within { box-shadow: inset 0 0 0 var(--field-outline-width) var(--field-focus); }
  select {
    all: unset; box-sizing: border-box; cursor: pointer; min-width: 0; height: var(--field-height); padding: 0 calc(var(--space-14) + var(--icon-m) + var(--space-8)) 0 var(--space-16); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--type-body-l-size); line-height: var(--field-height);
  }
  select:focus-visible { outline: none; }
  option { background: var(--field-list-bg); color: var(--c-on-surface); }
  .select mh-icon { position: absolute; right: var(--space-14); top: calc((100% - var(--icon-m)) / 2); pointer-events: none; color: var(--field-label-fg); --icon-size: var(--icon-m); }
  .switch { display: flex; align-items: center; gap: var(--space-12); min-height: var(--target-min); }
  .switch .label { flex: 1; min-width: 0; margin-right: 0; }
`;

/**
 * What the chosen block of a template says: a field for every property it can have, with the choices in words. It changes
 * the template through its model and never leaves something in it that cannot be read: what is typed waits until it can.
 */
export class MhBlockProps extends LitElement {
  static override properties = {
    editor: { attribute: false }, path: { attribute: false }, ctx: { attribute: false }, scope: { attribute: false }, device: { attribute: false },
    typed: { state: true }, asks: { state: true }, picking: { state: true }, full: { state: true }, refused: { state: true },
  };

  declare editor: TemplateEditor;
  /** The block that is chosen; a face has nothing to say here. */
  declare path: BlockPath;
  declare ctx: UiContext;
  /** What a text with values knows on the tile it is shown on. */
  declare scope: ValueScope | null;
  declare device: ShownOn;
  /** What stands in the fields that are typed in, by property, whether or not the template has it. */
  private declare typed: Readonly<Record<string, string>>;
  /** It is there on a condition that is still to be typed. */
  private declare asks: boolean;
  /** The icons to choose from are open. */
  private declare picking: boolean;
  /** Another device was asked for than there can be. */
  private declare full: boolean;
  /** The name of a file that was chosen and cannot lie on a tile. */
  private declare refused: string | null;

  private stop: (() => void) | null = null;
  /** What is chosen in each list; that can only be told to it once it has its options. */
  private readonly chosen = new Map<string, string>();
  /** The change comes from here, so what is typed stays as it is. */
  private changing = false;

  constructor() {
    super();
    this.path = [];
    this.scope = null;
    this.device = null;
    this.typed = {};
    this.asks = false;
    this.picking = false;
    this.full = false;
    this.refused = null;
  }

  static override styles = [sharedStyles, fieldStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); align-content: start; }
    h3 { display: flex; align-items: center; gap: var(--space-10); margin: 0; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); --icon-size: var(--icon-m); }
    h3 mh-icon { color: var(--c-primary); }
    .picture {
      display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-12); min-height: var(--field-height); padding: var(--space-6) var(--space-12) var(--space-6) var(--space-16);
      border-radius: var(--field-radius); background: var(--field-bg); color: var(--field-fg); --icon-size: var(--icon-l);
    }
    .picture .what { flex: 1 1 var(--target-min); min-width: 0; overflow-wrap: anywhere; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
    .photo { flex: none; width: var(--sheet-row-height); height: var(--sheet-row-height); overflow: hidden; border-radius: var(--shape-md); }
    .help { margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.follow();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop?.();
    this.stop = null;
  }

  private follow(): void {
    this.stop?.();
    this.stop = this.editor?.subscribe(() => {
      if (!this.changing) this.forget();
      this.requestUpdate();
    }) ?? null;
  }

  private forget(): void {
    this.typed = {};
    this.asks = false;
    this.full = false;
    this.refused = null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('editor') && this.isConnected) this.follow();
    if (!changed.has('path') && !changed.has('editor')) return;
    this.forget();
    this.picking = false;
  }

  protected override updated(): void {
    for (const select of this.shadowRoot!.querySelectorAll('select')) select.value = this.chosen.get(select.id)!;
  }

  private get t(): Translate {
    return this.ctx?.t ?? dutch;
  }

  /** What stands in the template, or stood in it when it could still be read. */
  private get root(): TagNode | null {
    return this.editor?.draft().tree ?? null;
  }

  private get node(): TagNode | null {
    const { root, path } = this;
    const node = root && path.length > 1 ? blockAt(root, path) : null;
    return node && isBlock(node.tag) ? node : null;
  }

  // --- changing ---------------------------------------------------------------------------------------------------------

  private change(run: (editor: TemplateEditor) => void): void {
    this.changing = true;
    try { run(this.editor); } finally { this.changing = false; }
  }

  private set(prop: string, value: string | null, group?: string): void {
    this.change((editor) => editor.set(this.path, prop, value, group && `${group} ${this.path.join('.')}`));
  }

  /** Keeps what is typed, and tells the template when that can have it; empty takes the property away. */
  private type(prop: string, text: string, rule: PropRule): void {
    this.typed = { ...this.typed, [prop]: text };
    if (prop === 'when') this.asks = true;
    const value = rule.is === 'number' ? text.trim().replace(',', '.').replace('−', '-') : text;
    if (value.trim() === '') this.set(prop, null, prop);
    else if (canBe(rule, value)) this.set(prop, value, prop);
  }

  private write(text: string): void {
    this.typed = { ...this.typed, text };
    if (parseValueText(text).ok) this.change((editor) => editor.setText(this.path, text, `text ${this.path.join('.')}`));
  }

  /** Lets the template ask for a device, and puts its name where somebody was typing. */
  private async ask(event: CustomEvent<{ at: Place }>, prop: 'text' | 'when'): Promise<void> {
    event.stopPropagation();
    const field = event.target as MhValueTextField;
    let name: string | null = null;
    this.change((editor) => { name = askDevice(editor, deviceWord(this.t)); });
    this.full = name === null;
    if (name === null) return;
    const { at } = event.detail;
    const put = prop === 'text' ? putSlot(field.text, at, name) : { text: `${field.text.slice(0, at.from)}${name}${field.text.slice(at.to)}`, caret: at.from + (name as string).length };
    if (prop === 'text') this.write(put.text);
    else this.type(prop, put.text, { is: 'condition' });
    await this.updateComplete;
    await field.updateComplete;
    field.focusAt(put.caret);
  }

  private async pick(kind: 'photo' | 'icon', opener: string): Promise<void> {
    const { path } = this;
    this.refused = null;
    const ref = await pickFile(this, kind);
    if (ref === null || !this.isConnected || this.path !== path) return;
    const file = fileOf(this.ctx.files, ref, kind);
    if (file?.noTile) this.refused = file.name;
    else this.change((editor) => editor.setAll(path, kind === 'icon' ? { name: null, src: ref } : { src: ref }));
    await this.updateComplete;
    // once the other window is closed, which gives the focus back too
    requestAnimationFrame(() => {
      this.shadowRoot?.querySelector<HTMLElement>(opener)?.focus();
      if (this.refused !== null) this.shadowRoot?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'nearest' });
    });
  }

  private setIcon(kind: BlockKind, icon: string | null): void {
    this.refused = null;
    this.change((editor) => editor.setAll(this.path, kind === 'icon' ? { src: null, name: icon } : { icon }));
  }

  // --- drawing ----------------------------------------------------------------------------------------------------------

  private renderSelect(prop: string, label: string, options: readonly Choice[], value: string, choose: (id: string) => void, more: unknown = nothing): TemplateResult {
    this.chosen.set(prop, value);
    // what it cannot be stands there as it is written
    const all = options.some(({ id }) => id === value) ? options : [...options, { id: value, label: value }];
    return html`<div class="field"><label for=${prop}>${label}</label>
      <div class="select"><select id=${prop} @change=${(event: Event) => choose((event.target as HTMLSelectElement).value)}>
        ${all.map((option) => html`<option value=${option.id}>${option.label}</option>`)}
      </select><mh-icon name="keyboard_arrow_down"></mh-icon></div>${more}</div>`;
  }

  private renderTyped(prop: 'min' | 'max' | 'part', label: string, rule: PropRule, now: string): TemplateResult {
    const { t } = this;
    const value = this.typed[prop] ?? now;
    const wrong = value.trim() !== '' && !canBe(rule, value);
    return html`<div class="field"><mh-text-field label=${label} .value=${value} ?decimals=${rule.is === 'number'} state=${wrong ? 'error' : 'idle'}
      help=${wrong ? t(rule.is === 'number' ? 'panel.invalidNumber' : 'template.problem.partName') : ''}
      @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.type(prop, event.detail.value, rule); }}></mh-text-field></div>`;
  }

  private renderOption(kind: BlockKind, prop: string, label: string, options: readonly string[], now: string | undefined): TemplateResult {
    const { t } = this;
    if (prop === 'size') {
      return html`<div class="field"><span class="label" aria-hidden="true">${label}</span>
        <mh-choice-group label=${label} .options=${options.map((id) => ({ id, label: id.toUpperCase() }))} .value=${live(now ?? '')}
          @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.set(prop, event.detail.value); }}></mh-choice-group></div>`;
    }
    const usual = USUAL[prop];
    const words = options.map((id) => ({ id, label: aboutOption(prop, id, t) || id.toUpperCase() }));
    return this.renderSelect(prop, label, usual ? words : [{ id: '', label: t('template.option.standard') }, ...words], now ?? usual ?? '', (id) => this.set(prop, id === '' || id === usual ? null : id));
  }

  /** What a block is about when it does not say so. */
  private ofItself(kind: BlockKind): string {
    const { t, device: on } = this;
    if (kind === 'icon' || kind === 'name' || kind === 'state') return t(`template.is.${kind}`);
    const cap = !on ? null : isControl(kind) ? controlledOf(kind as ControlKind, on.spec, on.device) : kind === 'value' ? mainOf(on.spec, on.device) : numberOf(on.spec, on.device);
    return cap ? t('template.mainIs', { name: cap.title.trim() || cap.id }) : t('template.main');
  }

  private renderOf(kind: BlockKind, label: string, now: string | undefined): TemplateResult {
    const { t, scope, device, root } = this;
    const words = scope && root ? valueWords(kind, { scope, ...(device ? { on: device } : {}) }, askedIn(root)) : [];
    const options = words.filter(({ word }) => word !== 'value').map(({ word, about, now: is }) => {
      const title = about === '' ? word : t('template.valueIs', { title: about, name: word });
      return { id: word, label: is === '' ? title : t('tile.join', { a: title, b: is }) };
    });
    return this.renderSelect('of', label, [{ id: '', label: this.ofItself(kind) }, ...options], now === 'value' ? '' : now ?? '', (id) => this.set('of', id === '' ? null : id));
  }

  private renderWhen(label: string, rule: PropRule, now: string | undefined): TemplateResult {
    const { t } = this;
    const own = this.asks || now !== undefined;
    return this.renderSelect('when', label, [{ id: 'always', label: t('template.always') }, { id: 'own', label: t('template.whenOwn') }], own ? 'own' : 'always', (id) => {
      this.asks = id === 'own';
      const { when: _, ...rest } = this.typed;
      this.typed = rest;
      if (id === 'always') this.set('when', null);
    }, own ? html`<mh-value-text-field condition direct hideLabel place="" label=${t('template.whenOwn')} help=${t('template.whenHelp')} .t=${t} .scope=${this.scope} .text=${live(this.typed['when'] ?? now ?? '')}
      @input=${(event: CustomEvent<{ text: string }>) => { event.stopPropagation(); this.type('when', event.detail.text, rule); }}
      @pick-device=${(event: CustomEvent<{ at: Place }>) => { void this.ask(event, 'when'); }}></mh-value-text-field>` : nothing);
  }

  private renderText(node: TagNode): TemplateResult {
    const { t } = this;
    return html`<div class="field"><mh-value-text-field direct place="" label=${t('template.prop.text')} .t=${t} .scope=${this.scope} .text=${live(this.typed['text'] ?? textOf(node))}
      @input=${(event: CustomEvent<{ text: string }>) => { event.stopPropagation(); this.write(event.detail.text); }}
      @pick-device=${(event: CustomEvent<{ at: Place }>) => { void this.ask(event, 'text'); }}></mh-value-text-field></div>`;
  }

  private get hasFiles(): boolean {
    const { files } = this.ctx;
    return files !== undefined && files.source.where !== 'none';
  }

  /** What was chosen and refused, or what there is to say of the file that is there. */
  private renderAbout(kind: 'photo' | 'icon', ref: string | undefined, file: SeenFile | undefined): TemplateResult | typeof nothing {
    const { t, refused, ctx: { files } } = this;
    if (refused !== null) return html`<mh-note icon="warning" role="alert"><b>${refused}</b> ${t(NO_TILE[kind])}</mh-note>`;
    if (file?.noTile) return html`<mh-note icon="warning" role="status">${t(NO_TILE[kind])}</mh-note>`;
    // it is only not there when somebody knows what there is
    const isGone = kind === 'photo' && ref !== undefined && !file && files !== undefined && files.source.why() === null;
    return isGone ? html`<mh-note icon="info" role="status">${t('backdrop.missing')}</mh-note>` : nothing;
  }

  private renderPhoto(label: string, now: string | undefined): TemplateResult {
    const { t, ctx: { files } } = this;
    const file = now === undefined ? undefined : fileOf(files, now, 'photo');
    const found = now === undefined || file?.noTile ? null : files?.find(now, 'photo') ?? null;
    return html`<div class="field"><span class="label">${label}</span>
      <div class="picture">${found ? html`<span class="photo"><mh-photo eager .src=${found.address('small')}></mh-photo></span>` : html`<mh-icon name="image"></mh-icon>`}
        <span class="what">${now === undefined ? t('template.option.none') : assetName(now) ?? now}</span>
        ${this.hasFiles ? html`<mh-button class="file" variant="tonal" small @click=${() => { void this.pick('photo', '.file'); }}>${t(now === undefined ? 'files.pick.photo' : 'backdrop.other')}</mh-button>` : nothing}
      </div>
      ${this.renderAbout('photo', now, file)}</div>`;
  }

  private renderIcon(kind: BlockKind, label: string, node: TagNode): TemplateResult {
    const { t, device: on, picking } = this;
    const name = propOf(node, kind === 'icon' ? 'name' : 'icon');
    const src = kind === 'icon' ? propOf(node, 'src') : undefined;
    // the one of the library goes first, as on the tile
    const own = name === undefined && src !== undefined ? src : null;
    const auto = kind === 'icon' ? (on ? iconFor(on.spec, on.device) : BLOCK_ICONS.icon) : null;
    const drawn = name !== undefined && isLibraryIcon(name) ? name : auto ?? BLOCK_ICONS.icon;
    const file = own === null ? undefined : fileOf(this.ctx.files, own, 'icon');
    const found = own === null || file?.noTile ? null : this.ctx.files?.find(own, 'icon') ?? null;
    return html`<div class="field"><span class="label">${label}</span>
      <div class="picture"><mh-icon name=${drawn} .file=${found ? { address: found.address('small') ?? found.address(), colours: false } : null}></mh-icon>
        <span class="what">${own !== null ? assetName(own) ?? own : name !== undefined ? iconWords(name, t) : t(kind === 'icon' ? 'template.is.icon' : 'template.option.none')}</span>
        <mh-button class="library" variant="tonal" small expanded=${picking ? 'true' : 'false'} @click=${() => { this.picking = !picking; }}>${t('tileSettings.change')}</mh-button>
        ${kind === 'icon' && this.hasFiles ? html`<mh-button class="file" variant="tonal" small @click=${() => { void this.pick('icon', '.file'); }}>${t('files.title')}</mh-button>` : nothing}
        ${kind !== 'icon' && name !== undefined ? html`<mh-button variant="text" small @click=${() => { this.setIcon(kind, null); this.shadowRoot?.querySelector<HTMLElement>('.library')?.focus(); }}>${t('template.removeBlock')}</mh-button>` : nothing}
      </div>
      ${this.renderAbout('icon', own ?? undefined, file)}
      ${picking ? html`<mh-icon-picker .t=${t} .value=${live(name ?? null)} .auto=${auto}
        @change=${(event: CustomEvent<{ icon: string | null }>) => { event.stopPropagation(); this.setIcon(kind, event.detail.icon); }}></mh-icon-picker>` : nothing}</div>`;
  }

  private renderProp(kind: BlockKind, prop: string, rule: PropRule, node: TagNode): TemplateResult | typeof nothing {
    const { t } = this;
    const label = t(aboutProp(kind, prop));
    const now = propOf(node, prop);
    switch (rule.is) {
      case 'value': return ABOUT_ONE.includes(kind) || now !== undefined ? this.renderOf(kind, label, now) : nothing;
      case 'option': return this.renderOption(kind, prop, label, rule.options, now);
      case 'yes': return html`<div class="field switch"><span class="label" aria-hidden="true">${label}</span><mh-switch label=${label} .checked=${live(now === 'true')}
        @change=${(event: CustomEvent<{ checked: boolean }>) => { event.stopPropagation(); this.set(prop, event.detail.checked ? 'true' : null); }}></mh-switch></div>`;
      case 'number': case 'part': return this.renderTyped(prop as 'min' | 'max' | 'part', label, rule, now ?? '');
      case 'icon': return this.renderIcon(kind, label, node);
      // an icon has one place for the one it is
      case 'file': return kind === 'icon' ? nothing : this.renderPhoto(label, now);
      case 'condition': return this.renderWhen(label, rule, now);
      default: return nothing;
    }
  }

  /** How somebody works with it on the tile, where that is not plain to see. */
  private helpOf(kind: BlockKind): string {
    const { t, device: on, root } = this;
    if (!isControl(kind)) return '';
    const isGuard = kind === 'buttons' && ((on !== null && guardOf(on.device) !== null) || (root !== null && (propOf(root, 'for') ?? '').split(/\s+/).includes('guard')));
    const keys: MessageKey[] = [...(kind === 'dial' ? ['template.dialHelp' as const] : []), 'template.sliderHelp', ...(isGuard ? ['template.guardHelp' as const] : [])];
    return keys.map((key) => t(key)).join(' ');
  }

  override render() {
    const { node, t } = this;
    if (!node) return nothing;
    const kind = node.tag as BlockKind;
    const rules = blockRules(kind);
    const names = ['of', ...Object.keys(rules).filter((name) => isOwnProp(kind, name)), ...FOR_EVERY];
    const help = this.helpOf(kind);
    return html`<h3><mh-icon name=${BLOCK_ICONS[kind]}></mh-icon>${t(`template.block.${kind}`)}</h3>
      ${insideOf(kind) === 'text' ? this.renderText(node) : nothing}
      ${names.map((name) => this.renderProp(kind, name, rules[name]!, node))}
      ${this.full ? html`<mh-note icon="info" role="alert">${t('template.problem.tooManySlots', { max: TEMPLATE_LIMITS.slots })}</mh-note>` : nothing}
      ${help === '' ? nothing : html`<p class="help">${help}</p>`}`;
  }
}

if (!customElements.get('mh-block-props')) customElements.define('mh-block-props', MhBlockProps);

declare global {
  interface HTMLElementTagNameMap { 'mh-block-props': MhBlockProps }
}
