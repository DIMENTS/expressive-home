import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { assetName } from '../../files/resolve';
import type { SeenFile } from '../../files/types';
import { t as dutch, type Translate } from '../../i18n';
import type { Backdrop, Focus, RoomPhoto } from '../../layout/types';
import { cardVeil } from '../../theme/photo-light';
import type { Mode } from '../../theme/types';
import type { FilesContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { photoFile } from '../model/photo-file';
import type { Size } from '../model/photo-math';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles } from './panel-styles';
import { pickFile } from './pick-file';
import '../parts/button';
import type { MhButton } from '../parts/button';
import '../parts/choice-group';
import '../parts/icon';
import '../parts/note';
import '../parts/photo-focus';
import '../parts/sheet';
import '../parts/switch';
import '../parts/veil-slider';

type Scope = 'board' | 'all';
/**
 * What the photo is behind, by its name. Of a room it lies on her card too: `card` is how large that is, null while nobody
 * knows; `popup`: rooms open as a pop-up now, which has no photo.
 */
export type BackdropSubject = { kind: 'board' | 'section'; name: string } | { kind: 'room'; name: string; icon: IconName; popup: boolean; card: Size | null };

/**
 * What becomes of the photo; null takes it away. `scope`: whether that is of this dashboard, or of all of them and this one
 * has none of its own any more. `house`: with it, what stands behind all of them from now on; absent leaves that. `typing`
 * names what is still being moved: all of that is one step to undo.
 */
export interface BackdropChangeDetail { backdrop: Backdrop | null; scope: Scope; house?: Backdrop | null; typing?: 'veil' | 'focus' }

/** What becomes of the photo of a room; null takes it away. `typing` as above. */
export interface RoomPhotoChangeDetail { photo: RoomPhoto | null; typing?: 'focus' }

/** An upright phone: there the least is seen of a photo that lies down. */
const PHONE: Size = { width: 390, height: 844 };
const MIDDLE: Focus = [50, 50];

/**
 * The photo behind a dashboard or a section, beside the dashboard itself, which is not dimmed: which one, what of it stays
 * in view, how strong the veil over it is, and what it is for. Every choice is reported at once as `backdrop-change`, and
 * `close` when it can go. A photo is chosen in the window with the files of the house. That of a room is the same, only
 * its veil is always measured and it is for the whole house: that one is reported as `room-photo-change`. A photo that was
 * just taken away can be asked back: `undo`.
 */
export class MhBackdropPanel extends LitElement {
  static override properties = {
    t: { attribute: false },
    subject: { attribute: false },
    backdrop: { attribute: false },
    photo: { attribute: false },
    scope: { type: String },
    house: { attribute: false },
    measured: { attribute: false },
    mode: { type: String },
    files: { attribute: false },
    undoable: { type: Boolean },
  };

