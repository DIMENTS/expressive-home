import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { FILE_LIMITS } from '../../files/limits';
import type { FileKind, FilesView, SeenFile, SeenTrash } from '../../files/types';
import { usesOf, type FileUse, type FoundUse } from '../../files/uses';
import { assetName } from '../../files/resolve';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { fileSize } from '../../i18n/format';
import type { FilesContext } from '../app/context';
import { PHONE_MAX_PX } from '../breakpoints';
import { someNames } from '../model/file-changes';
import { isNamed, useText } from '../model/file-use-text';
import '../parts/button';
import { KIND_ICONS } from '../parts/file-thumb';
import '../parts/icon';
import '../parts/note';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/text-field';
import type { MhTextField } from '../parts/text-field';
import { panelStyles } from './panel-styles';
import type { PickKind, PickUse } from './pick-file';

export type FilesFilter = 'all' | FileKind | 'unused' | 'gone';
/** What was tapped; `key`: a line of what was thrown away. */
export interface ChooseFileDetail { name: string; key?: string }

const KINDS: readonly FileKind[] = ['photo', 'font', 'icon'];
const DAY_MS = 86_400_000;
/** With less room than this left not every photo fits any more. */
const NEARLY_FULL = FILE_LIMITS.photo + FILE_LIMITS.small;
/** So many files are drawn at once, more than a window holds; the others follow a few at a time, so that a long list opens at once as well. */
const AT_ONCE = 30;
/** What is drawn comes on the screen in between, and a tap is heard. */
const BETWEEN_MS = 20;

/** Within a line, after something else. */
export const within = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
/** Names have no signs, so none of what is typed counts. */
const plain = (text: string): string => text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');

export const kindsOf = (kind: PickKind | null): readonly FileKind[] => (kind === null ? KINDS : kind === 'picture' ? ['photo', 'icon'] : [kind]);

/** Where a file is used, in one line: the first place, and how many more there are. */
export function usedText(uses: readonly FileUse[], t: Translate): string {
  const [use] = uses;
  if (!use) return t('files.unused');
  const text = useText(use, t);
  return uses.length === 1 ? text : t('files.andMore', { first: text, count: uses.length - 1 });
}

/** The places where a file is used, each within a sentence. */
export const placesOf = (uses: readonly FileUse[], t: Translate): string[] => uses.map((use) => (isNamed(use) ? useText(use, t) : within(useText(use, t))));
/** The same in one text: of many only the first, and how many more there are. */
export const placesText = (uses: readonly FileUse[], t: Translate): string => someNames(placesOf(uses, t), t);

/** How long what was thrown away can still be put back; the clock that wrote down when that was can be ahead of this one. */
export function daysLeft({ gone }: SeenTrash, now: number, t: Translate): string {
  const days = Math.min(FILE_LIMITS.trashDays, Math.max(1, Math.ceil(FILE_LIMITS.trashDays - (now - Date.parse(gone)) / DAY_MS)));
  return days === 1 ? t('files.dayLeft') : t('files.daysLeft', { days });
}

const isGone = (file: SeenFile): file is SeenTrash => 'key' in file;
const chosenOf = (file: SeenFile): ChooseFileDetail => ({ name: file.name, ...(isGone(file) ? { key: file.key } : {}) });
/** Of what was thrown away more than one can have the same name. */
const alike = (one: ChooseFileDetail, other: ChooseFileDetail): boolean => one.key === other.key && (one.key !== undefined || one.name === other.name);

/**
 * The files of the house: how much room they take, filters, a search and a button for each. It draws the list of the window
 * with the files and of whatever lets somebody choose one (`kind`); there it holds only that kind, and nothing about the
 * library itself. Reports `choose-file` with what was tapped, and `tidy`.
 */
export class MhFilesList extends LitElement {
  static override properties = {
    t: { attribute: false },
    files: { attribute: false },
    found: { attribute: false },
    kind: { type: String },
    use: { type: String },
    taken: { attribute: false },
    safe: { type: Boolean },
    searching: { type: Boolean },
    filter: { type: String },
    query: { state: true },
    drawn: { state: true },
  };

