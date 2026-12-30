import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { FILE_LIMITS } from '../../files/limits';
import { isFileName, takenNames } from '../../files/names';
import type { FileOp, FilesNo, FileType, SeenFile, SeenTrash } from '../../files/types';
import { usesOfName, usesThatHold, type FileUse, type FoundUse } from '../../files/uses';
import { t as dutch, type Translate } from '../../i18n';
import { across, fileSize } from '../../i18n/format';
import type { HubLayout } from '../../layout/types';
import type { TemplateEntry } from '../../templates/types';
import type { Mode } from '../../theme/types';
import type { FilesContext } from '../app/context';
import { PHONE_MAX_PX } from '../breakpoints';
import type { IconName } from '../icons/icons';
import { layoutWithNewName, putBack, someNames, templatesWithNewName, themesWithNewName, throwAway, whyNot } from '../model/file-changes';
import { useText } from '../model/file-use-text';
import '../parts/button';
import '../parts/file-thumb';
import '../parts/icon';
import '../parts/note';
import { sharedStyles } from '../parts/shared-styles';
import type { MhSheet } from '../parts/sheet';
import '../parts/text-field';
import { saveAs } from '../save-as';
import './files-adding';
import type { FilesAddedDetail, MhFilesAdding } from './files-adding';
import './file-colours';
import { daysLeft, placesOf, placesText } from './files-list';
import { panelStyles } from './panel-styles';
import type { PanelLook } from './theme-panel';

/** There is nothing more to see here: what is to be said about it, and the lines of what can be put back. */
export interface FileLeftDetail { text: string; back: string[] }
/** `done`: gets the names of what has the new name now. */
export interface UseNameDetail { name: string; done(names: string[]): void }

const ENDINGS: Readonly<Record<FileType, string>> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/svg+xml': 'svg', 'font/woff2': 'woff2' };
const USE_ICONS: Readonly<Record<FileUse['what'], IconName>> = {
  theme: 'palette', board: 'dashboard', all: 'dashboard', section: 'view_agenda', plan: 'map', tile: 'grid_view', room: 'meeting_room', album: 'photo_library', widget: 'widgets',
  template: 'view_quilt',
};

/**
 * One file of the house by itself: what it is, where it is used, another name for it, other contents, throwing it away and
 * keeping it as a file. Of one that was thrown away: how long it can come back, and putting it back. Reports `file-left` when
 * it is gone or back, `use-name` when what still names it by a name of before has to change along, and `tidy`.
 */
export class MhFilePage extends LitElement {
  static override properties = {
    t: { attribute: false },
    files: { attribute: false },
    file: { attribute: false },
    uses: { attribute: false },
    found: { attribute: false },
    look: { attribute: false },
    layout: { attribute: false },
    templates: { attribute: false },
    mode: { type: String },
    colours: { type: Boolean },
    safe: { type: Boolean },
    typed: { state: true },
    wrong: { state: true },
    asking: { state: true },
    told: { state: true },
    trouble: { state: true },
  };

  declare t: Translate;
  /** Another object each time they change. */
  declare files: FilesContext | undefined;
  declare file: SeenFile | SeenTrash;
  /** Where it is used; null where that is not known. */
  declare uses: readonly FileUse[] | null;
  /** All that is in use, also what no file has any more; null where that is not known. */
  declare found: readonly FoundUse[] | null;
  /** The themes there are, and which of them somebody else made. */
  declare look: PanelLook | undefined;
  /** The dashboards of the house, that can name a file as well. */
  declare layout: HubLayout | undefined;
  /** The templates of the house; absent where their names cannot be changed from here. */
  declare templates: readonly TemplateEntry[] | undefined;
  /** What the dashboard is shown in now. */
  declare mode: Mode;
  /** Somebody can make a theme out of a photo here. */
  declare colours: boolean;
  /** The page is in the safe look: no example. */
  declare safe: boolean;
  /** The other name, for as long as somebody is typing it. */
  private declare typed: string | null;
  /** Why it cannot have that name. */
  private declare wrong: FilesNo | null;
  private declare asking: 'remove' | 'forget' | null;
  /** What was done, in one line. */
  private declare told: string;
  /** Why something was not done. */
  private declare trouble: string;

