import { LitElement, css, html, nothing } from 'lit';
import { nameFrom } from '../../files/names';
import { photoName } from '../../files/photo-name';
import { prepareFile, type Prepared, type PrepareStep, type PrepareTools } from '../../files/prepare';
import type { FileKind, FilesNo } from '../../files/types';
import { usesOfName, type FoundUse } from '../../files/uses';
import { t as dutch, type Translate } from '../../i18n';
import { across, fileSize } from '../../i18n/format';
import type { FilesContext } from '../app/context';
import { whyNot } from '../model/file-changes';
import '../parts/button';
import '../parts/icon';
import { sharedStyles } from '../parts/shared-styles';
import type { MhSheet } from '../parts/sheet';
import { kindsOf, placesText } from './files-list';
import type { PickKind } from './pick-file';

/**
 * What came of files that were added together: those that fit the question, how many were asked for, how many of them were not
 * kept, and why it stopped before the last. `used`: the name of one was in use already, and its line says where.
 */
export interface FilesAddedDetail { refs: string[]; asked: number; failed: number; no: FilesNo | null; used?: true }

const ACCEPTED: Readonly<Record<FileKind, string>> = { photo: 'image/jpeg,image/png,image/webp,image/gif', icon: 'image/svg+xml', font: '.woff2' };

/** What can be chosen. `mouse`: only there HEIC is named, for an iPhone that is asked for a JPEG alone makes one itself. */
export function acceptOf(kind: PickKind | null, mouse: boolean): string {
  const kinds = (['photo', 'icon', 'font'] as const).filter((one) => kindsOf(kind).includes(one));
  return [...kinds.map((one) => ACCEPTED[one]), ...(mouse && kinds.includes('photo') ? ['.heic,.heif'] : [])].join(',');
}

/** Without room nothing after it fits either; and what can be tried again as it is. */
const STOPS: readonly FilesNo[] = ['full', 'count', 'disk'];
const AGAIN: readonly FilesNo[] = ['busy', 'unreachable'];

/** `said`: what became of it, in one line. `made`: what is kept of it, for as long as it can be tried again. `rest`: not tried, for the same reason as the one before it. `failedIn`: what it was counted in when it was not kept. */
interface Row {
  file: File; state: 'waiting' | 'busy' | 'done' | 'failed'; step: PrepareStep | 'saving'; part: number;
  name: string; said: string; made: Prepared | null; tidy: boolean; again: boolean; rest: boolean; failedIn: FilesAddedDetail | null;
}

/** Those on the page: what is dropped and pasted is for the last one of which the window is open. */
const drawn: MhFilesAdding[] = [];
const carriesFiles = (data: DataTransfer | null | undefined): data is DataTransfer => [...data?.types ?? []].includes('Files');

/**
 * Adds files to those of the house, one after another: what somebody chooses, drops on the window or pastes. Each has a line
 * that says what is being done, what became of it, or why nothing was kept. It adds nothing where the page may not. When its
 * window closes it finishes the one that is under way and leaves the rest. Reports `files-adding` when something is to be added,
 * `files-added` when that is done, and `tidy`. With `replace` what is chosen takes the place of that file: one of its kind, and
 * nothing that is dropped or pasted, as that is something new.
 */
export class MhFilesAdding extends LitElement {
  static override properties = { t: { attribute: false }, files: { attribute: false }, found: { attribute: false }, kind: { type: String }, quiet: { type: Boolean }, replace: { type: String }, rows: { state: true }, dragging: { state: true } };

