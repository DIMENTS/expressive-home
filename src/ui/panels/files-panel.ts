import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { SeenFile, SeenTrash } from '../../files/types';
import { usesOf, type FoundUse } from '../../files/uses';
import { t as dutch, type Translate } from '../../i18n';
import type { HubLayout } from '../../layout/types';
import type { TemplateEntry } from '../../templates/types';
import type { ThemeFile } from '../../theme/look';
import type { Mode } from '../../theme/types';
import type { FilesContext } from '../app/context';
import { putBack, someNames, whyNot } from '../model/file-changes';
import '../parts/button';
import '../parts/icon';
import '../parts/note';
import { sharedStyles } from '../parts/shared-styles';
import type { MhSheet } from '../parts/sheet';
import '../parts/sheet';
import './file-page';
import type { FileLeftDetail, MhFilePage } from './file-page';
import './files-adding';
import type { FilesAddedDetail, MhFilesAdding } from './files-adding';
import './files-list';
import type { ChooseFileDetail, MhFilesList } from './files-list';
import './files-tidy';
import { panelStyles } from './panel-styles';
import type { PickKind, PickUse } from './pick-file';
import type { PanelLook } from './theme-panel';

/** What the window was opened for: `kind` to choose one of that kind, null for all there is; `start`: what is to be seen first; `use`: what it is for. */
export interface FilesRequest { readonly kind: PickKind | null; readonly start: 'list' | 'photo' | 'tidy'; readonly use?: PickUse }

/** What is shown in place of the list: one file, or what can go. */
type Page = { kind: 'file' } & ChooseFileDetail | { kind: 'tidy' };

/** An iPhone or an iPad with this page in the browser itself: that forgets what nobody visited for a week. */
const forgetsSoon = (): boolean => (navigator.vendor ?? '').startsWith('Apple') && navigator.maxTouchPoints > 1
  && !matchMedia('(display-mode: standalone)').matches && (navigator as { standalone?: boolean }).standalone !== true;

/**
 * The window with the files of the house: the library, or what lets somebody choose one of them, with a page for each file and
 * one for tidying up. It can lie over any other window, and that stays as it is under it. Reports `close` with what was chosen,
 * as `ref`; null when nothing was. And `added` when it is done with adding files, `use-name` as the page of a file does, and
 * what `mh-file-colours` does on that page, of which the try-out ends when somebody leaves it.
 */
export class MhFilesPanel extends LitElement {
  static override properties = {
    t: { attribute: false },
    request: { attribute: false },
    files: { attribute: false },
    found: { attribute: false },
    look: { attribute: false },
    layout: { attribute: false },
    templates: { attribute: false },
    mode: { type: String },
    half: { type: Boolean },
    trying: { type: Boolean, reflect: true },
    under: { type: Boolean },
    safe: { type: Boolean },
    phone: { type: Boolean },
    leftHere: { attribute: false },
    page: { state: true },
    searching: { state: true },
    told: { state: true },
    mayGo: { state: true },
    left: { state: true },
  };

  declare t: Translate;
  /** Null: closed. Another object each time it is opened. */
  declare request: FilesRequest | null;
  declare files: FilesContext | undefined;
  /** Where files are used, for as far as this page can see. */
  declare found: readonly FoundUse[] | null;
  /** The themes there are, and which of them somebody else made. */
  declare look: PanelLook | undefined;
  /** The dashboards of the house, that can name a file as well. */
  declare layout: HubLayout | undefined;
  /** The templates of the house, another list each time they change; absent where their names cannot be changed from here. */
  declare templates: readonly TemplateEntry[] | undefined;
  /** What the dashboard is shown in now. */
  declare mode: Mode;
  /** It lies over a theme that is only half made: nothing else is tried out then. */
  declare half: boolean;
  /** The dashboard shows something of what is on the page of a file. */
  declare trying: boolean;
  /** It lies over another window, so there is a way back. */
  declare under: boolean;
  /** The page is in the safe look: no examples. */
  declare safe: boolean;
  declare phone: boolean;
  /** Whether this browser still has files of its own from before the page was paired; absent where there is nothing to ask. */
  declare leftHere: (() => Promise<boolean>) | undefined;
  private declare page: Page | null;
  private declare searching: boolean;
  /** What was done last, with the lines of what can be put back; `no`: it was not. */
  private declare told: (FileLeftDetail & { no?: true }) | null;
  /** The browser said that it may throw its own files away. */
  private declare mayGo: boolean;
  private declare left: boolean;
  /** How far the list was, for whoever comes back to it, and where to go on when the file is gone. */
  private scrolled = 0;
  private near: readonly ChooseFileDetail[] = [];

