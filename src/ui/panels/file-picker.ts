import { LitElement, css, html, nothing } from 'lit';
import type { FilesNo } from '../../files/types';
import type { FoundUse } from '../../files/uses';
import { t as dutch, type Translate } from '../../i18n';
import type { FilesContext } from '../app/context';
import '../parts/button';
import '../parts/icon';
import { sharedStyles } from '../parts/shared-styles';
import './files-adding';
import type { FilesAddedDetail, MhFilesAdding } from './files-adding';
import './files-list';
import type { ChooseFileDetail } from './files-list';
import type { PickKind } from './pick-file';

/** What was chosen, as 'asset:name'. Of files that were added for it: how many were asked for, and why it stopped before the last. */
export interface PickFilesDetail { refs: string[]; asked: number; no: FilesNo | null }

/**
 * Lets somebody choose files of the house within another window: a tap on one, or by adding it. With `many` each tap is one
 * more, and what is in `taken` stands there in grey. Reports `pick-files`, also for what was still being added when its
 * window closed, and `open-files` for tidying up when nothing fits any more.
 */
export class MhFilePicker extends LitElement {
  static override properties = {
    t: { attribute: false },
    files: { attribute: false },
    found: { attribute: false },
    kind: { type: String },
    many: { type: Boolean },
    taken: { attribute: false },
    safe: { type: Boolean },
  };

  declare t: Translate;
  declare files: FilesContext | undefined;
  /** What is in use, wherever it is, for the names of files that are added; null where that is not known. */
  declare found: readonly FoundUse[] | null;
  declare kind: PickKind;
  declare many: boolean;
  /** What was chosen before, as 'asset:name'. */
  declare taken: readonly string[];
  /** The page is in the safe look: no examples. */
  declare safe: boolean;

  constructor() {
    super();
    this.t = dutch;
    this.files = undefined;
    this.found = null;
    this.kind = 'photo';
    this.many = false;
    this.taken = [];
    this.safe = false;
  }

  static override styles = [sharedStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); }
    mh-button { justify-self: start; }
  `];

  /** Whether files are being added for it now. */
  get busy(): boolean { return this.shadowRoot?.querySelector<MhFilesAdding>('mh-files-adding')?.busy ?? false; }

  private report(refs: string[], asked: number, no: FilesNo | null): void {
    this.dispatchEvent(new CustomEvent<PickFilesDetail>('pick-files', { detail: { refs, asked, no }, bubbles: true, composed: true }));
  }

  /** The only one is chosen at once, but not when something is to be read of it first. */
  private added({ refs, asked, failed, no, used }: FilesAddedDetail): void {
    if (this.many || (refs.length === 1 && failed === 0 && !used)) this.report(refs, asked, no);
  }

  override render() {
    const { t, files, found, kind, safe, taken } = this;
    const may = files !== undefined && files.source.why() === null && files.source.mayChange();
    return html`${may ? html`<mh-button variant="tonal" @click=${() => { this.shadowRoot!.querySelector<MhFilesAdding>('mh-files-adding')?.choose(); }}><mh-icon name="add"></mh-icon>${t('files.add')}</mh-button>` : nothing}
      <mh-files-adding .t=${t} .files=${files} .found=${found} .kind=${kind} @files-added=${(event: CustomEvent<FilesAddedDetail>) => { this.added(event.detail); }}
        @tidy=${() => { this.dispatchEvent(new CustomEvent('open-files', { detail: { start: 'tidy' }, bubbles: true, composed: true })); }}></mh-files-adding>
      <mh-files-list .t=${t} .files=${files} .kind=${kind} .taken=${taken} .safe=${safe}
        @choose-file=${(event: CustomEvent<ChooseFileDetail>) => { this.report([`asset:${event.detail.name}`], 1, null); }}></mh-files-list>`;
  }
}

if (!customElements.get('mh-file-picker')) customElements.define('mh-file-picker', MhFilePicker);

declare global {
  interface HTMLElementTagNameMap { 'mh-file-picker': MhFilePicker }
}
