import { LitElement, css, html, nothing } from 'lit';
import type { FileKind, SeenFile } from '../../files/types';
import type { FilesContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { inOwnColours } from '../model/tile-icon';
import { watchNear } from './photo';
import { sharedStyles } from './shared-styles';
import './icon';

/** The icon of each kind of file. */
export const KIND_ICONS: Readonly<Record<FileKind, IconName>> = { photo: 'image', font: 'text_fields', icon: 'interests' };
/** Two letters say what a font looks like, in every language. */
const LETTERS = 'Aa';

/**
 * The example of one file of the house: a photo in its small version, an icon, or two letters of a font. It fills whatever
 * holds it and asks for its contents once it is in sight; until they are there, and when they cannot be, there is the icon
 * of its kind. A font is on the page for only as long as its example is. Hidden from screen readers: whoever draws it says
 * what the file is.
 */
export class MhFileThumb extends LitElement {
  static override properties = {
    info: { attribute: false },
    files: { attribute: false },
    off: { type: Boolean },
    near: { state: true },
    shown: { state: true },
    letters: { state: true },
  };

  declare info: SeenFile;
  /** Another object each time they changed, so that what was not here yet is asked for again. */
  declare files: FilesContext | undefined;
  /** No examples, only the kind: as in the safe look, where a file the browser stumbles over can still be thrown away. */
  declare off: boolean;
  private declare near: boolean;
  /** The photo that can be seen now, by its address. */
  private declare shown: string | null;
  /** The font on the page for this example. */
  private declare letters: FontFace | null;
  /** Which contents the font is of, or is asked for. */
  private lettersOf: string | null = null;
  private stop: (() => void) | null = null;

  constructor() {
    super();
    this.info = undefined as unknown as SeenFile;
    this.files = undefined;
    this.off = false;
    this.near = false;
    this.shown = null;
    this.letters = null;
  }

  static override styles = [sharedStyles, css`
    :host { position: relative; display: grid; place-items: center; overflow: hidden; --icon-size: var(--files-specimen-size); }
    mh-icon { color: var(--c-on-surface-variant); }
    .letters { font-family: var(--_letters); font-size: var(--files-specimen-size); line-height: var(--type-hero-line); color: var(--c-on-surface); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute('aria-hidden', 'true');
    this.stop = watchNear(this, (near) => {
      if (!near) return;
      // from now on it stays: what goes out of sight and comes back is not asked for again
      this.near = true;
      this.stop?.();
      this.stop = null;
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop?.();
    [this.stop, this.near] = [null, false];
    this.dropLetters();
  }

  protected override willUpdate(): void {
    this.askLetters();
  }

  /** Whether its contents may be asked for: not of what nobody sees, nor of what is lost. */
  private get asks(): boolean {
    return this.near && !this.off && !this.info.lost && this.files !== undefined;
  }

  private dropLetters(): void {
    if (this.letters) document.fonts.delete(this.letters);
    [this.letters, this.lettersOf] = [null, null];
  }

  /** Brings the font on the page in line with what the example is of now. */
  private askLetters(): void {
    const { id, kind } = this.info;
    const wanted = this.asks && kind === 'font' && typeof FontFace === 'function' ? id : null;
    if (wanted === this.lettersOf) return;
    this.dropLetters();
    this.lettersOf = wanted;
    if (wanted !== null) void this.loadLetters(wanted);
  }

  private async loadLetters(id: string): Promise<void> {
    const bytes = await this.files!.source.bytes(id);
    let face: FontFace | null = null;
    try {
      face = bytes && await new FontFace(`seen-${id}`, bytes as BufferSource).load();
    } catch {
      // then its icon stays
    }
    if (this.lettersOf !== id) return;
    if (!bytes) {
      // not here yet: the files say when it can be asked for again
      this.lettersOf = null;
      return;
    }
    if (!face) return;
    document.fonts.add(face);
    this.style.setProperty('--_letters', face.family);
    this.letters = face;
  }

  override render() {
    const { info, info: { id, kind, small, lost }, asks, files } = this;
    if (this.letters && asks) return html`<span class="letters">${LETTERS}</span>`;
    const address = asks && kind !== 'font' ? files!.source.address(id, small > 0 ? 'small' : 'whole') : null;
    if (kind === 'icon' && address) return html`<mh-icon name=${KIND_ICONS.icon} .file=${{ address, colours: inOwnColours(info) }}></mh-icon>`;
    return html`${address !== null && address === this.shown ? nothing : html`<mh-icon name=${lost ? 'warning' : KIND_ICONS[kind]}></mh-icon>`}
      ${address === null ? nothing : html`<mh-photo .src=${address} @photo-shown=${(event: CustomEvent<{ src: string }>) => { this.shown = event.detail.src; }}
        @photo-failed=${() => { this.shown = null; }}></mh-photo>`}`;
  }
}

if (!customElements.get('mh-file-thumb')) customElements.define('mh-file-thumb', MhFileThumb);

declare global {
  interface HTMLElementTagNameMap { 'mh-file-thumb': MhFileThumb }
}
