import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { createIncoming, ofOneFile, tooMuch, type CameIn, type Incoming, type IncomingFiles, type Waiting } from '../../files/incoming';
import { INCOMING_LIMITS } from '../../files/limits';
import { isFileName } from '../../files/names';
import type { PrepareTools } from '../../files/prepare';
import { createNoFiles, type FileSource } from '../../files/source';
import type { FileKind, FilesNo } from '../../files/types';
import { t as dutch, type Translate } from '../../i18n';
import { fileSize } from '../../i18n/format';
import type { FilesContext } from '../app/context';
import type { IconName } from '../icons/icons';
import '../parts/icon';
import '../parts/note';
import '../parts/photo';
import { sharedStyles } from '../parts/shared-styles';
import { inOwnColours } from '../model/tile-icon';
import { panelStyles } from './panel-styles';

/** Whether all that a package brings can come in now. */
export interface IncomingReadyDetail { can: boolean }

/** What stands for a file that shows nothing of itself. */
const KIND_ICONS: Readonly<Record<FileKind, IconName>> = { photo: 'image', font: 'text_fields', icon: 'interests' };
const NOWHERE = createNoFiles();

/**
 * The files that a package of somebody else brings, for in the window where it is taken in: what each of them is, what it
 * looks like and what it is for. They were made anew here and stay on this page until `accept()`; when the window goes, or
 * another package comes, they are let go of. The button for the yes is of the window: `incoming-ready` says whether it can be
 * given, and `renamed()` which names the package has to be rewritten with, before the yes and once more after it.
 */
export class MhIncomingFiles extends LitElement {
  static override properties = { t: { attribute: false }, files: { attribute: false }, offered: { attribute: false }, bare: { type: Boolean, reflect: true }, looking: { state: true }, failed: { state: true } };