  constructor() {
    super();
    this.t = dutch;
    this.request = null;
    this.files = undefined;
    this.found = null;
    this.look = undefined;
    this.layout = undefined;
    this.templates = undefined;
    this.mode = 'light';
    this.half = false;
    this.trying = false;
    this.under = false;
    this.safe = false;
    this.phone = false;
    this.page = null;
    this.searching = false;
    this.told = null;
    this.leftHere = undefined;
    this.mayGo = false;
    this.left = false;
    this.addEventListener('look-preview', (event) => { this.trying = (event as CustomEvent<{ file: ThemeFile | null }>).detail.file !== null; });
  }

  static override styles = [sharedStyles, panelStyles, css`
    /* as broad as an editor, but over the window it came from: that one is dimmed as well */
    mh-sheet { --sheet-width: var(--sheet-wide-width); --layer-sheet-scrim: var(--layer-sheet); }
    /* the dashboard shows what is tried out, so it is not dimmed */
    :host([trying]) mh-sheet { --scrim: transparent; }
    .all { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); }
    [hidden] { display: none; }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); overflow-wrap: anywhere; }
    /* below what is to be seen, for as long as there is more under it: what was done, and on a phone the button to add in the corner */
    .foot { position: sticky; bottom: 0; display: grid; gap: var(--space-12); pointer-events: none; }
    .told mh-note { align-items: center; pointer-events: auto; box-shadow: var(--shadow-overlay); }
    .told mh-button { --button-text-fg: currentColor; }
    .corner { display: flex; justify-content: flex-end; }
    .add {
      all: unset; box-sizing: border-box; display: grid; place-items: center; width: var(--files-add-size); height: var(--files-add-size); cursor: pointer; pointer-events: auto;
      border-radius: var(--shape-xl); background: var(--files-add-bg); color: var(--files-add-fg); --icon-size: var(--icon-l); transition: transform var(--motion-spatial);
    }
    .add:active { transform: scale(var(--press-scale)); }
    .add:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('request')) [this.page, this.searching, this.told, this.left] = [this.request?.start === 'tidy' ? { kind: 'tidy' } : null, false, null, false];
    if (this.page?.kind !== 'file') return;
    const file = this.shownFile;
    // thrown away somewhere else; one that got another name is still the same
    if (!file) this.page = null;
    else if (file.name !== this.page.name) this.page = { ...this.page, name: file.name };
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (this.trying && this.shownPage?.kind !== 'file') this.dispatchEvent(new CustomEvent('look-preview', { detail: { file: null } }));
    // what had the focus can be gone with the page it was on
    if (changed.has('files')) this.sheet.keepFocus();
    if (this.request?.kind !== null) return;
    if (changed.has('request')) void this.lookLeft();
    if (changed.has('request') || changed.has('files')) void this.askKept();
  }

  /** There are files here that only this browser has. */
  private get ownHere(): boolean {
    const source = this.files?.source;
    return source?.where === 'browser' && !source.demo && source.view().files.length > 0;
  }

  /** Whether the browser throws them away by itself. One that does not say is not spoken of. */
  private async askKept(): Promise<void> {
    if (!this.ownHere) return;
    try {
      this.mayGo = !(await navigator.storage.persisted());
    } catch {
      this.mayGo = false;
    }
  }

  private async lookLeft(): Promise<void> {
    const { request, leftHere } = this;
    if (!leftHere || this.files?.source.demo) return;
    const left = await leftHere();
    if (request === this.request) this.left = left;
  }

  /** Whether files are being added now, or one gets other contents. */
  get busy(): boolean { return (this.adder?.busy ?? false) || (this.filePage?.busy ?? false); }

  private get filePage(): MhFilePage | null { return this.renderRoot.querySelector('mh-file-page'); }
  private get adder(): MhFilesAdding | null { return this.renderRoot.querySelector('mh-files-adding'); }
  private get sheet(): MhSheet { return this.shadowRoot!.querySelector('mh-sheet')!; }
  private get list(): MhFilesList | null { return this.shadowRoot!.querySelector('mh-files-list'); }

  /** The one that is shown by itself. */
  private get shownFile(): SeenFile | SeenTrash | undefined {
    const { page, files } = this;
    if (!files || page?.kind !== 'file') return undefined;
    const { files: all, trash } = files.source.view();
    if (page.key !== undefined) return trash.find(({ key }) => key === page.key);
    return all.find(({ name }) => name === page.name) ?? all.find(({ aliases }) => aliases.includes(page.name));
  }

  /** What can go is known, and may go. */
  private get canTidy(): boolean {
    const { files, found } = this;
    return files !== undefined && found !== null && files.source.why() === null && files.source.mayChange();
  }
  private get shownPage(): Page | null {
    return this.page?.kind === 'tidy' && !this.canTidy ? null : this.page;
  }

  private leave(ref: string | null): void {
    this.dispatchEvent(new CustomEvent('close', { detail: { ref } }));
  }

  private async chosen(chosen: ChooseFileDetail): Promise<void> {
    if (this.request?.kind) return this.leave(`asset:${chosen.name}`);
    this.near = this.list?.around(chosen) ?? [];
    await this.turnTo({ kind: 'file', ...chosen });
  }

  /** Another page in place of the list. */
  private async turnTo(page: Page): Promise<void> {
    this.scrolled = this.sheet.scroller?.scrollTop ?? 0;
    [this.page, this.told] = [page, null];
    await this.drawn();
    this.sheet.scroller?.scrollTo?.({ top: 0 });
    this.sheet.panel?.focus();
    if (this.request?.start === 'photo') await this.filePage?.showColours();
  }

  private back(): void {
    const page = this.shownPage;
    if (!page) this.leave(null);
    else void this.toList(page.kind === 'file' ? [{ name: page.name, ...(page.key === undefined ? {} : { key: page.key }) }, ...this.near] : []);
  }

  /** The list as it was, with the focus on the first of these that is there; the window has it when none is. */
  private async toList(wanted: readonly ChooseFileDetail[]): Promise<void> {
    this.page = null;
    await this.drawn();
    this.sheet.scroller?.scrollTo?.({ top: this.scrolled });
    if (!this.list?.focusFirst(wanted)) this.sheet.panel?.focus();
  }

  /** One is gone, or back: that is told in the list, and whoever goes on with the keyboard is where it was. */
  private gone(detail: FileLeftDetail): void {
    this.told = detail;
    void this.toList(this.near);
  }

  private async putBack(back: string[]): Promise<void> {
    const { t } = this;
    const { source } = this.files!;
    const done = await putBack(source, back);
    this.told = 'no' in done ? { text: whyNot(done.no, source, t), back: [], no: true } : { text: t('files.restored', { name: someNames(done.names, t) }), back: [] };
    await this.drawn();
    if (!this.list?.focusFirst('no' in done ? [] : done.names.map((name) => ({ name })))) this.sheet.panel?.focus();
  }

  private async drawn(): Promise<void> {
    await this.updateComplete;
    await this.sheet.updateComplete;
    // the page around the window can tell of another list later than whoever changed it goes on
    this.list?.requestUpdate();
    await this.list?.updateComplete;
  }

  /** Something is added: its lines are above the list. */
  private async adding(): Promise<void> {
    [this.page, this.told] = [null, null];
    await this.drawn();
    this.sheet.scroller?.scrollTo?.({ top: 0 });
  }

  /** The one that somebody added to choose it is chosen; with anything that did not work, or a name that was in use already, that is to be read first. */
  private added(request: FilesRequest, { refs, failed, used }: FilesAddedDetail): void {
    if (request !== this.request) return;
    this.dispatchEvent(new CustomEvent('added'));
    if (request.kind !== null && refs.length === 1 && failed === 0 && !used) this.leave(refs[0]!);
  }

  /** What can go has a page of its own; whoever comes back from that sees what nothing uses, or goes on choosing out of all of them. */
  private tidy(): void {
    if (!this.request?.kind) this.list?.showUnused();
    if (!this.canTidy) return;
    this.near = [];
    void this.turnTo({ kind: 'tidy' });
  }

  private choose(): void {
    this.adder?.choose();
  }

  private async search(): Promise<void> {
    this.searching = !this.searching;
    if (!this.searching) return;
    await this.updateComplete;
    await this.list?.focusSearch();
  }

  override render() {
    const { t, request, under, shownPage: page } = this;
    const heading = page ? (page.kind === 'tidy' ? t('files.tidy') : page.name) : request?.kind ? t(`files.pick.${request.use ?? request.kind}`) : t('files.title');
    return html`<mh-sheet ?open=${request !== null} ?back=${under || page !== null} .t=${t} heading=${heading}
      @close=${(event: Event) => { event.stopPropagation(); this.leave(null); }} @back=${(event: Event) => { event.stopPropagation(); this.back(); }}>
      ${request ? keyed(request, this.renderInside(request)) : nothing}</mh-sheet>`;
  }

  private renderInside(request: FilesRequest) {
    const { t, files, found, safe, phone, searching, shownPage: page } = this;
    const { kind, start, use } = request;
    const source = files?.source;
    const known = source !== undefined && source.why() === null;
    const may = known && source.mayChange();
    const view = known ? source.view() : null;
    const empty = !view || view.files.length === 0;
    return html`${page || kind !== null || empty ? nothing : html`<mh-button slot="action" variant="icon" label=${t('files.search')} expanded=${String(searching)} @click=${() => this.search()}><mh-icon name="search"></mh-icon></mh-button>`}
      ${page || phone || !may ? nothing : html`<mh-button slot="action" @click=${() => { this.choose(); }}><mh-icon name="add"></mh-icon>${t('files.add')}</mh-button>`}
      <div class="all">
        ${page || kind !== null ? nothing : [known ? html`<p>${t(source.demo ? 'files.lead.demo' : source.where === 'browser' ? 'files.lead.browser' : 'files.lead.hub')}</p>` : nothing, this.renderWarning()]}
        <mh-files-adding .t=${t} .files=${files} .found=${found} .kind=${kind} .quiet=${page !== null} @files-adding=${() => this.adding()} @tidy=${() => { this.tidy(); }}
          @files-added=${(event: CustomEvent<FilesAddedDetail>) => { this.added(request, event.detail); }}></mh-files-adding>
        <mh-files-list ?hidden=${page !== null} .t=${t} .files=${files} .found=${found} .kind=${kind} .use=${use} .safe=${safe} .searching=${searching} .filter=${start === 'photo' ? 'photo' : start === 'tidy' ? 'unused' : 'all'}
          @choose-file=${(event: CustomEvent<ChooseFileDetail>) => this.chosen(event.detail)} @tidy=${() => { this.tidy(); }}></mh-files-list>
        ${page?.kind === 'tidy' ? html`<mh-files-tidy .t=${t} .files=${files} .found=${found!} ?safe=${safe} @file-left=${(event: CustomEvent<FileLeftDetail>) => { this.gone(event.detail); }}></mh-files-tidy>` : page ? this.renderPage() : nothing}
      </div>
      <div class="foot">${phone && may && !page ? html`<div class="corner"><button class="add" aria-label=${t('files.add')} @click=${() => { this.choose(); }}><mh-icon name="add"></mh-icon></button></div>` : nothing}
        <div class="told" aria-live="polite">${this.renderTold()}</div></div>`;
  }

  /** What can become of the files that only this browser has. */
  private renderWarning() {
    const says = this.left ? 'files.leftHere' : !this.ownHere ? null : forgetsSoon() ? 'files.keepApple' : this.mayGo ? 'files.keep' : null;
    return says ? html`<mh-note class="warns" icon="info">${this.t(says)}</mh-note>` : nothing;
  }

  /** What was done, with a way back for as long as nobody goes on. */
  private renderTold() {
    const { t, told } = this;
    if (!told) return nothing;
    return html`<mh-note icon=${told.no ? 'error' : 'check'} tone=${told.no ? 'error' : 'ok'}>${told.text}
      ${told.back.length > 0 ? html`<mh-button variant="text" @click=${() => this.putBack(told.back)}>${t('files.restore')}</mh-button>` : nothing}</mh-note>`;
  }

  private renderPage() {
    const { t, files, found, look, layout, templates, mode, safe, half } = this;
    const file = this.shownFile;
    if (!file) return nothing;
    const uses = found === null || 'key' in file ? null : usesOf(files!.source.view().files, found).byName.get(file.name) ?? [];
    return html`<mh-file-page .t=${t} .files=${files} .file=${file} .uses=${uses} .found=${found} .look=${look} .layout=${layout} .templates=${templates} mode=${mode} ?colours=${!safe && !half} ?safe=${safe} @tidy=${() => { this.tidy(); }}
      @added=${() => { this.dispatchEvent(new CustomEvent('added')); }} @file-left=${(event: CustomEvent<FileLeftDetail>) => { this.gone(event.detail); }}></mh-file-page>`;
  }
}

if (!customElements.get('mh-files-panel')) customElements.define('mh-files-panel', MhFilesPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-files-panel': MhFilesPanel }
}
