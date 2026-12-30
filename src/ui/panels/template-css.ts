import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { ratioText } from '../../i18n/format';
import type { Template } from '../../templates/types';
import { partsOf, sayCssProblem, templateCss, type CssProblem } from '../../templates/css';
import type { TemplateEditor } from '../../templates/edit';
import { hardToRead, type HardToRead } from '../../templates/legible';
import { sayProblem, type TemplateProblem } from '../../templates/problems';
import type { ScopeNames } from '../../theme/css/sanitize';
import { picturesOf } from '../../theme/theme-assets';
import type { Mode } from '../../theme/types';
import type { UiContext } from '../app/context';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/button';
import '../parts/icon';
import '../parts/note';
import { CssField, cssAssets, cssFieldStyles, cssMessages, cssNames } from './css-field';
import { panelStyles } from './panel-styles';

/** After this long without another key what is typed is a step of its own to undo. */
const REST_MS = 1000;
const BLOCK = 'block-';
/** The names that every template has. */
const IN_ALL: readonly string[] = ['tpl', 'block'];
/** Of the whole text, and so of what is typed here: most of a long one is its CSS. */
const isTooBig = ({ code }: TemplateProblem): boolean => code === 'tooBig';

/**
 * The own CSS of a template that is being written: a field for it, what of it does not work and why, the names it can use, and
 * how well the colours of the template read. `list` is what its CSS may do on this device as it is now; `looks` are the values
 * of the look the example is shown in, by day and at night, or null where nobody knows them. Reports `show-text` { at } for a
 * text that cannot be read, at that place.
 */
export class MhTemplateCss extends LitElement {
  static override properties = {
    editor: { attribute: false },
    ctx: { attribute: false },
    list: { type: String },
    looks: { attribute: false },
  };

  declare editor: TemplateEditor;
  declare ctx: UiContext | undefined;
  declare list: 'wide' | 'narrow';
  declare looks: Readonly<Record<Mode, Record<string, string>>> | null;

  /** The template that stands in the field: another one is only there once this view was drawn again. */
  private followed: { editor: TemplateEditor; stop: () => void } | null = null;
  /** The change is from the field itself, which stays as it is typed. */
  private own = false;
  private rest: ReturnType<typeof setTimeout> | null = null;
  private rests = 0;
  private readonly field = new CssField(this, (text, apart) => this.count(text, apart));

  constructor() {
    super();
    this.ctx = undefined;
    this.list = 'wide';
    this.looks = null;
  }

