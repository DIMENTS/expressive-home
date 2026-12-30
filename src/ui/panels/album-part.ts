import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { assetName } from '../../files/resolve';
import type { FilesNo, SeenFile } from '../../files/types';
import type { FoundUse } from '../../files/uses';
import { t as dutch, type Translate } from '../../i18n';
import { fileSize } from '../../i18n/format';
import { newLayoutId } from '../../layout/edit';
import { LIMITS, type Album } from '../../layout/types';
import type { FilesContext } from '../app/context';
import { albumName } from '../model/album-name';
import { photoFile } from '../model/photo-file';
import { sharedStyles } from '../parts/shared-styles';
import './file-picker';
import type { MhFilePicker, PickFilesDetail } from './file-picker';
import '../parts/button';
import type { MhButton } from '../parts/button';
import '../parts/file-thumb';
import '../parts/fold-row';
import '../parts/icon';
import '../parts/note';
import '../parts/text-field';
import type { MhTextField } from '../parts/text-field';

/** An album as it is from now on. `typing`: its name is still being typed, which is one step to undo; `out`: a photo was taken out of it. */
export interface SetAlbumDetail { album: Album; typing?: 'name'; out?: true }

/** Why the library took no more: then the album has to say what did come in. */
const FULL: readonly (FilesNo | null)[] = ['full', 'count'];

/** Of what was added last, how many came in; `full`: then there was no more room, and otherwise why stands with each of them. */
interface Partly { n: number; asked: number; full: boolean }

/**
 * The albums of the house for the photo frame. It is a list in which one album at a time is unfolded, with its name and
 * its photos in their order; while `adding` names an album it lets somebody choose photos for that one instead. Reports
 * `set-album`, `remove-album` { id }, `add-photos` { id } to come to that choice, and `open-files` for tidying up. Photos that
 * are being added go on out of sight for as long as it is on the page, so whoever holds it keeps it there while it is
 * `unfinished`. The one that was under way when its window closed is reported too: that holder has to listen to the element itself.
 */
export class MhAlbumPart extends LitElement {
  static override properties = {
    t: { attribute: false },
    albums: { attribute: false },
    now: { attribute: false },
    files: { attribute: false },
    found: { attribute: false },
    safe: { type: Boolean },
    adding: { attribute: false },
    unfolded: { state: true },
    chosen: { state: true },
  };