  constructor() {
    super();
    this.t = dutch;
    this.files = undefined;
    this.file = undefined as unknown as SeenFile;
    this.uses = null;
    this.found = null;
    this.look = undefined;
    this.layout = undefined;
    this.templates = undefined;
    this.mode = 'light';
    this.colours = false;
    this.safe = false;
    this.typed = null;
    this.wrong = null;
    this.asking = null;
    this.told = '';
    this.trouble = '';
  }

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); min-width: 0; }
    p { margin: 0; }
    ul { list-style: none; margin: 0; padding: 0; }
    .large { height: var(--files-photo-height); border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); }
    .about { display: grid; gap: var(--space-6); margin: 0 var(--space-4); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); --icon-size: var(--icon-s); }
    .about li { display: flex; align-items: center; gap: var(--space-10); }
    .about mh-icon { color: var(--c-primary); }
    .naming { display: grid; gap: var(--space-8); }
    /* a hyphen that is not in a name makes another name of it */
    .naming .label { hyphens: none; }
    .name { font-family: var(--share-code-font); font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); overflow-wrap: anywhere; }
    code { font-family: var(--share-code-font); }
    .uses { display: grid; gap: var(--space-8); }
    .actions, .does { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    /* the last one can be too wide to stand beside the others: whoever share a line fill it, so that they stay one group */
    .does mh-button { flex: 1 0 auto; }
    /* on a phone each has a line of its own */
    @media (width < ${PHONE_MAX_PX}px) { .does { display: grid; gap: var(--space-4); } }
    .question { display: grid; gap: var(--space-8); }
    [role="status"]:empty { display: none; }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    // another file: nothing of what was going on with the one before
    if (changed.has('file') && changed.get('file') && changed.get('file')?.id !== this.file.id) this.asking = null;
  }

  /** Whether its contents are being replaced now. */
  get busy(): boolean { return this.adding?.busy ?? false; }

  private get adding(): MhFilesAdding | null { return this.shadowRoot?.querySelector('mh-files-adding') ?? null; }
  private get may(): boolean { return this.files?.source.mayChange() ?? false; }
  private get sheet(): MhSheet | null { return this.closest('mh-sheet'); }

  /** The focus on what took the place of what had it; on the window when there is nothing. */
  private async focusOn(selector: string): Promise<void> {
    await this.updateComplete;
    const next = this.shadowRoot?.querySelector<HTMLElement>(selector);
    if (next) next.focus();
    else this.sheet?.panel?.focus();
  }

  private say(told: string, trouble = ''): void {
    [this.told, this.trouble] = [told, trouble];
  }

  /** It did not happen: why, and there is nothing more to answer. */
  private failed(no: FilesNo): void {
    this.asking = null;
    this.say('', whyNot(no, this.files!.source, this.t));
    void this.focusOn('.none');
  }

  private tidy(): void { this.dispatchEvent(new CustomEvent('tidy')); }

  private left(text: string, back: string[] = []): void {
    this.dispatchEvent(new CustomEvent<FileLeftDetail>('file-left', { detail: { text, back } }));
  }

  // ----- its name -----

  private startNaming(): void {
    this.typed = this.file.name;
    this.wrong = null;
    this.say('');
    void this.focusOn('mh-text-field');
  }

  private stopNaming(): void {
    this.typed = null;
    void this.focusOn('.rename');
  }

  /** Why it cannot be called that, for as far as that is known here. */
  private wrongName(to: string): FilesNo | null {
    const { name, aliases } = this.file;
    if (!isFileName(to)) return 'bad';
    const others = this.files!.source.view().files.filter((other) => other.name !== name);
    if (takenNames({ files: others }).has(to) || this.holders(to).length > 0) return 'name';
    return !aliases.includes(to) && aliases.length >= FILE_LIMITS.aliases ? 'aliases' : null;
  }

  /** Where another file is still chosen under this name, which keeps this one off it. */
  private holders(to: string): FileUse[] { return usesThatHold(this.files!.source.view(), this.found ?? [], this.file, to); }

  /** What there is to say of the name while somebody types it, and of one that did not do. */
  private nameHelp(typed: string, wrong: FilesNo | null): string {
    const { t, files } = this;
    const name = typed.trim();
    const holders = wrong === null || wrong === 'name' ? this.holders(name) : [];
    if (holders.length > 0) return t('files.nameHeld', { places: placesText(holders, t) });
    if (wrong !== null && wrong !== 'bad') return whyNot(wrong, files!.source, t);
    const uses = usesOfName(files!.source.view().files, this.found ?? [], name);
    return uses.length > 0 ? t('files.nameUsed', { places: placesText(uses, t) }) : t('files.nameHelp');
  }

  private async rename(): Promise<void> {
    const { source } = this.files!;
    const { name } = this.file;
    const to = (this.typed ?? '').trim();
    if (to === name) return this.stopNaming();
    const no = this.wrongName(to) ?? (await source.change([{ do: 'rename', name, to } satisfies FileOp]))?.no;
    if (!no) return this.stopNaming();
    this.wrong = no;
    await this.focusOn('mh-text-field');
  }

  private useName(): void {
    const { name } = this.file;
    const done = (names: string[]): void => {
      if (names.length > 0) this.say(this.t('files.everywhereDone', { names: someNames(names, this.t) }));
      else this.say('', this.t('files.no.bad'));
      void this.focusOn('.none');
    };
    this.dispatchEvent(new CustomEvent<UseNameDetail>('use-name', { detail: { name, done }, bubbles: true, composed: true }));
  }

  // ----- its contents -----

  /** What was thrown away before it got other contents: what came with it since is what it was. */
  private thrown: ReadonlySet<string> = new Set();
  private replacing(): void {
    this.thrown = new Set(this.files!.source.view().trash.map(({ key }) => key));
    this.say('');
  }

  private replaced({ failed }: FilesAddedDetail): void {
    if (failed === 0 && this.files!.source.view().trash.some(({ key, why }) => why === 'replaced' && !this.thrown.has(key))) this.say(this.t('files.replaced'));
    this.dispatchEvent(new CustomEvent('added'));
  }

  private async save(): Promise<void> {
    const { id, name, type } = this.file;
    const bytes = await this.files!.source.bytes(id).catch(() => null);
    if (!bytes) return this.say('', this.t('files.no.bad'));
    saveAs(`${name}.${ENDINGS[type]}`, new Blob([bytes as BlobPart], { type }));
    this.say('');
  }

  // ----- away, and back -----

  private ask(what: 'remove' | 'forget'): void {
    this.asking = what;
    this.say('');
    void this.focusOn('.no');
  }

  private stopAsking(): void {
    const { asking } = this;
    this.asking = null;
    void this.focusOn(`.${asking}`);
  }

  private async discard(): Promise<void> {
    const { name } = this.file;
    const done = await throwAway(this.files!.source, [name]);
    if ('no' in done) this.failed(done.no);
    else this.left(this.t('files.removed', { name }), done.back);
  }

  private async restore({ key }: SeenTrash): Promise<void> {
    const done = await putBack(this.files!.source, [key]);
    if ('no' in done) this.failed(done.no);
    else this.left(this.t('files.restored', { name: done.names.join(', ') }));
  }

  private async forget({ key, name }: SeenTrash): Promise<void> {
    const no = await this.files!.source.change([{ do: 'forget', key }]);
    if (no) this.failed(no.no);
    else this.left(this.t('files.removed', { name }));
  }

  override render() {
    const { t, file, files, safe, may, told, trouble } = this;
    if (!files) return nothing;
    const thrown = 'key' in file ? file : null;
    return html`<mh-file-thumb class="large" .info=${file} .files=${files} ?off=${safe}></mh-file-thumb>
      ${this.renderAbout(thrown)}
      ${file.lost ? html`<mh-note icon="warning">${t(`files.lost.${file.lost}`)}</mh-note>` : nothing}
      ${thrown ? nothing : html`${this.renderName()}${this.renderUses()}`}
      ${thrown ? this.renderThrown(thrown) : html`${this.asking === 'remove' ? this.renderQuestion(this.removeText(), t('files.remove'), () => this.discard()) : html`<div class="does">
          ${may ? html`<mh-button variant="tonal" @click=${() => { this.adding?.choose(); }}><mh-icon name="swap_horiz"></mh-icon>${t('files.replace')}</mh-button>` : nothing}
          ${this.renderSave()}
          ${may ? html`<mh-button class="remove" variant="danger" @click=${() => { this.ask('remove'); }}><mh-icon name="delete"></mh-icon>${t('files.remove')}</mh-button>` : nothing}</div>`}
        ${may ? html`<mh-files-adding .t=${t} .files=${files} .kind=${file.kind} .replace=${file.name} @files-adding=${() => { this.replacing(); }} @tidy=${() => { this.tidy(); }}
          @files-added=${(event: CustomEvent<FilesAddedDetail>) => { this.replaced(event.detail); }}></mh-files-adding>` : nothing}`}
      <div role="status">${told ? html`<mh-note icon="check" tone="ok">${told}</mh-note>` : nothing}</div>
      ${trouble ? html`<mh-note icon="error" tone="error" role="alert">${trouble}</mh-note>` : nothing}
      ${thrown ? nothing : this.renderColours()}`;
  }

  /** Only for whoever chooses themes. */
  private renderColours() {
    const { t, files, file, look, mode, colours } = this;
    if (!colours || !look || look.role === 'use' || file.kind !== 'photo' || file.lost) return nothing;
    return html`<mh-file-colours .t=${t} .files=${files} .file=${file} .look=${look} mode=${mode}></mh-file-colours>`;
  }

  /** What can be made out of the photo is what somebody came for. */
  async showColours(): Promise<void> {
    await this.updateComplete;
    this.shadowRoot?.querySelector('mh-file-colours')?.scrollIntoView?.({ block: 'start' });
  }

  /** What it is, and what was done with it when it came in. */
  private renderAbout(thrown: SeenTrash | null) {
    const { t, file: { kind, width, height, bytes, small, variable } } = this;
    const [size, word] = [fileSize(bytes, t), t(`files.kind.${kind}`)];
    const what = !width || !height ? t('files.about.other', { kind: word, size })
      : small > 0 ? t('files.about.photo', { across: across(width, height), size }) : t('files.about.other', { kind: word, size: `${across(width, height)} · ${size}` });
    const lines = [what, ...(kind === 'photo' ? [t('files.remade')] : kind === 'icon' ? [t('files.cleaned')] : variable ? [t('files.variable')] : [])];
    return html`<ul class="about" role="list">${thrown ? html`<li><mh-icon name="history"></mh-icon><b>${daysLeft(thrown, Date.now(), t)}</b></li>` : nothing}
      ${lines.map((line) => html`<li><mh-icon name="check_circle" filled></mh-icon>${line}</li>`)}</ul>`;
  }

  private renderName() {
    const { t, files, file, uses, may, typed, wrong, look, layout, templates } = this;
    const { name, aliases, kind } = file;
    const inCss = kind === 'font' ? `font-family: "asset:${name}"` : `url("asset:${name}")`;
    const [before, after] = t('files.name', { code: '\n' }).split('\n');
    const old = may && ((look && themesWithNewName(look, file).length > 0) || (layout && layoutWithNewName(layout, file) !== layout)
      || (templates && templatesWithNewName(templates, file).length > 0));
    return html`<div class="naming">
      ${typed === null ? html`<div class="row"><span class="label"><small>${before}<code>${inCss}</code>${after}</small><span class="name">${name}</span>
          ${aliases.length > 0 ? html`<small>${t('files.oldNames', { names: aliases.join(', ') })}</small>` : nothing}</span>
          ${may ? html`<mh-button class="rename" variant="text" @click=${() => { this.startNaming(); }}>${t('files.rename')}</mh-button>` : nothing}</div>`
        : html`<mh-text-field label=${t('files.newName')} .value=${typed} maxlength=${FILE_LIMITS.name} state=${wrong ? 'error' : 'idle'} help=${this.nameHelp(typed, wrong)}
            @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); [this.typed, this.wrong] = [event.detail.value, null]; }}
            @submit=${(event: Event) => { event.stopPropagation(); void this.rename(); }}></mh-text-field>
          <div class="actions"><mh-button @click=${() => this.rename()}>${t('files.rename')}</mh-button>
            ${wrong === 'aliases' && uses !== null ? html`<mh-button variant="tonal" @click=${() => { this.tidy(); }}>${t('files.tidy')}</mh-button>` : nothing}
            <mh-button variant="text" @click=${() => { this.stopNaming(); }}>${t('section.dialog.cancel')}</mh-button></div>`}
      ${old ? html`<mh-button variant="tonal" @click=${() => { this.useName(); }}><mh-icon name="sync"></mh-icon>${t('files.everywhere')}</mh-button>` : nothing}</div>`;
  }

  private renderUses() {
    const { t, uses } = this;
    if (uses === null) return nothing;
    return html`<section><h3>${t('files.usedIn')}</h3>${uses.length === 0 ? html`<p class="row">${t('files.unused')}</p>`
      : html`<ul class="uses" role="list">${uses.map((use) => html`<li class="row"><mh-icon name=${USE_ICONS[use.what]}></mh-icon>
          <span class="label">${useText(use, t)} ${use.how.length > 0 ? html`<small>${use.how.map((how) => t(how)).join(', ')}</small>` : nothing}</span></li>`)}</ul>`}</section>`;
  }

  /** Everywhere it is used is named before anything goes. */
  private removeText(): string {
    const { t, uses, file: { name } } = this;
    const places = placesOf(uses ?? [], t);
    return [...(places.length > 0 ? [t('files.removeUsed', { name, places: places.join(', ') })] : []), t('files.removeAsk', { name })].join(' ');
  }

  private renderSave() {
    return this.file.lost ? nothing : html`<mh-button variant="text" @click=${() => this.save()}><mh-icon name="download"></mh-icon>${this.t('files.save')}</mh-button>`;
  }

  private renderThrown(thrown: SeenTrash) {
    const { t } = this;
    if (this.asking === 'forget') return this.renderQuestion(t('files.forgetAsk', { name: thrown.name }), t('files.forget'), () => this.forget(thrown));
    return html`<div class="does">
      ${thrown.lost ? nothing : html`<mh-button variant="tonal" @click=${() => this.restore(thrown)}><mh-icon name="undo"></mh-icon>${t('files.restore')}</mh-button>`}
      ${this.renderSave()}
      <mh-button class="forget" variant="danger" @click=${() => { this.ask('forget'); }}><mh-icon name="delete"></mh-icon>${t('files.forget')}</mh-button></div>`;
  }

  private renderQuestion(text: string, yes: string, run: () => Promise<void>) {
    return html`<div class="question" role="group" aria-labelledby="question"><mh-note id="question" icon="warning" tone="error">${text}</mh-note>
      <div class="actions"><mh-button variant="danger" @click=${() => run()}><mh-icon name="delete"></mh-icon>${yes}</mh-button>
        <mh-button class="no" variant="text" @click=${() => { this.stopAsking(); }}>${this.t('section.dialog.cancel')}</mh-button></div></div>`;
  }
}

if (!customElements.get('mh-file-page')) customElements.define('mh-file-page', MhFilePage);

declare global {
  interface HTMLElementTagNameMap { 'mh-file-page': MhFilePage }
}