  static override styles = [sharedStyles, panelStyles, cssFieldStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-20); min-width: 0; }
    p, .legible { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    ul.legible { display: grid; gap: var(--space-4); }
    .broken { display: grid; justify-items: start; gap: var(--space-8); }
    .files { justify-self: start; }
  `];

  private get t(): Translate { return this.ctx?.t ?? dutch; }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.editor) this.follow();
  }

  override disconnectedCallback(): void {
    this.leave();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('editor') && this.isConnected && this.editor !== this.followed?.editor) this.follow();
  }

  /** What was typed is of the template it was typed for. */
  private leave(): void {
    this.field.flush();
    if (this.rest !== null) clearTimeout(this.rest);
    this.rest = null;
    this.followed?.stop();
    this.followed = null;
  }

  /** What was typed is in the template from now on. */
  flush(): void {
    this.field.flush();
  }

  private follow(): void {
    this.leave();
    const { editor } = this;
    this.field.text = '';
    this.followed = {
      editor,
      stop: editor.subscribe(() => {
        // somebody undid something, or changed it in another way
        if (!this.own) this.look();
        this.requestUpdate();
      }),
    };
    this.look();
  }

  /** The field shows what the template has, for as long as that can be read. */
  private look(): void {
    const now = this.followed!.editor.draft().read.draft;
    if (now && !this.field.waits) this.field.text = now.css;
  }

  // --- typing -----------------------------------------------------------------------------------------------------------

  private count(text: string, apart: boolean): void {
    const { followed } = this;
    if (!followed) return;
    this.own = true;
    try { followed.editor.css(text, apart ? undefined : `css ${this.rests}`); } finally { this.own = false; }
    if (this.rest !== null) clearTimeout(this.rest);
    // who is typing on by then had no rest
    this.rest = setTimeout(() => { if (!this.field.waits) this.rests += 1; }, REST_MS);
  }

  private goBack(redo: boolean): void {
    this.field.flush();
    if (redo) this.editor.redo();
    else this.editor.undo();
  }

  private onBeforeInput(event: InputEvent): void {
    if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return;
    event.preventDefault();
    this.goBack(event.inputType === 'historyRedo');
  }

  private onKey(event: KeyboardEvent): void {
    const { key, altKey, ctrlKey, metaKey, shiftKey, isComposing } = event;
    const letter = key.toLowerCase();
    // while letters are put together the keys are for that
    if (isComposing || !(ctrlKey || metaKey) || altKey || !(letter === 'z' || (letter === 'y' && ctrlKey))) return;
    event.preventDefault();
    this.goBack(letter === 'y' || shiftKey);
  }

  // --- what is shown ----------------------------------------------------------------------------------------------------

  /** The names there are in this template: those that every template has, and then its own, which say which blocks are called so. */
  private renderNames(parts: ScopeNames, off: boolean): TemplateResult {
    const { t } = this;
    const fixed: { name: string; words: string }[] = [];
    const own: typeof fixed = [];
    for (const [name, kinds] of parts) {
      // that of a kind of block is a fixed one once there is such a block, and else only what somebody called another one
      if (IN_ALL.includes(name) || kinds.includes(name)) fixed.push({ name, words: t(`css.part.${name}` as MessageKey) });
      else own.push({ name, words: kinds.map((kind) => t(`template.block.${kind.slice(BLOCK.length)}` as MessageKey)).join(', ') });
    }
    return html`<section><h3>${t('css.parts')}</h3>${cssNames([...fixed, ...own], t, (name) => { if (!off) this.field.addRule(name); }, off)}</section>`;
  }

  private renderLegible(template: Pick<Template, 'faces'>, checked: string): TemplateResult | typeof nothing {
    const { t, looks } = this;
    const hard = looks && hardToRead(template, checked, looks);
    if (!hard) return nothing;
    if (hard.length === 0) return html`<p class="legible">${t('template.legible.good')}</p>`;
    const wordsOf = ({ what, on, mode }: HardToRead): string =>
      [what === 'dial' ? t('template.block.dial') : t(`template.option.${what}`), t(on ? 'tile.on' : 'tile.off'), t(`theme.mode.${mode}`)].join(' · ');
    return html`<ul class="legible">${hard.map((one) => html`<li>${t('template.legible.bad', { role: wordsOf(one), ratio: ratioText(one.ratio, t) })}</li>`)}</ul>`;
  }

  /** What is wrong with a text that cannot be read, with the way to it. */
  private renderBroken(): TemplateResult | typeof nothing {
    const { t, editor } = this;
    const problem = editor.readable() ? undefined : editor.draft().read.problems.find((one) => !isTooBig(one));
    if (!problem) return nothing;
    return html`<div class="broken" role="alert"><mh-note tone="error" icon="error">${t('template.line', { line: problem.line, text: sayProblem(problem, t) })}</mh-note>
      <mh-button variant="tonal" small icon="code" @click=${() => this.dispatchEvent(new CustomEvent('show-text', { detail: { at: problem.at }, bubbles: true, composed: true }))}>${t('template.tab.text')}</mh-button></div>`;
  }

  override render() {
    const { t, editor, ctx, list, looks, field } = this;
    if (!editor) return nothing;
    const files = ctx?.files;
    const off = !editor.readable();
    const { draft, problems: wrong } = editor.draft().read;
    const tooBig = wrong.find(isTooBig);
    // of what counts now: while there is typing that is what was there before it
    const { css: written, faces } = draft ?? { css: '', faces: [] };
    const parts = partsOf({ faces });
    const { css: checked, problems } = templateCss(written, parts, {
      list, prefix: 'k', looks: looks ? [looks.light, looks.dark] : [], pictures: picturesOf(files?.source.view().files ?? []), assets: cssAssets(files),
    });
    const isAlarm = ({ kind }: CssProblem): boolean => kind === 'alarm';
    const alarm = problems.find(isAlarm);
    const said = problems.filter((problem) => !isAlarm(problem)).map((problem) => sayCssProblem(problem, t));
    return html`<p>${t('templates.cssNote')}</p>
      ${this.renderBroken()}
      ${list === 'narrow' && written.trim() !== '' ? html`<mh-note icon="info">${t('template.cssOther')}</mh-note>` : nothing}
      <div @focusout=${() => field.flush()} @keydown=${(event: KeyboardEvent) => this.onKey(event)} @beforeinput=${(event: InputEvent) => this.onBeforeInput(event)}>${field.render(t, off)}</div>
      ${!files || files.source.where === 'none' ? nothing
        : html`<mh-button class="files" variant="tonal" ?disabled=${off} @click=${() => { if (!off) void field.addFile('picture', () => this.editor === editor); }}><mh-icon name="folder"></mh-icon>${t('css.insertFile')}</mh-button>`}
      ${tooBig ? html`<mh-note tone="error" icon="error" role="status">${sayProblem(tooBig, t)}</mh-note>` : nothing}
      ${alarm ? html`<mh-note icon="warning">${sayCssProblem(alarm, t)}</mh-note>` : nothing}
      ${(alarm || tooBig || off) && said.length === 0 ? nothing : cssMessages(said, t)}
      ${this.renderLegible({ faces }, checked)}
      ${this.renderNames(parts, off)}`;
  }
}

if (!customElements.get('mh-template-css')) customElements.define('mh-template-css', MhTemplateCss);

declare global {
  interface HTMLElementTagNameMap { 'mh-template-css': MhTemplateCss }
}