  declare t: Translate;
  /** Another object each time they change. */
  declare files: FilesContext | undefined;
  /** Where files are used; null where that is not known, and then nothing is said about it. */
  declare found: readonly FoundUse[] | null;
  /** Null: all of them, as in the library. */
  declare kind: PickKind | null;
  /** What the file is for, when that has words of its own. */
  declare use: PickUse | undefined;
  /** What was chosen before, as 'asset:name': it stands there in grey and cannot be chosen again. */
  declare taken: readonly string[];
  /** The page is in the safe look: no examples. */
  declare safe: boolean;
  declare searching: boolean;
  declare filter: FilesFilter;
  private declare query: string;
  /** How many of the files are drawn. */
  private declare drawn: number;
  private uses: ReadonlyMap<string, readonly FileUse[]> = new Map();
  /** Names of before that nothing has any more. */
  private idleNames: readonly string[] = [];
  private more: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.files = undefined;
    this.found = null;
    this.kind = null;
    this.use = undefined;
    this.taken = [];
    this.safe = false;
    this.searching = false;
    this.filter = 'all';
    this.query = '';
    this.drawn = AT_ONCE;
  }

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); min-width: 0; }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .say { font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); }
    ul { list-style: none; margin: 0; padding: 0; }
    .room { display: grid; gap: var(--space-8); }
    .room .top { flex-wrap: wrap; justify-content: space-between; gap: var(--space-2) var(--space-12); margin: 0 var(--space-4); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); }
    .room b { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
    .bar { display: flex; height: var(--files-bar-height); border-radius: var(--shape-full); overflow: hidden; background: var(--files-bar-track); }
    .bar span { flex: none; width: var(--_part); }
    .photo { --_kind: var(--files-bar-photo); }
    .font { --_kind: var(--files-bar-font); }
    .icon { --_kind: var(--files-bar-icon); }
    .bar span, .legend li::before { background: var(--_kind); }
    .legend { display: flex; flex-wrap: wrap; gap: var(--space-4) var(--space-16); margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .legend li { display: flex; align-items: center; gap: var(--space-6); }
    .legend li::before { content: ""; width: var(--files-bar-height); height: var(--files-bar-height); border-radius: var(--space-4); }
    .filters { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    .filter {
      all: unset; box-sizing: border-box; flex: none; display: inline-flex; align-items: center; min-height: var(--target-min); padding: 0 var(--space-16); cursor: pointer; white-space: nowrap;
      border-radius: var(--choice-radius); background: var(--choice-bg); color: var(--choice-fg); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong);
      transition: background-color var(--motion-effects), border-radius var(--motion-spatial);
    }
    .filter:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--choice-bg)); }
    .filter[aria-pressed="true"] { background: var(--choice-on-bg); color: var(--choice-on-fg); border-radius: var(--choice-radius-on); }
    .filter:focus-visible, .card:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(var(--files-card-min), 100%), 1fr)); gap: var(--space-12); }
    .cards li { display: grid; min-width: 0; }
    .card {
      all: unset; box-sizing: border-box; position: relative; display: grid; grid-template-rows: auto auto 1fr; min-width: 0; padding-bottom: var(--space-12); overflow: hidden; cursor: pointer;
      border-radius: var(--sheet-row-radius); background: var(--sheet-row-bg); transition: background-color var(--motion-effects);
    }
    .card:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--sheet-row-bg)); }
    .card[aria-disabled="true"] { cursor: default; }
    .card[aria-disabled="true"] > * { opacity: var(--state-disabled-content); }
    .card > .tick { position: absolute; top: var(--space-8); right: var(--space-8); opacity: 1; border-radius: var(--shape-full); background: var(--sheet-bg); color: var(--c-primary); }
    mh-file-thumb { height: var(--files-thumb-height); background: var(--c-surface-container-highest); }
    .kind {
      position: absolute; top: var(--space-8); left: var(--space-8); display: inline-flex; align-items: center; gap: var(--space-4); padding: var(--space-2) var(--space-10) var(--space-2) var(--space-6);
      border-radius: var(--shape-full); background: var(--files-badge-bg); color: var(--files-badge-fg); font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); font-weight: var(--weight-strong); --icon-size: var(--icon-xs);
    }
    .name { margin: var(--space-10) var(--space-12) 0; font-family: var(--share-code-font); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; }
    .use { margin: 0 var(--space-12); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); overflow-wrap: anywhere; }
    .use.idle { color: var(--c-tertiary); }
    /* on a phone one below the other: the example, what it is called and where it is used, and what it is */
    @media (width < ${PHONE_MAX_PX}px) {
      .filters { flex-wrap: nowrap; overflow-x: auto; margin: calc(-1 * var(--space-4)); padding: var(--space-4); scrollbar-width: none; }
      .cards { grid-template-columns: minmax(0, 1fr); gap: var(--space-4); }
      .card { grid-template: "thumb name kind" auto "thumb use kind" auto / var(--files-row-thumb) minmax(0, 1fr) auto; align-content: center; column-gap: var(--space-14); min-height: var(--files-row-thumb); padding: var(--space-6) var(--space-8) var(--space-6) var(--space-6); background: none; }
      .card:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
      mh-file-thumb { grid-area: thumb; align-self: center; height: var(--files-row-thumb); border-radius: var(--sheet-cell-radius); }
      .name { grid-area: name; align-self: end; margin: 0; }
      .use { grid-area: use; margin: 0; }
      .kind { grid-area: kind; position: static; align-self: center; padding: 0; background: none; color: var(--c-on-surface-variant); font-size: var(--type-body-s-size); }
      .kind mh-icon { display: none; }
      .card > .tick { top: var(--space-4); right: auto; left: var(--space-4); }
    }
  `];

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.more !== null) clearTimeout(this.more);
    this.more = null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('files') || changed.has('found')) {
      const { byName, idleAliases } = usesOf(this.view?.files ?? [], this.found ?? []);
      [this.uses, this.idleNames] = [byName, [...idleAliases.values()].flat()];
    }
    if (changed.has('searching') && !this.searching) this.query = '';
    if (changed.has('filter')) this.drawn = AT_ONCE;
  }

  protected override updated(): void {
    const { view } = this;
    if (view) for (const part of this.shadowRoot!.querySelectorAll<HTMLElement>('.bar span')) part.style.setProperty('--_part', `${100 * this.sizes(view)[part.className as FileKind] / Math.max(1, view.limit.bytes)}%`);
    if (this.drawn >= this.shown().length || this.more !== null) return;
    this.more = setTimeout(() => {
      this.more = null;
      this.drawn += AT_ONCE;
    }, BETWEEN_MS);
  }

  /** The focus in the search. */
  async focusSearch(): Promise<void> {
    await this.updateComplete;
    this.shadowRoot?.querySelector<MhTextField>('mh-text-field')?.focus();
  }

  /** Only what nothing uses, when there is any. */
  showUnused(): void {
    if (this.of('unused').length > 0) this.filter = 'unused';
  }

  /** Where to go on from a file when that is gone: what comes after it in the list, and then what is before it, the nearest first. */
  around(chosen: ChooseFileDetail): ChooseFileDetail[] {
    const shown = this.shown().map(chosenOf);
    const at = shown.findIndex((one) => alike(one, chosen));
    return at === -1 ? shown : [...shown.slice(at + 1), ...shown.slice(0, at).reverse()];
  }

  /** The focus on the button of the first of these that can be seen; false when there is none. */
  focusFirst(wanted: readonly ChooseFileDetail[]): boolean {
    const [cards, shown] = [this.shadowRoot?.querySelectorAll<HTMLElement>('.card'), this.shown().map(chosenOf)];
    for (const one of wanted) {
      const card = cards?.[shown.findIndex((other) => alike(other, one))];
      if (!card) continue;
      card.focus();
      return true;
    }
    return false;
  }

  private get view(): FilesView | undefined { return this.files?.source.view(); }

  /** No examples: in the safe look nothing is found, although it is in the list. */
  private get off(): boolean {
    const there = this.view?.files.find(({ lost }) => !lost);
    return this.safe || (there !== undefined && this.files!.find(there.name, there.kind) === null);
  }

  /** How much there is of each kind, with what was thrown away: that takes its room as well. */
  private sizes({ files, trash }: FilesView): Record<FileKind, number> {
    const all: Record<FileKind, number> = { photo: 0, font: 0, icon: 0 };
    for (const file of new Map([...trash, ...files].map((one) => [one.id, one])).values()) all[file.kind] += file.bytes + file.small;
    return all;
  }

  private of(filter: FilesFilter): readonly SeenFile[] {
    const view = this.view;
    if (!view) return [];
    if (filter === 'gone') return view.trash;
    const files = view.files.filter(({ kind }) => kindsOf(this.kind).includes(kind));
    if (filter === 'unused') return files.filter(({ name }) => (this.uses.get(name) ?? []).length === 0);
    return filter === 'all' ? files : files.filter(({ kind }) => kind === filter);
  }

  /** What is to be seen now, the newest first. */
  private shown(): readonly SeenFile[] {
    const typed = this.query.trim();
    const wanted = plain(typed);
    const when = (file: SeenFile): string => (isGone(file) ? file.gone : file.added);
    return this.of(this.filter)
      .filter(({ name, aliases }) => typed === '' || (wanted !== '' && [name, ...aliases].some((one) => plain(one).includes(wanted))))
      .sort((one, other) => (when(one) < when(other) ? 1 : when(one) > when(other) ? -1 : 0));
  }

  private emit(type: string, detail: unknown = null): void {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  override render() {
    const { t, files, view, kind } = this;
    if (!files || !view) return nothing;
    const why = files.source.why();
    if (why === 'wait') return html`<p class="say" role="status">${t('files.loading')}</p>`;
    if (why !== null) return html`<mh-note icon="info">${t(why === 'update' ? 'files.no.update' : 'files.noneHere')}</mh-note>`;
    const { where } = files.source;
    const may = files.source.mayChange();
    const library = kind === null;
    const [nothingYet, there] = [view.files.length + view.trash.length === 0, this.of('all').length > 0];
    const full = may && (view.used.files >= view.limit.files || view.limit.bytes - view.used.bytes < NEARLY_FULL);
    const tidy = library && may && (full || (this.found !== null && this.of('unused').length + this.idleNames.length > 0)) ? this.renderTidy(view, full) : nothing;
    return html`${may ? nothing : html`<mh-note icon="info">${t(where === 'door' ? 'files.no.away' : 'files.no.role')}</mh-note>`}
      ${library && !nothingYet ? this.renderRoom(view, where === 'browser') : nothing}
      ${full ? tidy : nothing}
      ${this.of('all').some(({ lost }) => lost === 'key') ? html`<mh-note icon="warning">${t('files.lost.key')}</mh-note>` : nothing}
      ${there && (this.searching || !library) ? html`<mh-text-field label=${t('files.search')} placeholder=${t('files.search')} icon="search" type="search" quiet .value=${this.query}
        @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.query = event.detail.value; }}></mh-text-field>` : nothing}
      ${nothingYet ? nothing : this.renderFilters(may)}
      ${this.renderCards(nothingYet && may)}
      ${full ? nothing : tidy}`;
  }

  private renderRoom(view: FilesView, browser: boolean) {
    const { t } = this;
    const { used, limit } = view;
    const sizes = this.sizes(view);
    const there = KINDS.filter((kind) => sizes[kind] > 0);
    return html`<div class="room">
      <div class="top"><b>${t(browser ? 'files.where.browser' : 'files.where.hub')}</b>
        <span>${t('files.room', { size: fileSize(used.bytes, t), limit: fileSize(limit.bytes, t), count: used.files, most: limit.files })}</span></div>
      <div class="bar" aria-hidden="true">${there.map((kind) => html`<span class=${kind}></span>`)}</div>
      <ul class="legend" role="list">${there.map((kind) => html`<li class=${kind}>${t(`files.kinds.${kind}`)} ${fileSize(sizes[kind], t)}</li>`)}</ul>
    </div>`;
  }

  /** What nothing uses, or the names that nothing has any more, and when it is nearly full how much is left. */
  private renderTidy({ used, limit }: FilesView, full: boolean) {
    const { t, idleNames } = this;
    const unused = this.of('unused');
    const size = fileSize(unused.reduce((sum, file) => sum + file.bytes + file.small, 0), t);
    const left = used.files >= limit.files ? t('files.no.count', { n: used.files }) : t('files.roomLeft', { size: fileSize(limit.bytes - used.bytes, t) });
    return html`<div class="row tidy"><mh-icon name="cleaning_services"></mh-icon><span class="label">${t('files.tidy')}
        ${full ? html`<small>${left}</small>` : nothing}${this.found === null ? nothing : html`<small>${unused.length === 0 && idleNames.length > 0 ? t('files.tidyNames', { names: someNames(idleNames, t) }) : t('files.tidyLine', { count: unused.length, size })}</small>`}</span>
      <mh-button variant="text" @click=${() => { this.emit('tidy'); }}>${t('files.tidy')}</mh-button></div>`;
  }

  private renderFilters(may: boolean) {
    const { t, kind } = this;
    const kinds = kindsOf(kind);
    if (kinds.length === 1) return nothing;
    const all: [FilesFilter, MessageKey][] = [['all', 'files.filter.all'], ...kinds.map((one): [FilesFilter, MessageKey] => [one, `files.kinds.${one}`])];
    if (kind === null && this.found !== null) all.push(['unused', 'files.filter.unused']);
    // away from home and on a device that only looks nobody is told what was thrown away
    if (kind === null && may) all.push(['gone', 'files.filter.gone']);
    return html`<div class="filters" role="group" aria-label=${t('files.filters')}>${all.map(([id, label]) => html`<button class="filter" aria-pressed=${this.filter === id ? 'true' : 'false'}
      @click=${() => { this.filter = id; }}>${t(label)} · ${this.of(id).length}</button>`)}</div>`;
  }

  private renderCards(begin: boolean) {
    const { t } = this;
    const shown = this.shown();
    if (shown.length === 0) return html`<p class="say" role="status">${t(begin ? (this.use ? `files.none.${this.use}` : 'files.none') : this.filter === 'gone' && this.query.trim() === '' ? 'files.noneGone' : 'files.noneFound')}</p>`;
    const [off, now] = [this.off, Date.now()];
    const taken = new Set(this.taken.map((ref) => assetName(ref) ?? ref));
    return html`<ul class="cards" role="list">${shown.slice(0, this.drawn).map((file) => this.renderCard(file, off, now, taken))}</ul>`;
  }

  private renderCard(file: SeenFile, off: boolean, now: number, taken: ReadonlySet<string>) {
    const { t } = this;
    const { name, kind, lost } = file;
    const word = t(`files.kind.${kind}`);
    const uses = this.uses.get(name) ?? [];
    const [said, spoken] = isGone(file) ? [daysLeft(file, now, t), true]
      : this.found === null ? ['', false] : [usedText(uses, t), uses.length === 0 || !isNamed(uses[0]!)];
    const trouble = lost ? t(`files.lost.${lost}`) : '';
    const label = [name, within(word), spoken ? within(said) : said, trouble].filter((part) => part !== '').join(', ');
    const chosen = [name, ...file.aliases].some((one) => taken.has(one));
    const cannot = chosen || (this.kind !== null && lost !== undefined);
    return html`<li><button class="card" aria-label=${label} aria-disabled=${cannot ? 'true' : nothing} aria-pressed=${taken.size > 0 ? String(chosen) : nothing}
        @click=${() => { if (!cannot) this.emit('choose-file', chosenOf(file)); }}>
      <mh-file-thumb .info=${file} .files=${this.files} .off=${off}></mh-file-thumb>
      <span class="kind"><mh-icon name=${KIND_ICONS[kind]}></mh-icon>${word}</span>${chosen ? html`<mh-icon class="tick" name="check_circle" filled></mh-icon>` : nothing}
      <span class="name">${name}</span>
      <span class="use ${uses.length === 0 && spoken && !isGone(file) && !lost ? 'idle' : ''}">${lost === 'missing' ? trouble : said}</span></button></li>`;
  }
}

if (!customElements.get('mh-files-list')) customElements.define('mh-files-list', MhFilesList);

declare global {
  interface HTMLElementTagNameMap { 'mh-files-list': MhFilesList }
}