  declare t: Translate;
  /** Null: the window is closed. */
  declare subject: BackdropSubject | null;
  /** The photo there is: that of the dashboard itself, or else the one of all of them. */
  declare backdrop: Backdrop | null;
  /** The photo of the room it is about. */
  declare photo: RoomPhoto | null;
  /** Whose photo that is. */
  declare scope: Scope;
  /** The photo of all dashboards, also where this one has its own. */
  declare house: Backdrop | null;
  /** The weakest veil that text reads on, for each mode this look can have; see `mh-veil-slider`. */
  declare measured: Partial<Record<Mode, number | null>>;
  /** The mode it is shown in now. */
  declare mode: Mode;
  /** The files of the house; another object each time they changed. */
  declare files: FilesContext | undefined;
  /** The last that was done is that the photo was taken away here: that can be undone, also where that of all dashboards took its place. */
  declare undoable: boolean;
  /** What the house had before this window put another photo there; undefined: it did not. */
  private housePhoto: Backdrop | null | undefined = undefined;
  /** Counts what the window was about: a photo that was asked for before is not for what it is about now. */
  private turn = 0;
  /** The button that took the photo away, or asked it back, goes with that: what is awaited, for the focus to go on. */
  private awaits: 'none' | 'photo' | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.subject = null;
    this.backdrop = null;
    this.photo = null;
    this.scope = 'board';
    this.house = null;
    this.measured = {};
    this.mode = 'light';
    this.files = undefined;
    this.undoable = false;
  }

  static override styles = [sharedStyles, panelStyles, css`
    .stack { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-20); }
    .help { margin: var(--space-8) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    .row > mh-icon { flex: none; color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .called { overflow-wrap: anywhere; }
    .foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-8); }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('subject')) return;
    const was = changed.get('subject') ?? null;
    if (was?.kind === this.subject?.kind && was?.name === this.subject?.name) return;
    this.turn += 1;
    [this.housePhoto, this.awaits] = [undefined, null];
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (this.awaits === null || !(changed.has('backdrop') || changed.has('photo'))) return;
    const there = (this.now === null ? 'none' : 'photo') === this.awaits;
    this.awaits = null;
    if (there) void this.focusPick();
  }

  private async focusPick(): Promise<void> {
    const button = this.shadowRoot?.querySelector<MhButton>('.pick');
    // one that is new has to be drawn first
    await button?.updateComplete;
    button?.focus();
  }

  private emit(detail: BackdropChangeDetail): void {
    this.dispatchEvent(new CustomEvent('backdrop-change', { detail, bubbles: true, composed: true }));
  }

  private tellRoom(detail: RoomPhotoChangeDetail): void {
    this.dispatchEvent(new CustomEvent('room-photo-change', { detail, bubbles: true, composed: true }));
  }

  /** The photo there is of what it is about. */
  private get now(): Backdrop | RoomPhoto | null {
    return this.subject?.kind === 'room' ? this.photo : this.backdrop;
  }

  /** Something else of the photo there is; what still comes in once it is gone changes nothing. */
  private set(change: Partial<Backdrop>, typing?: 'veil' | 'focus'): void {
    if (!this.subject || !this.backdrop) return;
    this.emit({ backdrop: { ...this.backdrop, ...change }, scope: this.scope, ...(typing ? { typing } : {}) });
  }

  private async pick(): Promise<void> {
    const { turn } = this;
    const file = await pickFile(this, 'photo');
    // the window went on to something else, or is gone
    if (!this.isConnected || turn !== this.turn) return;
    const { backdrop, photo, scope } = this;
    if (file !== null && file !== this.now?.file) {
      if (this.subject?.kind === 'room') this.tellRoom({ photo: { file, focus: MIDDLE, ...(photo?.page === false ? { page: false } : {}) } });
      else this.emit({ backdrop: { file, focus: MIDDLE, phone: backdrop?.phone ?? true }, scope });
    }
    await this.updateComplete;
    // once the other window is closed, which gives the focus back too
    requestAnimationFrame(() => { if (turn === this.turn) void this.focusPick(); });
  }

  private takeAway(): void {
    [this.awaits, this.housePhoto] = ['none', undefined];
    if (this.subject?.kind === 'room') this.tellRoom({ photo: null });
    else this.emit({ backdrop: null, scope: this.scope });
  }

  private askBack(): void {
    this.awaits = 'photo';
    this.dispatchEvent(new CustomEvent('undo', { bubbles: true, composed: true }));
  }

  private setScope(scope: Scope): void {
    const { backdrop, housePhoto } = this;
    if (!backdrop || scope === this.scope) return;
    if (scope === 'all') {
      this.housePhoto = this.house;
      this.emit({ backdrop, scope });
      return;
    }
    // one that was there for all of them before this window stays there
    this.housePhoto = undefined;
    this.emit({ backdrop, scope, ...(housePhoto === undefined ? {} : { house: housePhoto }) });
  }

  /** What has to be said of a photo that is not to be seen; nothing while it is not known what the house has. */
  private whyNot(file: SeenFile | undefined): string | null {
    const { t, files } = this;
    if (file) return file.lost ? t(`files.lost.${file.lost}`) : t('backdrop.safe');
    return files?.source.why() === null ? t('backdrop.missing') : null;
  }

  /** The photo with the point that stays in view. */
  private renderFocus(focus: Focus, file: SeenFile, src: string | null) {
    const { t, subject } = this;
    const point = (event: CustomEvent<{ value: Focus }>) => {
      event.stopPropagation();
      const { value } = event.detail;
      if (this.subject?.kind !== 'room') this.set({ focus: value }, 'focus');
      else if (this.photo) this.tellRoom({ photo: { ...this.photo, focus: value }, typing: 'focus' });
    };
    return html`<section><mh-photo-focus .t=${t} .src=${src} .photo=${{ width: file.width ?? 0, height: file.height ?? 0 }} .frame=${subject?.kind === 'board' ? PHONE : subject?.kind === 'room' ? subject.card : null} .value=${focus}
        @slide=${point} @commit=${point}></mh-photo-focus>
      <p class="help">${t('backdrop.focus')}</p></section>`;
  }

  private renderVeil(backdrop: Backdrop) {
    const slid = (event: CustomEvent<{ value: number }>) => { event.stopPropagation(); this.set({ veil: event.detail.value }, 'veil'); };
    const auto = (event: Event) => {
      event.stopPropagation();
      if (!this.subject || !this.backdrop) return;
      const { veil: _veil, ...rest } = this.backdrop;
      this.emit({ backdrop: rest, scope: this.scope });
    };
    return html`<section><mh-veil-slider .t=${this.t} .value=${backdrop.veil ?? null} .least=${this.measured} mode=${this.mode} @slide=${slid} @commit=${slid} @auto=${auto}></mh-veil-slider></section>`;
  }

  private renderScope() {
    const { t, scope } = this;
    return html`<section><h3>${t('backdrop.scope')}</h3>
      <mh-choice-group label=${t('backdrop.scope')} .value=${scope} .options=${[{ id: 'board', label: t('backdrop.scopeBoard') }, { id: 'all', label: t('backdrop.scopeAll') }]}
        @change=${(event: CustomEvent<{ value: Scope }>) => { event.stopPropagation(); this.setScope(event.detail.value); }}></mh-choice-group>
      ${scope === 'all' ? html`<p class="help">${t('backdrop.scopeAllHelp')}</p>` : nothing}</section>`;
  }

  private renderBackdrop(backdrop: Backdrop) {
    const { t, files } = this;
    const file = photoFile(files, backdrop.file);
    const found = files?.find(backdrop.file, 'photo') ?? null;
    const why = found ? null : this.whyNot(file);
    return html`${found ? this.renderFocus(backdrop.focus, found.info, found.address('small')) : nothing}
      ${why === null ? nothing : html`<mh-note icon="info" role="status">${why}</mh-note>`}
      <section><h3>${t('backdrop.photo')}</h3><div class="row"><mh-icon name="photo_library"></mh-icon><span class="label called">${file?.name ?? assetName(backdrop.file)}</span>
        <mh-button class="pick" variant="tonal" small @click=${() => { void this.pick(); }}>${t('backdrop.other')}</mh-button></div></section>
      ${found ? this.renderVeil(backdrop) : nothing}
      ${this.subject?.kind === 'board' ? this.renderScope() : nothing}
      <div class="row"><mh-icon name="mobile"></mh-icon><span class="label">${t('backdrop.phone')}</span>
        <mh-switch label=${t('backdrop.phone')} ?checked=${backdrop.phone} @change=${(event: CustomEvent<{ checked: boolean }>) => { event.stopPropagation(); this.set({ phone: event.detail.checked }); }}></mh-switch></div>
      ${this.renderAskBack()}
      <div class="foot"><mh-button variant="danger" @click=${() => { this.takeAway(); }}><mh-icon name="delete"></mh-icon>${t('backdrop.remove')}</mh-button>
        <mh-button variant="tonal" @click=${() => { this.close(); }}>${t('edit.done')}</mh-button></div>`;
  }

  /** Of a room there is nothing to choose of the veil: it says how strong that is on her card, and that it is measured. */
  private renderRoom(photo: RoomPhoto, popup: boolean) {
    const { t, files } = this;
    const found = files?.find(photo.file, 'photo') ?? null;
    const why = found ? null : this.whyNot(photoFile(files, photo.file));
    const least = this.measured[this.mode];
    const { page: _page, ...plain } = photo;
    return html`${found ? html`${this.renderFocus(photo.focus, found.info, found.address('small'))}
        <section><h3>${t('veil.title')}</h3><div class="row"><mh-icon name="check"></mh-icon><span class="label" role="status">${least === undefined ? t('veil.measuring') : t('roomPhoto.auto', { n: cardVeil(least) })}</span></div></section>` : nothing}
      ${why === null ? nothing : html`<mh-note icon="info" role="status">${why}</mh-note>`}
      <section><div class="row"><mh-icon name="wallpaper"></mh-icon><span class="label">${t('roomPhoto.page')}</span>
        <mh-switch label=${t('roomPhoto.page')} ?checked=${photo.page !== false} @change=${(event: CustomEvent<{ checked: boolean }>) => {
          event.stopPropagation();
          this.tellRoom({ photo: event.detail.checked ? plain : { ...plain, page: false } });
        }}></mh-switch></div>
        ${popup ? html`<p class="help">${t('roomPhoto.pagePopup')}</p>` : nothing}</section>
      <div class="foot"><mh-button variant="danger" @click=${() => { this.takeAway(); }}><mh-icon name="delete"></mh-icon>${t('roomPhoto.remove')}</mh-button>
        <mh-button class="pick" variant="tonal" @click=${() => { void this.pick(); }}><mh-icon name="photo_library"></mh-icon>${t('roomPhoto.other')}</mh-button></div>`;
  }

  private renderAskBack() {
    return this.undoable ? html`<div class="foot"><mh-button variant="tonal" @click=${() => { this.askBack(); }}><mh-icon name="undo"></mh-icon>${this.t('edit.undo')}</mh-button></div>` : nothing;
  }

  private renderNone() {
    const { t } = this;
    return html`<section><h3>${t('backdrop.photo')}</h3><div class="row"><mh-icon name="photo_library"></mh-icon><span class="label">${t(this.subject?.kind === 'room' ? 'roomPhoto.none' : 'backdrop.none')}</span>
      <mh-button class="pick" variant="tonal" small @click=${() => { void this.pick(); }}>${t('backdrop.choose')}</mh-button></div></section>
      ${this.renderAskBack()}`;
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  private renderInside(subject: BackdropSubject) {
    const { backdrop, photo } = this;
    if (subject.kind === 'room') return photo ? this.renderRoom(photo, subject.popup) : this.renderNone();
    return backdrop ? this.renderBackdrop(backdrop) : this.renderNone();
  }

  override render() {
    const { t, subject } = this;
    const room = subject?.kind === 'room' ? subject : null;
    const about = subject === null ? '' : t(room ? 'roomPhoto.house' : subject.kind === 'board' ? 'backdrop.ofBoard' : 'backdrop.ofSection', { name: subject.name });
    return html`<mh-sheet .t=${t} ?open=${subject !== null} beside heading=${room ? t('roomPhoto.title', { name: room.name }) : t('backdrop.title')} subheading=${about} icon=${room?.icon ?? 'wallpaper'}
      @close=${(event: Event) => { event.stopPropagation(); this.close(); }}>
      ${subject === null ? nothing : html`<div class="stack">${this.renderInside(subject)}</div>`}</mh-sheet>`;
  }
}

if (!customElements.get('mh-backdrop-panel')) customElements.define('mh-backdrop-panel', MhBackdropPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-backdrop-panel': MhBackdropPanel }
}