  declare t: Translate;
  declare files: FilesContext | undefined;
  /** What is in use, wherever it is; null where that is not known. */
  declare found: readonly FoundUse[] | null;
  /** What is asked for; null for everything there is. */
  declare kind: PickKind | null;
  /** Its lines are not shown now: there is something else to be seen in the window. */
  declare quiet: boolean;
  /** The name of the file that gets other contents; null: what is added is a file of its own. */
  declare replace: string | null;
  private declare rows: readonly Row[];
  /** Something that can be added is held over the window. */
  private declare dragging: boolean;
  /** Other than those of the browser, for a test. */
  tools: PrepareTools | undefined = undefined;
  /** What came of the files since it began. */
  private batch: FilesAddedDetail | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.files = undefined;
    this.found = null;
    this.kind = null;
    this.quiet = false;
    this.replace = null;
    this.rows = [];
    this.dragging = false;
  }

  static override styles = [sharedStyles, css`
    /* each part of it in the grid it stands in, so that nothing takes no room at all */
    :host { display: contents; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-8); }
    li {
      display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; column-gap: var(--space-14); padding: var(--space-12) var(--space-16);
      border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg);
    }
    li.failed { background: var(--banner-bg); color: var(--banner-fg); }
    li.done > mh-icon { color: var(--c-primary); }
    .text { display: grid; min-width: 0; gap: var(--space-2); }
    .name { font-family: var(--share-code-font); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; }
    .said { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); overflow-wrap: anywhere; }
    li:not(.failed) .said, .note { color: var(--c-on-surface-variant); }
    li mh-button { grid-column: 2; justify-self: start; --button-text-fg: var(--banner-fg); }
    .bar { height: var(--space-4); margin-top: var(--space-4); border-radius: var(--shape-full); overflow: hidden; background: var(--files-bar-track); }
    .bar span { display: block; height: 100%; width: var(--_part); background: var(--files-bar-photo); }
    .note { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    .drop {
      position: absolute; inset: 0; z-index: var(--layer-drag); display: grid; place-content: center; justify-items: center; gap: var(--space-12); pointer-events: none;
      border-radius: var(--sheet-radius); background: color-mix(in srgb, var(--files-add-bg) 92%, transparent); color: var(--files-add-fg);
      font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); --icon-size: var(--files-specimen-size);
    }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    drawn.push(this);
    window.addEventListener('dragover', this.onDrag);
    window.addEventListener('dragleave', this.onDragLeave);
    window.addEventListener('drop', this.onDrag);
    window.addEventListener('paste', this.onPaste);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    drawn.splice(drawn.indexOf(this), 1);
    window.removeEventListener('dragover', this.onDrag);
    window.removeEventListener('dragleave', this.onDragLeave);
    window.removeEventListener('drop', this.onDrag);
    window.removeEventListener('paste', this.onPaste);
    this.dragging = false;
    this.rows = this.rows.filter(({ state }) => state !== 'waiting');
  }

  /** Whether files are being added now. */
  get busy(): boolean { return this.batch !== null; }

  /** Lets somebody choose files of this device. */
  choose(): void {
    this.shadowRoot?.querySelector('input')?.click();
  }

  /** Behind the ones that are being added. */
  add(files: readonly File[]): void {
    if (!this.may || files.length === 0) return;
    // whether there is room is found out anew
    if (!this.busy) this.rows = this.replace === null ? this.rows.filter(({ state, tidy, rest }) => state === 'failed' && !tidy && !rest) : [];
    this.queue(files.map((file) => ({ file, state: 'waiting', step: 'reading', part: 0, name: file.name, said: '', made: null, tidy: false, again: false, rest: false, failedIn: null })));
  }

  private queue(rows: readonly Row[]): void {
    this.rows = [...this.rows, ...rows];
    this.dispatchEvent(new CustomEvent('files-adding'));
    if (this.batch) {
      this.batch.asked += rows.length;
      return;
    }
    this.batch = { refs: [], asked: rows.length, failed: 0, no: null };
    void this.run(this.batch);
  }

  private get may(): boolean {
    const { source } = this.files ?? {};
    return source !== undefined && source.why() === null && source.mayChange();
  }

  private async run(batch: FilesAddedDetail): Promise<void> {
    for (let row = this.next(); row; row = this.next()) {
      const no = await this.one(row, batch);
      if (!no || !STOPS.includes(no)) continue;
      batch.no = no;
      batch.failed += this.rows.filter(({ state }) => state === 'waiting').length;
      this.rows = this.rows.map((other) => (other.state === 'waiting' ? { ...other, state: 'failed', said: row.said, rest: true } : other));
    }
    this.batch = null;
    this.requestUpdate();
    this.dispatchEvent(new CustomEvent<FilesAddedDetail>('files-added', { detail: batch }));
  }

  private next(): Row | undefined {
    return this.rows.find(({ state }) => state === 'waiting');
  }

  /** Something about a line became something else. */
  private tell(row: Row, change: Partial<Row>): void {
    Object.assign(row, change);
    this.requestUpdate();
  }

  /** Adds one, and says what became of it; gives why the library did not take it. */
  private async one(row: Row, batch: FilesAddedDetail): Promise<FilesNo | null> {
    const { t } = this;
    const { file } = row;
    this.tell(row, { state: 'busy' });
    const fail = (said: string, more: Partial<Row> = {}): void => {
      batch.failed += 1;
      this.tell(row, { state: 'failed', said, failedIn: batch, ...more });
    };
    const word = (kind: FileKind): string => t(`files.kind.${kind}`).toLowerCase();
    let made = row.made;
    if (!made) {
      const read = { name: file.name, size: file.size, bytes: async () => new Uint8Array(await file.arrayBuffer()) };
      const outcome = await prepareFile(read, nameFrom(file.name, word('photo')), (step, part) => { this.tell(row, { step, part }); }, this.tools).catch(() => null);
      if (!outcome?.ok) {
        fail(outcome ? t(`files.problem.${outcome.why}`, { limit: fileSize(outcome.limit ?? 0, t) }) : t('files.no.bad'));
        return null;
      }
      made = outcome.made;
      // what it is only its contents say, and that is known now
      made.file.name = (made.file.kind === 'photo' ? photoName : nameFrom)(file.name, word(made.file.kind));
      if (this.replace !== null && !kindsOf(this.kind).includes(made.file.kind)) {
        fail(t('files.replaceKind', { kind: word(this.kind as FileKind) }));
        return null;
      }
    }
    this.tell(row, { step: 'saving' });
    const { source } = this.files!;
    const { files: before } = source.view();
    const kept = await source.add(this.replace === null ? made.file : { ...made.file, replace: this.replace }).catch(() => ({ no: 'bad' as const }));
    if ('no' in kept) {
      const { no } = kept;
      const again = AGAIN.includes(no);
      fail(whyNot(no, source, t), { tidy: STOPS.includes(no), again, made: again ? made : null });
      return no;
    }
    const { name, kind, width, height, bytes } = kept.file;
    if (kindsOf(this.kind).includes(kind)) batch.refs = [...new Set([...batch.refs, `asset:${name}`])];
    const uses = kept.same || this.replace !== null ? [] : usesOfName(before, this.found ?? [], name);
    if (uses.length > 0) batch.used = true;
    const { turned, first, flattened } = made;
    const did = [
      t('files.from', { file: file.name }), ...(turned ? [t('files.did.turned')] : []), ...(first ? [t('files.did.first')] : []), ...(flattened ? [t('files.did.white')] : []),
      ...(kind === 'photo' && width && height ? [across(width, height)] : []), fileSize(bytes, t),
      ...(uses.length > 0 ? [t('files.did.used', { places: placesText(uses, t) })] : []),
    ];
    this.tell(row, { state: 'done', name, said: kept.same ? t('files.did.same', { name }) : did.join(' · '), made: null });
    return null;
  }

  private again(row: Row): void {
    const { batch } = this;
    this.rows = this.rows.filter((other) => other !== row);
    // one of those that are being added now was asked for already, and did not go wrong after all
    if (batch && row.failedIn === batch) [batch.asked, batch.failed] = [batch.asked - 1, batch.failed - 1];
    this.queue([{ ...row, state: 'waiting', again: false }]);
    // the button goes
    this.around?.panel?.focus();
  }

  // ----- dropping and pasting -----

  /** The window it stands in, also when that is around whatever it is a part of; none while it is out of sight there. */
  private get around(): MhSheet | null {
    for (let node: Element | null = this; node;) {
      const found: Element | null = node.closest('mh-sheet, [hidden]');
      if (found) return found.localName === 'mh-sheet' ? found as MhSheet : null;
      const root: Node = node.getRootNode();
      node = root instanceof ShadowRoot ? root.host : null;
    }
    return null;
  }

  /** Whether what is dropped and pasted is for this one. */
  private get takes(): boolean {
    return drawn.filter(({ around, replace }) => replace === null && around?.open).at(-1) === this;
  }

  /** Held over the page, or let go: beside the window it is nobody's, and never opened by the browser in place of the dashboard. */
  private readonly onDrag = (event: DragEvent): void => {
    if (!carriesFiles(event.dataTransfer) || !this.takes) return;
    event.preventDefault();
    const here = this.may && event.composedPath().includes(this.around!.panel!);
    this.dragging = here && event.type === 'dragover';
    if (event.type === 'dragover') event.dataTransfer.dropEffect = here ? 'copy' : 'none';
    else if (here) this.add([...event.dataTransfer.files]);
  };

  private readonly onDragLeave = (event: DragEvent): void => {
    // to nothing: off the page
    if (event.relatedTarget === null) this.dragging = false;
  };

  private readonly onPaste = (event: ClipboardEvent): void => {
    const data = event.clipboardData;
    if (!data || data.files.length === 0 || !this.takes || !this.may) return;
    // text that brought a picture of itself goes into the field it was meant for
    const [at] = event.composedPath();
    if ([...data.types].includes('text/plain') && (at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement)) return;
    event.preventDefault();
    this.add([...data.files]);
  };

  private onChosen(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = [...input.files ?? []];
    // the same file can be chosen once more
    input.value = '';
    this.add(files);
  }

  protected override updated(): void {
    const parts = this.shadowRoot!.querySelectorAll<HTMLElement>('.bar span');
    this.rows.filter(shrinks).forEach(({ part }, at) => parts[at]?.style.setProperty('--_part', `${100 * part}%`));
  }

  override render() {
    const { t, rows } = this;
    return html`<input type="file" ?multiple=${this.replace === null} hidden tabindex="-1" aria-hidden="true" accept=${acceptOf(this.kind, window.matchMedia?.('(pointer: fine)').matches ?? false)}
        @change=${(event: Event) => { event.stopPropagation(); this.onChosen(event); }}>
      ${this.quiet || rows.length === 0 ? nothing : html`<ul role="list" aria-live="polite">${rows.map((row) => this.renderRow(row))}</ul>`}
      ${this.busy && !this.quiet && this.replace === null ? html`<p class="note">${t('files.addingNote')}</p>` : nothing}
      ${this.dragging ? html`<div class="drop" aria-hidden="true"><mh-icon name="upload"></mh-icon>${t('files.drop')}</div>` : nothing}`;
  }

  private renderRow(row: Row) {
    const { t } = this;
    const { state, step, name, said, tidy, again, rest } = row;
    const icon = state === 'done' ? 'check_circle' : state === 'failed' ? 'error' : 'upload';
    return html`<li class=${state} aria-live=${rest ? 'off' : nothing}><mh-icon name=${icon} ?filled=${state === 'done'}></mh-icon>
      <div class="text"><span class="name">${name}</span>${state === 'waiting' ? nothing : html`<span class="said">${state === 'busy' ? t(`files.step.${step}`) : said}</span>`}
        ${shrinks(row) ? html`<div class="bar" aria-hidden="true"><span></span></div>` : nothing}</div>
      ${again ? html`<mh-button variant="text" @click=${() => { this.again(row); }}>${t('files.again')}</mh-button>` : nothing}
      ${tidy ? html`<mh-button variant="text" @click=${() => { this.dispatchEvent(new CustomEvent('tidy')); }}>${t('files.tidy')}</mh-button>` : nothing}</li>`;
  }
}

/** While a photo is made smaller it is known how far that is. */
function shrinks({ state, step }: Row): boolean {
  return state === 'busy' && step === 'smaller';
}

if (!customElements.get('mh-files-adding')) customElements.define('mh-files-adding', MhFilesAdding);

declare global {
  interface HTMLElementTagNameMap { 'mh-files-adding': MhFilesAdding }
}
