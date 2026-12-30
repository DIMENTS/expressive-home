import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { Section } from '../../dashboard/types';
import { t as dutch, type Translate } from '../../i18n';
import { cleanName } from '../../layout/refs';
import { LIMITS, type BoardArrangement } from '../../layout/types';
import { leadOf } from '../../value-text/fields';
import { parseValueText } from '../../value-text/parse';
import type { ValueText } from '../../value-text/types';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { sectionTitle } from '../model/layout';
import { FilledTexts, titleUse } from '../parts/filled-text';
import { sharedStyles } from '../parts/shared-styles';
import { WrittenText } from './written-text';
import '../parts/button';
import '../parts/choice-group';
import '../parts/dialog';
import '../parts/icon-picker';
import '../parts/switch';
import '../parts/text-field';

type ArrangementChoice = 'standard' | 'grid' | 'panel' | 'pages';

/** What the dialog shows besides the fields themselves. */
interface Shown {
  heading: string;
  text: string;
  confirmLabel: string;
  namePlaceholder: string;
  autoIcon: IconName | null;
  kindChoice: 'none' | 'section';
  heroTaken: boolean;
  chooseArrangement: boolean;
  choosePages: boolean;
  ctx: UiContext | null;
  /** The plain name, the title with values and whether the counter was there, as they are stored. */
  name: string | null;
  value: ValueText | null;
  counter: boolean;
  section: Section | null;
}

/** What `confirm` says. `title` and `counter` are only there when they are something else than for a plain name. */
export interface Named {
  kind: 'own' | 'hero'; name: string | null; icon: string | null; arrangement?: BoardArrangement | null;
  /** Null takes the values out of the title. */
  title?: ValueText | null;
  /** False leaves out what stands beside the title, null shows it again. */
  counter?: false | null;
}

/** Below this height the icons make room for what is under a title, so that the buttons stay in sight. */
const LOW_PX = 760;

/** A section that is not there yet has nothing to count. */
const NEW: Section = { id: '', kind: 'own', titleKey: 'section.own', tiles: [] };

/** Whether a title says itself how many tiles are on or there are, which the counter beside it would say again. */
function saysCount(text: string): boolean {
  const parsed = parseValueText(text);
  return parsed.ok && parsed.names.some(({ name, use }) => use === 'value' && (name === 'on' || name === 'count'));
}

/**
 * A dialog that asks for a name and an icon: to add or rename a section, and
 * for a dashboard. With `kindChoice` "section" it first asks for an own section or the hero.
 * With `chooseArrangement` it also lets a new dashboard pick Standard, Grid or Panel.
 * With a `ctx` the name is the title of a section, which can have values in it: the devices for them are chosen in the
 * same window, and what counts beside the title can go once the title says it.
 * Reports `confirm` { kind, name, icon, arrangement?, title?, counter? } (an empty name or the automatic icon is null) or `cancel`.
 * While it fades out it keeps what it showed, whatever its properties become.
 */
export class MhNameIconDialog extends LitElement {
  static override properties = {
    open: { type: Boolean },
    heading: { type: String },
    text: { type: String },
    confirmLabel: { type: String },
    name: { type: String },
    namePlaceholder: { type: String },
    icon: { attribute: false },
    autoIcon: { attribute: false },
    kindChoice: { type: String },
    heroTaken: { type: Boolean },
    chooseArrangement: { type: Boolean },
    choosePages: { type: Boolean },
    ctx: { attribute: false },
    value: { attribute: false },
    counter: { type: Boolean },
    section: { attribute: false },
    t: { attribute: false },
    draft: { state: true },
  };

