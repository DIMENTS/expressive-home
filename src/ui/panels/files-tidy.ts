import { LitElement, css, html, nothing } from 'lit';
import { FILE_LIMITS } from '../../files/limits';
import type { SeenFile } from '../../files/types';
import { usesOf, type FoundUse } from '../../files/uses';
import { t as dutch, type Translate } from '../../i18n';
import { fileSize } from '../../i18n/format';
import type { FilesContext } from '../app/context';
import { someNames, throwAway, whyNot } from '../model/file-changes';
import '../parts/button';
import '../parts/file-thumb';
import '../parts/icon';
import '../parts/note';
import { sharedStyles } from '../parts/shared-styles';
import type { FileLeftDetail } from './file-page';
import { panelStyles, tickRowStyles } from './panel-styles';

const sizeOf = (file: SeenFile): number => file.bytes + file.small;

/**
 * What nothing uses, to throw away what somebody ticks, and the names of before that nothing has any more. Nothing is ticked
 * beforehand. Reports `file-left` when it is done.
 */
export class MhFilesTidy extends LitElement {
  static override properties = {
    t: { attribute: false }, files: { attribute: false }, found: { attribute: false }, safe: { type: Boolean },
    ticked: { state: true }, names: { state: true }, trouble: { state: true },
  };

  declare t: Translate;
  /** Another object each time they change. */
  declare files: FilesContext | undefined;
  /** Where files are used. */
  declare found: readonly FoundUse[];
  /** The page is in the safe look: no examples. */
  declare safe: boolean;
  private declare ticked: ReadonlySet<string>;
  /** The names of before are ticked, all of them together. */
  private declare names: boolean;
  /** Why nothing was thrown away. */
  private declare trouble: string;

  constructor() {
    super();
    this.t = dutch;
    this.files = undefined;
    this.found = [];
    this.safe = false;
    this.ticked = new Set();
    this.names = false;
    this.trouble = '';
  }

  static override styles = [sharedStyles, panelStyles, tickRowStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); min-width: 0; }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    mh-file-thumb { flex: none; width: var(--files-row-thumb); height: var(--files-row-thumb); border-radius: var(--sheet-cell-radius); background: var(--c-surface-container-highest); }
    .name { font-family: var(--share-code-font); overflow-wrap: anywhere; }
  `];

  /** What nothing uses, and the names of before that nothing has: of a file that nothing uses only when it has as many as it can have, and gets no other name. */
  private get idle(): { files: SeenFile[]; aliases: [name: string, alias: string][] } {
    const { files } = this.files!.source.view();
    const { byName, idleAliases } = usesOf(files, this.found);
    const unused = files.filter(({ name }) => (byName.get(name) ?? []).length === 0);
    const names = new Set(unused.filter(({ aliases }) => aliases.length < FILE_LIMITS.aliases).map(({ name }) => name));
    return { files: unused, aliases: [...idleAliases].flatMap(([name, aliases]) => (names.has(name) ? [] : aliases.map((alias): [string, string] => [name, alias]))) };
  }

  private toggle(name: string): void {
    const ticked = new Set(this.ticked);
    if (!ticked.delete(name)) ticked.add(name);
    this.ticked = ticked;
  }

  private async discard(files: readonly SeenFile[], idle: readonly [string, string][]): Promise<void> {
    const { source } = this.files!;
    const names = files.map(({ name }) => name);
    // a file that goes takes its own along
    const aliases = idle.filter(([name]) => !names.includes(name));
    const done = await throwAway(source, names, aliases);
    this.trouble = 'no' in done ? whyNot(done.no, source, this.t) : '';
    if ('no' in done) return;
    const gone = names.length > 0 ? names : aliases.map(([, alias]) => alias);
    this.dispatchEvent(new CustomEvent<FileLeftDetail>('file-left', { detail: { text: this.t('files.removed', { name: someNames(gone, this.t) }), back: done.back } }));
  }

  override render() {
    const { t, files, ticked } = this;
    if (!files) return nothing;
    const idle = this.idle;
    if (idle.files.length + idle.aliases.length === 0) return html`<p role="status">${t('files.tidyNone')}</p>`;
    const [chosen, names] = [idle.files.filter(({ name }) => ticked.has(name)), this.names ? idle.aliases : []];
    return html`${idle.files.length > 0 ? html`<p>${t('files.tidyLine', { count: idle.files.length, size: fileSize(idle.files.reduce((sum, file) => sum + sizeOf(file), 0), t) })}</p>` : nothing}
      <div class="rows">${idle.files.map((file) => this.renderFile(file, ticked.has(file.name)))}
        ${idle.aliases.length > 0 ? this.renderCheck(this.names, () => { this.names = !this.names; }, html`<span class="label">${t('files.tidyNames', { names: idle.aliases.map(([, alias]) => alias).join(', ') })}</span>`) : nothing}</div>
      ${this.trouble ? html`<mh-note icon="error" tone="error" role="alert">${this.trouble}</mh-note>` : nothing}
      <mh-button variant="danger" ?disabled=${chosen.length + names.length === 0} @click=${() => this.discard(chosen, names)}><mh-icon name="delete"></mh-icon>${t('files.tidyDo')}</mh-button>`;
  }

  private renderCheck(on: boolean, toggle: () => void, inner: unknown) {
    return html`<button class="row check" role="checkbox" aria-checked=${on ? 'true' : 'false'} @click=${toggle}><mh-icon name=${on ? 'check_box' : 'check_box_outline_blank'} ?filled=${on}></mh-icon>${inner}</button>`;
  }

  private renderFile(file: SeenFile, on: boolean) {
    const { t } = this;
    return this.renderCheck(on, () => { this.toggle(file.name); }, html`<mh-file-thumb .info=${file} .files=${this.files} ?off=${this.safe}></mh-file-thumb>
      <span class="label"><span class="name">${file.name}</span> <small>${t('files.about.other', { kind: t(`files.kind.${file.kind}`), size: fileSize(sizeOf(file), t) })}</small></span>`);
  }
}

if (!customElements.get('mh-files-tidy')) customElements.define('mh-files-tidy', MhFilesTidy);

declare global {
  interface HTMLElementTagNameMap { 'mh-files-tidy': MhFilesTidy }
}