  declare t: Translate;
  declare albums: readonly Album[];
  /** The albums as they are at this moment, from whoever holds it: when it is off the page it gets no others. */
  declare now: () => readonly Album[];
  /** The files of the house; another object each time they changed. */
  declare files: FilesContext | undefined;
  /** What is in use, wherever it is, for the names of files that are added; null where that is not known. */
  declare found: readonly FoundUse[] | null;
  /** The page is in the safe look: no examples. */
  declare safe: boolean;
  /** The album photos are being added to; null: the list. */
  declare adding: string | null;
  /** The album that is open in the list. */
  private declare unfolded: string | null;
  /** The photo in it that something can be done with. */
  private declare chosen: string | null;
  /** By album, what somebody still has to know of the photos that were added to it. */
  private readonly partly = new Map<string, Partly>();
  /** The albums photos can be chosen for: the one that is shown, and out of sight those that still get some, or where why not is still to be read. */
  private pickers: readonly string[] = [];
  /** The album that was just made: its name is asked for first. */
  private fresh: string | null = null;
  /** What gets the focus once the photos stand as they do now. */
  private next: 'earlier' | 'later' | { at: number } | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.albums = [];
    this.now = () => this.albums;
    this.files = undefined;
    this.found = null;
    this.safe = false;
    this.adding = null;
    this.unfolded = null;
    this.chosen = null;
  }

  static override styles = [sharedStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); }
    [hidden] { display: none; }
    p { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    ul { list-style: none; margin: 0; padding: 0; }
    mh-button { justify-self: start; }
    .albums { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .album { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-16); --field-bg: var(--sheet-bg); }
    /* what can be done with a photo stands under its row, and the others go on beside it */
    .photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--album-thumb-size), 1fr)); grid-auto-flow: row dense; gap: var(--space-8); }
    .photo {
      all: unset; position: relative; box-sizing: border-box; display: grid; width: 100%; aspect-ratio: 1; overflow: hidden; cursor: pointer; border-radius: var(--album-thumb-radius);
      background: var(--c-surface-container-high); color: var(--c-on-surface-variant); --icon-size: var(--icon-l);
    }
    .photo > mh-icon { place-self: center; }
    /* over the photo itself */
    .photo[aria-expanded="true"]::after { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 var(--focus-width) var(--c-primary); }
    .photo:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .do { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
    .moves { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    .out { max-width: 100%; }
    .out span { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
  `];

  private emit(type: 'set-album' | 'remove-album' | 'add-photos' | 'open-files', detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private set(detail: SetAlbumDetail): void {
    this.emit('set-album', detail);
  }

  private albumOf(id: string | null): Album | undefined {
    return id === null ? undefined : this.albums.find((album) => album.id === id);
  }

  private pickerOf(id: string): MhFilePicker | undefined {
    return [...this.shadowRoot!.querySelectorAll('mh-file-picker')].find((picker) => picker.dataset.album === id);
  }

  /** There is something it would take along when it went: photos that are still being added, or what became of them. */
  get unfinished(): boolean { return this.pickers.length > 0 || this.partly.size > 0; }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const { adding, partly } = this;
    // whoever comes back there reads why
    if (changed.has('adding') && adding !== null && partly.get(adding)?.full === false) partly.delete(adding);
    const pickers = this.pickers.filter((id) => this.albumOf(id) && (id === adding || this.pickerOf(id)?.busy || partly.get(id)?.full === false));
    // a new one always comes last: one that is moved would begin anew
    this.pickers = adding === null || !this.albumOf(adding) || pickers.includes(adding) ? pickers : [...pickers, adding];
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (!changed.has('albums')) return;
    if (this.fresh !== null && this.albumOf(this.fresh)) {
      this.fresh = null;
      void this.focusOn<MhTextField>('mh-text-field');
    }
    const { next } = this;
    this.next = null;
    if (next === null) return;
    if (typeof next === 'object') {
      const photos = this.shadowRoot!.querySelectorAll<HTMLElement>('.photo');
      const photo = photos[Math.min(next.at, photos.length - 1)];
      if (photo) photo.focus();
      else void this.focusAdd();
      return;
    }
    // at the end of the row its own button does nothing any more
    void this.focusOn<MhButton>(this.shadowRoot!.querySelector<MhButton>(`.${next}`)?.disabled ? `.${next === 'later' ? 'earlier' : 'later'}` : `.${next}`);
  }

  /** The focus to something that may be new, and is drawn first. */
  private async focusOn<E extends LitElement>(selector: string): Promise<void> {
    const element = this.shadowRoot?.querySelector<E>(selector);
    await element?.updateComplete;
    element?.focus();
  }

  /** The focus to where photos are added to the album that is open. */
  async focusAdd(): Promise<void> {
    await this.updateComplete;
    await this.focusOn<MhButton>('.add');
  }

  /** The focus to the top of the list, such as when the album that had it is gone. */
  async focusList(): Promise<void> {
    await this.updateComplete;
    await this.focusOn<MhButton>('.make');
  }

  private make(): void {
    const album: Album = { id: newLayoutId('a'), name: '', photos: [] };
    [this.fresh, this.unfolded, this.chosen] = [album.id, album.id, null];
    this.set({ album });
  }

  private unfold(id: string, open: boolean): void {
    if (!open && this.unfolded !== id) return;
    [this.unfolded, this.chosen] = [open ? id : null, null];
  }

  private move(album: Album, at: number, step: -1 | 1): void {
    const photos = [...album.photos];
    [photos[at], photos[at + step]] = [photos[at + step]!, photos[at]!];
    this.next = step < 0 ? 'earlier' : 'later';
    this.set({ album: { ...album, photos } });
  }

  private takeOut(album: Album, at: number): void {
    [this.next, this.chosen] = [{ at }, null];
    this.set({ album: { ...album, photos: album.photos.filter((_, index) => index !== at) }, out: true });
  }

  private picked(id: string, { refs, asked, no }: PickFilesDetail): void {
    this.requestUpdate();
    const album = this.now().find((one) => one.id === id);
    if (!album) return;
    // under a name it had before it is still the same one
    const nameOf = (ref: string): string => photoFile(this.files, ref)?.name ?? assetName(ref) ?? ref;
    const there = new Set(album.photos.map(nameOf));
    const all = [...album.photos];
    for (const ref of refs) {
      const name = nameOf(ref);
      if (!there.has(name)) all.push(ref);
      there.add(name);
    }
    const photos = all.slice(0, LIMITS.albumPhotos);
    const full = FULL.includes(no);
    // on its own page it can be seen what became of each
    if (full || (id !== this.adding && refs.length < asked)) this.partly.set(id, { n: refs.length - (all.length - photos.length), asked, full });
    else this.partly.delete(id);
    if (photos.length > album.photos.length) this.set({ album: { ...album, photos } });
  }

  /** What is in it, and how large that is: a photo that is there twice counts once. */
  private about({ photos }: Album): string {
    const { t, files } = this;
    if (photos.length === 0) return t('album.empty');
    const there = new Map(photos.flatMap((ref) => { const file = photoFile(files, ref); return file ? [[file.id, file.bytes + file.small] as const] : []; }));
    const size = fileSize([...there.values()].reduce((sum, bytes) => sum + bytes, 0), t);
    return photos.length === 1 ? t('album.count.one', { size }) : t('album.count.other', { n: photos.length, size });
  }

  /** What did not fit, of the files or of the album itself. */
  private renderLimits(album: Album) {
    const { t } = this;
    const partly = this.partly.get(album.id);
    return html`${partly?.full ? html`<mh-note icon="warning" role="alert">${t('album.partly', { n: partly.n, asked: partly.asked })}</mh-note>
        <mh-button variant="tonal" small @click=${() => { this.emit('open-files', { start: 'tidy' }); }}>${t('files.tidy')}</mh-button>` : partly ? html`<p role="status">${t('album.some', { n: partly.n, asked: partly.asked })}</p>` : nothing}
      ${album.photos.length >= LIMITS.albumPhotos ? html`<p role="status">${t('album.fullPhotos', { n: LIMITS.albumPhotos })}</p>` : nothing}`;
  }

  /** Why a photo cannot be shown; null when it can, or when that is not known. */
  private lostWhy(file: SeenFile | undefined): string | null {
    const { t, files } = this;
    return file?.lost ? t(`files.lost.${file.lost}`) : !file && files?.source.why() === null ? t('backdrop.missing') : null;
  }

  /** What can be done with the photo that was tapped. */
  private renderActions(album: Album, at: number, why: string | null, name: string, place: string) {
    const { t } = this;
    return html`<li class="do"><p role="status">${place}</p>${why === null ? nothing : html`<p>${why}</p>`}
      <div class="moves"><mh-button class="earlier" variant="tonal" small ?disabled=${at === 0} @click=${() => { this.move(album, at, -1); }}><mh-icon name="arrow_back"></mh-icon>${t('edit.section.earlier')}</mh-button>
        <mh-button class="later" variant="tonal" small ?disabled=${at === album.photos.length - 1} @click=${() => { this.move(album, at, 1); }}><mh-icon name="arrow_forward"></mh-icon>${t('edit.section.later')}</mh-button></div>
      <mh-button class="out" variant="danger" small @click=${() => { this.takeOut(album, at); }}><mh-icon name="remove"></mh-icon><span>${t('album.takeOut', { name })}</span></mh-button></li>`;
  }

  private renderPhoto(album: Album, ref: string, at: number) {
    const { t, files, safe, chosen } = this;
    const file = photoFile(files, ref);
    const name = file?.name ?? assetName(ref) ?? ref;
    const place = t('frame.place', { name, n: at + 1, count: album.photos.length });
    const why = this.lostWhy(file);
    return html`<li><button class="photo" aria-label=${why === null ? place : `${place}, ${why}`} aria-expanded=${String(chosen === ref)} @click=${() => { this.chosen = chosen === ref ? null : ref; }}>
        ${file ? html`<mh-file-thumb .info=${file} .files=${files} .off=${safe}></mh-file-thumb>` : html`<mh-icon name="warning"></mh-icon>`}</button></li>
      ${chosen === ref ? this.renderActions(album, at, why, name, place) : nothing}`;
  }

  private renderAlbum(album: Album) {
    const { t } = this;
    // full, but why one of them did not come is still to be read there
    const full = album.photos.length >= LIMITS.albumPhotos && this.partly.get(album.id)?.full !== false;
    return html`<div class="album">
      <mh-text-field label=${t('album.name')} .value=${album.name} maxlength=${LIMITS.nameLength}
        @input=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.set({ album: { ...album, name: event.detail.value }, typing: 'name' }); }}></mh-text-field>
      ${album.photos.length > 0 ? html`<ul class="photos" role="list">${repeat(album.photos, (ref) => ref, (ref, at) => this.renderPhoto(album, ref, at))}</ul>` : nothing}
      <mh-button class="add" variant="tonal" ?disabled=${full} @click=${() => { this.emit('add-photos', { id: album.id }); }}><mh-icon name="add_photo_alternate"></mh-icon>${t('album.add')}</mh-button>
      ${this.pickerOf(album.id)?.busy ? html`<p role="status">${t('album.adding')}</p>` : nothing}${this.renderLimits(album)}
      <mh-button variant="danger" @click=${() => { this.emit('remove-album', { id: album.id }); }}><mh-icon name="delete"></mh-icon>${t('album.remove')}</mh-button></div>`;
  }

  private renderList() {
    const { t, albums, unfolded } = this;
    const full = albums.length >= LIMITS.albums;
    return html`<mh-button class="make" variant="tonal" ?disabled=${full} @click=${() => { this.make(); }}><mh-icon name="add"></mh-icon>${t('album.new')}</mh-button>
      ${full ? html`<p>${t('album.fullAlbums', { n: LIMITS.albums })}</p>` : nothing}
      <div class="albums">${repeat(albums, ({ id }) => id, (album) => html`<mh-fold-row icon="photo_library" heading=${albumName(album, t)} sub=${this.about(album)} .open=${album.id === unfolded}
        @toggle=${(event: CustomEvent<{ open: boolean }>) => { event.stopPropagation(); this.unfold(album.id, event.detail.open); }}>${album.id === unfolded ? this.renderAlbum(album) : nothing}</mh-fold-row>`)}</div>`;
  }

  private renderPicker(album: Album) {
    const { t, files, found, safe } = this;
    return html`<mh-file-picker data-album=${album.id} ?hidden=${album.id !== this.adding} .t=${t} .files=${files} .found=${found} kind="photo" many .taken=${album.photos} .safe=${safe}
      @pick-files=${(event: CustomEvent<PickFilesDetail>) => { event.stopPropagation(); this.picked(album.id, event.detail); }}></mh-file-picker>`;
  }

  override render() {
    const album = this.albumOf(this.adding);
    return html`${album ? this.renderLimits(album) : this.renderList()}${repeat(this.pickers, (id) => id, (id) => this.renderPicker(this.albumOf(id)!))}`;
  }
}

if (!customElements.get('mh-album-part')) customElements.define('mh-album-part', MhAlbumPart);

declare global {
  interface HTMLElementTagNameMap { 'mh-album-part': MhAlbumPart }
}