  declare open: boolean;
  declare heading: string;
  /** A line under the fields. */
  declare text: string;
  declare confirmLabel: string;
  declare name: string;
  declare namePlaceholder: string;
  declare icon: string | null;
  /** The icon the app chooses itself; null: there is no "Automatisch". */
  declare autoIcon: IconName | null;
  declare kindChoice: 'none' | 'section';
  /** There is already a hero on this dashboard. */
  declare heroTaken: boolean;
  /** True when creating a new dashboard: offers Standard, Grid or Panel layout choice. */
  declare chooseArrangement: boolean;
  /** Whether that can be one for a small panel. */
  declare choosePages: boolean;
  /** The house, for a name that can have values in it; null for one that is only a name. */
  declare ctx: UiContext | null;
  /** The title with values in it, instead of the name. */
  declare value: ValueText | null;
  /** The section shows what it counts beside its title. */
  declare counter: boolean;
  /** The section it is about; null for a new one. */
  declare section: Section | null;
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  /** `counter` is null until it is chosen here. */
  declare draft: { kind: 'own' | 'hero'; name: string; icon: string | null; arrangement: ArrangementChoice; counter: boolean | null };
  /** As it was when it was last open. */
  private shown!: Shown;
  /** How often it opened: every time begins with a fresh library of icons. */
  private opened = 0;
  private readonly written = new WrittenText(this, {
    ctx: () => this.shown.ctx!, place: 'title', plainMax: LIMITS.nameLength, facts: () => titleUse(this.shown.section ?? NEW, this.shown.ctx!).facts!(), submit: () => this.confirm(),
  });
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx ?? undefined, uses: () => (this.open && this.ctx ? [this.written.use] : []) });

  constructor() {
    super();
    this.open = false;
    this.heading = '';
    this.text = '';
    this.confirmLabel = '';
    this.name = '';
    this.namePlaceholder = '';
    this.icon = null;
    this.autoIcon = null;
    this.kindChoice = 'none';
    this.heroTaken = false;
    this.chooseArrangement = false;
    this.choosePages = false;
    this.ctx = null;
    this.value = null;
    this.counter = true;
    this.section = null;
    this.t = dutch;
    this.draft = { kind: 'own', name: '', icon: null, arrangement: 'standard', counter: null };
  }

  static override styles = [sharedStyles, css`
    /* the dialog has the colour of a field: what is in it takes the surface instead */
    .form, mh-slot-picker { --field-bg: var(--c-surface); --choice-bg: var(--c-surface); --icon-pick-bg: var(--c-surface); --sheet-row-bg: var(--c-surface); --sheet-bg: var(--dialog-bg); --tile-icon-bg: var(--dialog-bg); }
    .form { display: grid; gap: var(--space-16); }
    .icons { display: grid; gap: var(--space-6); }
    .title { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); }
    .title[hidden], .form[hidden] { display: none; }
    h3 { margin: 0 0 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-strong); color: var(--field-label-fg); }
    .scroll { height: var(--icon-scroll-height); overflow: auto; overscroll-behavior: contain; padding: var(--space-2); }
    @media (height < ${LOW_PX}px) { .title ~ .icons .scroll { height: calc(var(--target-min) * 3.5); } }
    .note { margin: calc(-1 * var(--space-10)) 0 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    .counter { display: flex; align-items: center; gap: var(--space-12); min-height: var(--sheet-row-height); padding: var(--space-10) var(--space-16); border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); }
    .counter > span { flex: 1; min-width: 0; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); color: var(--c-on-surface); }
    small { display: block; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-regular); color: var(--c-on-surface-variant); }
    p { margin: 0; }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!this.open && this.opened > 0) return;
    const { heading, text, confirmLabel, namePlaceholder, autoIcon, kindChoice, heroTaken, chooseArrangement, choosePages, ctx, value, counter, section } = this;
    this.shown = { heading, text, confirmLabel, namePlaceholder, autoIcon, kindChoice, heroTaken, chooseArrangement, choosePages, ctx, name: cleanName(this.name), value, counter, section };
    if (!this.open || !changed.has('open')) return;
    this.draft = { kind: 'own', name: this.name, icon: this.icon, arrangement: 'standard', counter: null };
    this.written.begin(this.name, value);
    this.opened += 1;
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open && this.shown.ctx) void this.written.focus();
  }

  /** What menus call the section while its title has values in it: its name, and for an own one without a name what the title begins with. */
  private get plainName(): string | null {
    const { name, section } = this.shown;
    return name ?? ((section ?? NEW).kind === 'own' ? cleanName(leadOf(parseValueText(this.written.text))) : null);
  }

  /** Whether the counter is shown: as chosen here, as it was beside a title that said it too, or else not. */
  private get counted(): boolean {
    const { counter, value } = this.shown;
    return this.draft.counter ?? (value !== null && saysCount(value.text) && counter);
  }

  /** The name and the title that are written; null while they cannot be stored. */
  private named(): Pick<Named, 'name' | 'title' | 'counter'> | null {
    const { counter, value } = this.shown;
    const kept = this.written.kept;
    if (!kept) return null;
    return {
      name: kept.value ? this.plainName : cleanName(kept.plain),
      ...(kept.value || value ? { title: kept.value } : {}),
      ...(kept.value && saysCount(kept.value.text) ? { counter: this.counted ? null : false } : counter ? {} : { counter: null }),
    };
  }

  private chosenArrangement(): BoardArrangement | null {
    if (this.draft.arrangement === 'pages') return { kind: 'pages' };
    if (this.draft.arrangement === 'grid') return { kind: 'grid', columns: 3 };
    if (this.draft.arrangement === 'panel') return { kind: 'panel' };
    return null;
  }

  private confirm(): void {
    const { ctx, chooseArrangement } = this.shown;
    const { kind, name, icon } = this.draft;
    const named = kind === 'hero' ? { name: null } : ctx ? this.named() : { name: name.trim() === '' ? null : name.trim() };
    if (!named) return;
    const detail: Named = { kind, icon: kind === 'hero' ? null : icon, ...named, ...(chooseArrangement ? { arrangement: this.chosenArrangement() } : {}) };
    this.dispatchEvent(new CustomEvent('confirm', { detail, bubbles: true, composed: true }));
  }

  private cancel(event: Event): void {
    event.stopPropagation();
    // the key goes back one step at a time
    if ((event as CustomEvent<{ by?: 'key' | 'scrim' } | null>).detail?.by === 'key' && this.written.back()) return;
    this.dispatchEvent(new CustomEvent('cancel', { bubbles: true, composed: true }));
  }

  private renderKind(shown: Shown) {
    const { t } = this;
    if (shown.kindChoice === 'none') return nothing;
    return html`<mh-choice-group label=${t('section.dialog.kind')} .value=${this.draft.kind} .options=${[
      { id: 'own', label: t('section.dialog.own'), icon: 'view_agenda' }, { id: 'hero', label: t('section.dialog.hero'), icon: 'battery_5_bar', disabled: shown.heroTaken },
    ]} @change=${(e: CustomEvent<{ value: 'own' | 'hero' }>) => { e.stopPropagation(); this.draft = { ...this.draft, kind: e.detail.value }; }}></mh-choice-group>
      ${shown.heroTaken ? html`<p class="note">${t('section.dialog.heroTaken')}</p>` : nothing}`;
  }

  private renderArrangement(shown: Shown) {
    const { t } = this;
    if (!shown.chooseArrangement) return nothing;
    const pages = this.draft.arrangement === 'pages';
    const toggle = !shown.choosePages ? nothing : html`<div class="counter"><span>${t('pages.forPanel')} <small>${t('pages.forPanelHelp')}</small></span>
      <mh-switch label=${t('pages.forPanel')} .checked=${pages} @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.draft = { ...this.draft, arrangement: e.detail.checked ? 'pages' : 'standard' }; }}></mh-switch></div>`;
    if (pages) return toggle;
    return html`${toggle}<div class="icons"><h3>${t('boardLayout.kind')}</h3>
      <mh-choice-group label=${t('boardLayout.kind')} .value=${this.draft.arrangement} .options=${[
        { id: 'standard', label: t('boardLayout.standard'), icon: 'dashboard' as const },
        { id: 'grid', label: t('boardLayout.grid'), icon: 'grid_view' as const },
        { id: 'panel', label: t('boardLayout.panel'), icon: 'fit_width' as const },
      ]} @change=${(e: CustomEvent<{ value: ArrangementChoice }>) => { e.stopPropagation(); this.draft = { ...this.draft, arrangement: e.detail.value }; }}></mh-choice-group></div>`;
  }

  private renderName(shown: Shown, own: boolean) {
    const { t, draft } = this;
    return html`<mh-text-field ?hidden=${!own} label=${t('section.dialog.name')} icon="edit" .value=${draft.name} placeholder=${shown.namePlaceholder} maxlength=${LIMITS.nameLength} data-autofocus
        @input=${(e: CustomEvent<{ value: string }>) => { e.stopPropagation(); this.draft = { ...draft, name: e.detail.value }; }}
        @submit=${(e: Event) => { e.stopPropagation(); this.confirm(); }}></mh-text-field>`;
  }

  private renderTitle(shown: Shown, own: boolean) {
    const { t, texts, written } = this;
    const { kept, valued } = written;
    const menus = (): string => t('valueText.menuName', { name: sectionTitle({ ...(shown.section ?? NEW), name: this.plainName }, t) });
    return html`<div class="title" ?hidden=${!own}>
      ${written.renderField({ label: t('section.dialog.name'), icon: 'edit', placeholder: shown.namePlaceholder, help: valued ? menus() : '' }, texts.now)}
      ${valued ? written.renderSlots() : nothing}
      ${kept?.value && saysCount(kept.value.text) ? html`<div class="counter"><span>${t('section.dialog.counter')} <small>${t('section.dialog.counterHelp')}</small></span>
        <mh-switch label=${t('section.dialog.counter')} .checked=${this.counted}
          @change=${(e: CustomEvent<{ checked: boolean }>) => { e.stopPropagation(); this.draft = { ...this.draft, counter: e.detail.checked }; }}></mh-switch></div>` : nothing}
    </div>`;
  }

  private renderForm(shown: Shown) {
    const { t, draft } = this;
    const own = draft.kind === 'own';
    return html`<div class="form" ?hidden=${this.written.picking !== null}>
      ${this.renderKind(shown)}
      ${shown.ctx ? this.renderTitle(shown, own) : this.renderName(shown, own)}
      ${own && this.opened > 0 ? html`<div class="icons"><h3>${t('section.dialog.icon')}</h3><div class="scroll">${keyed(this.opened, html`<mh-icon-picker .t=${t} .value=${draft.icon} .auto=${shown.autoIcon}
        @change=${(e: CustomEvent<{ icon: string | null }>) => { e.stopPropagation(); this.draft = { ...this.draft, icon: e.detail.icon }; }}></mh-icon-picker>`)}</div></div>` : nothing}
      ${this.renderArrangement(shown)}
      ${shown.text ? html`<p>${shown.chooseArrangement && draft.arrangement === 'pages' ? t('pages.newText') : shown.text}</p>` : nothing}
    </div>`;
  }

  override render() {
    const { t, shown, written } = this;
    const picking = shown.ctx !== null && written.picking !== null;
    const blocked = shown.ctx !== null && this.draft.kind === 'own' && written.kept === null;
    return html`<mh-dialog form ?wide=${picking || (shown.ctx !== null && written.valued)} ?open=${this.open} heading=${picking ? t('valueSlots.pick') : shown.heading} @cancel=${(e: Event) => this.cancel(e)}>
      ${this.renderForm(shown)}
      ${picking ? html`${written.renderPicker(true)}<mh-button slot="actions" variant="text" @click=${() => written.back()}>${t('picker.back')}</mh-button>` : html`
      <mh-button slot="actions" variant="text" @click=${(e: Event) => this.cancel(e)}>${t('section.dialog.cancel')}</mh-button>
      <mh-button slot="actions" ?disabled=${blocked} @click=${() => this.confirm()}>${shown.confirmLabel}</mh-button>`}
    </mh-dialog>`;
  }
}

if (!customElements.get('mh-name-icon-dialog')) customElements.define('mh-name-icon-dialog', MhNameIconDialog);

declare global {
  interface HTMLElementTagNameMap { 'mh-name-icon-dialog': MhNameIconDialog }
}