  declare t: Translate;
  declare files: FilesContext | undefined;
  /** What the package brings; another list is another package. */
  declare offered: readonly Incoming[];
  /** The window around them says what they are and that they wait, and has a ground of its own for them. */
  declare bare: boolean;
  private declare looking: boolean;
  /** What the house refused at the last yes. */
  private declare failed: CameIn['failed'];
  /** Other than those of the browser, for a test. */
  tools: PrepareTools | undefined = undefined;
  private gate: IncomingFiles | null = null;
  private source: FileSource | null = null;
  private told: boolean | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.files = undefined;
    this.offered = [];
    this.bare = false;
    this.looking = false;
    this.failed = [];
  }

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: block; }
    section { display: grid; gap: var(--space-8); }
    h3, p { margin: 0 var(--space-4); }
    .lead, .busy { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-8); }
    li {
      display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; column-gap: var(--space-14); padding: var(--space-12) var(--space-16);
      border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg);
    }
    :host([bare]) li:not(.failed) { padding: 0; background: none; }
    li.failed { background: var(--banner-bg); color: var(--banner-fg); }
    .thumb {
      position: relative; display: grid; place-items: center; width: var(--files-row-thumb); height: var(--files-row-thumb); overflow: hidden;
      border-radius: var(--shape-md); background: var(--c-surface-container-highest); color: var(--c-on-surface-variant); --icon-size: var(--icon-l);
    }
    li.failed .thumb { background: none; color: inherit; }
    .thumb.icon { color: var(--c-on-surface); }
    .thumb.icon mh-photo, .mask { inset: var(--space-10); }
    /* in one colour it is drawn in that of the text, as everywhere on the dashboard */
    .mask { position: absolute; background: currentColor; -webkit-mask: var(--_picture) center / contain no-repeat; mask: var(--_picture) center / contain no-repeat; }
    @media (forced-colors: active) { .mask { forced-color-adjust: none; background: CanvasText; } }
    .text { display: grid; min-width: 0; gap: var(--space-2); }
    .name { font-family: var(--share-code-font); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; }
    .said { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); overflow-wrap: anywhere; }
    li:not(.failed) .said { color: var(--c-on-surface-variant); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    // it was let go of when it went
    if (this.hasUpdated) this.look();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.gate?.drop();
    this.gate = null;
    this.failed = [];
    this.requestUpdate();
  }

  /** Every name that has to be another one in the package. */
  renamed(): ReadonlyMap<string, string> {
    return this.gate?.renamed() ?? new Map();
  }

  /** What waits here, with the colour of all of each picture together; nothing as long as it is still being looked at. */
  waiting(): (Waiting & { average?: string })[] {
    const { gate, looking } = this;
    return looking || !gate ? [] : gate.waiting().map((file) => {
      const average = gate.average(file.asked);
      return average === undefined ? file : { ...file, average };
    });
  }

  /** The yes. */
  async accept(): Promise<CameIn> {
    const { gate } = this;
    const came = await gate?.accept() ?? { added: [], failed: [] };
    if (gate === this.gate) this.failed = came.failed;
    this.requestUpdate();
    return came;
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (this.isConnected && (changed.has('offered') || this.source !== (this.files?.source ?? NOWHERE))) this.look();
  }

  protected override updated(): void {
    const root = this.renderRoot as ShadowRoot;
    const waiting = this.gate?.waiting() ?? [];
    for (const mask of root.querySelectorAll<HTMLElement>('.mask')) mask.style.setProperty('--_picture', `url("${waiting[Number(mask.dataset['at'])]!.preview}")`);
    const can = !this.looking && !tooMuch(this.offered) && this.closed() === null;
    if (can === this.told) return;
    this.told = can;
    this.dispatchEvent(new CustomEvent<IncomingReadyDetail>('incoming-ready', { detail: { can }, bubbles: true, composed: true }));
  }

  /** Lets go of what there was and looks at what is offered now. */
  private look(): void {
    this.gate?.drop();
    this.source = this.files?.source ?? NOWHERE;
    this.failed = [];
    this.looking = this.offered.length > 0 && !tooMuch(this.offered);
    const gate = this.looking ? createIncoming(this.source, this.tools) : null;
    this.gate = gate;
    void gate?.look(this.offered).then(() => { if (this.gate === gate) this.looking = false; });
  }

  private closed(): FilesNo | null {
    return this.gate?.closed() ?? null;
  }

  override render() {
    const { t } = this;
    if (this.offered.length === 0) return nothing;
    const title = this.bare ? nothing : html`<h3>${t('incoming.title')}</h3>`;
    if (tooMuch(this.offered)) {
      return html`<section>${title}<mh-note tone="error" icon="error">${t('incoming.tooMuch', { n: INCOMING_LIMITS.files, size: fileSize(INCOMING_LIMITS.bytes, t) })}</mh-note></section>`;
    }
    const no = this.closed() ?? this.failed.find((one) => !ofOneFile(one.no))?.no ?? null;
    return html`<section aria-busy=${this.looking ? 'true' : 'false'}>${title}${this.bare ? nothing : html`<p class="lead">${t('incoming.lead')}</p>`}
      ${this.looking ? html`<p class="busy" role="status">${t('files.loading')}</p>` : nothing}
      ${!this.looking && no ? html`<mh-note icon="info">${this.whyNot(no)}</mh-note>` : nothing}
      ${this.looking ? nothing : html`<ul aria-label=${this.bare ? t('incoming.title') : nothing}>${this.gate?.waiting().map((file, at) => this.renderFile(file, at))}</ul>`}</section>`;
  }

  /** Why none of them can come in now. */
  private whyNot(no: FilesNo): string {
    const { t } = this;
    const { bytes, files } = this.gate!.short();
    if (no === 'full' && bytes > 0) return t('incoming.noRoom', { size: fileSize(bytes, t) });
    if (no === 'count' && files > 0) return t('incoming.tooMany', { n: files, limit: this.source!.view().limit.files });
    if (no === 'unreachable' && this.gate!.halfway()) return t('incoming.half');
    return t(`files.no.${no}`, no === 'count' ? { n: this.source!.view().used.files } : {});
  }

  private renderFile(file: Waiting, at: number): TemplateResult {
    const { t } = this;
    const { asked, name, kind, bytes, for: places, why, limit, there } = file;
    const refused = this.failed.find((one) => one.name === name && ofOneFile(one.no))?.no;
    const said = [
      `${t(`files.kind.${kind}`)} · ${fileSize(bytes, t)}`,
      places.length > 0 ? t('incoming.for', { places: new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(places) }) : null,
      there && name !== asked ? t('incoming.there', { name }) : null,
      // a name that no file can have is of nothing else either
      why === null && !there && name !== asked && isFileName(asked) ? t('incoming.renamed', { name, asked }) : null,
      why === null ? null : t(`files.problem.${why}`, limit === undefined ? {} : { limit: fileSize(limit, t) }),
      refused ? t(`files.no.${refused}`) : null,
    ].filter((line) => line !== null);
    return html`<li class=${why || refused ? 'failed' : ''}>${this.renderThumb(file, at)}
      <div class="text"><span class="name">${why ? asked : name}</span>${said.map((line) => html`<span class="said">${line}</span>`)}</div></li>`;
  }

  private renderThumb({ kind, preview, colours, why }: Waiting, at: number): TemplateResult {
    const fallback = html`<mh-icon name=${why ? 'error' : KIND_ICONS[kind]}></mh-icon>`;
    if (preview === null) return html`<span class="thumb">${fallback}</span>`;
    if (kind === 'icon' && !inOwnColours({ colours })) return html`<span class="thumb icon"><span class="mask" data-at=${at}></span></span>`;
    return html`<span class="thumb ${kind}"><mh-photo .src=${preview} fit=${kind === 'icon' ? 'contain' : 'cover'}></mh-photo></span>`;
  }
}

if (!customElements.get('mh-incoming-files')) customElements.define('mh-incoming-files', MhIncomingFiles);

declare global {
  interface HTMLElementTagNameMap { 'mh-incoming-files': MhIncomingFiles }
}
