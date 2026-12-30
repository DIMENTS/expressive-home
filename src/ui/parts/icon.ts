import { LitElement, css, html } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { drawingOf, onIcons, ownIcon, type Drawing, type OwnIcon } from '../icons/active';
import type { IconName } from '../icons/icons';
import { motionOf, type Motion } from '../icons/living/state';
import type { IconSet } from '../icons/sets/types';
import { watchPlay } from '../own-play';
import { stillStyles } from './shared-styles';

/**
 * An icon of the app, in the set that the page uses; `set` keeps it to one set, whatever the page does. An outlined and a
 * filled variant lie on top of each other, so switching between them is a short cross-fade. With `file` it is a file of
 * the house, in the colour of the text or in its own colours, and the ordinary icon for as long as that cannot be shown.
 * With `living` it stands for something that runs now: it moves then, if somebody chose that and the icon is one that does.
 * The size comes from --icon-size (default --icon-l). Always hidden from screen readers: the meaning is carried by text
 * next to it.
 */
export class MhIcon extends LitElement {
  static override properties = {
    name: { type: String },
    filled: { type: Boolean, reflect: true },
    set: { type: String },
    file: { attribute: false },
    living: { attribute: false },
  };

  declare name: IconName | string;
  declare filled: boolean;
  /** Null follows the page. */
  declare set: IconSet | 'material' | null;
  declare file: { address: string | null; colours: boolean } | null;
  declare living: boolean;
  /** What was drawn last, and how that moves. */
  private shown: Drawing | OwnIcon | null = null;
  private motion: Motion | null = null;
  /** The sheet that cuts the file it shows now, or moves the icon, after the ones of the element itself. */
  private sheet: CSSStyleSheet | null = null;
  private stop: (() => void) | null = null;
  /** What moves is held while it is out of view. */
  private stopPlay: (() => void) | null = null;

  constructor() {
    super();
    this.name = 'info';
    this.filled = false;
    this.set = null;
    this.file = null;
    this.living = false;
  }

  static override styles = [stillStyles, css`
    :host {
      display: inline-grid; flex: none; vertical-align: middle;
      width: var(--icon-size, var(--icon-l)); height: var(--icon-size, var(--icon-l));
    }
    span { grid-area: 1 / 1; display: grid; transition: opacity var(--motion-effects); }
    svg { width: 100%; height: 100%; fill: currentColor; }
    .line svg { fill: none; stroke: currentColor; }
    .fill, :host([filled]) .outline { opacity: 0; }
    :host([filled]) .fill { opacity: 1; }
    img { display: block; width: 100%; height: 100%; object-fit: contain; }
    .mask { background: currentColor; -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat; }
    /* where the system chooses the colours it also takes the one behind things, and then nothing would be seen of the file */
    @media (forced-colors: active) { .mask { forced-color-adjust: none; background: CanvasText; } }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute('aria-hidden', 'true');
    this.stop = onIcons(this.follow);
    // something else can have been chosen while it was off the page
    this.follow();
    this.watch();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop?.();
    this.stop = null;
    this.watch();
  }

  /** What stands for the icon now. */
  private look(): Drawing | OwnIcon {
    const { file } = this;
    return (file?.address ? ownIcon(file.address, file.colours) : null) ?? drawingOf(this.name, this.set);
  }

  /** How that moves now. A file never does, nor the ordinary icon that stands there until it can be shown. */
  private moves(): Motion | null {
    return this.living && !this.file ? motionOf(this.name, this.set) : null;
  }

  /** Draws again when that became something else. */
  private readonly follow = (): void => {
    if (this.hasUpdated && (this.look() !== this.shown || this.moves() !== this.motion)) this.requestUpdate();
  };

  private watch(): void {
    if (this.motion && this.isConnected) {
      this.stopPlay ??= watchPlay(this);
      return;
    }
    this.stopPlay?.();
    this.stopPlay = null;
  }

  protected override updated(): void {
    this.watch();
    const sheet = this.motion?.sheet ?? (this.shown && 'mask' in this.shown ? this.shown.mask : null);
    if (sheet === this.sheet) return;
    const root = this.shadowRoot!;
    const others = root.adoptedStyleSheets.filter((one) => one !== this.sheet);
    root.adoptedStyleSheets = sheet ? [...others, sheet] : others;
    this.sheet = sheet;
  }

  override render() {
    const look = this.look();
    const motion = this.moves();
    this.shown = look;
    this.motion = motion;
    if (motion && 'svg' in motion) return html`<span>${unsafeHTML(motion.svg)}</span>`;
    const still = this.renderLook(look);
    return motion ? html`<span class=${motion.whole}>${still}</span>` : still;
  }

  private renderLook(look: Drawing | OwnIcon) {
    if ('mask' in look) return html`<span class="mask"></span>`;
    if ('address' in look) return html`<img alt="" draggable="false" crossorigin="anonymous" src=${look.address}>`;
    // one drawing for on and off: nothing to fade between
    if (look.filled === null) return html`<span class=${look.line ? 'line' : ''}>${unsafeHTML(look.svg)}</span>`;
    return html`<span class=${look.line ? 'outline line' : 'outline'}>${unsafeHTML(look.svg)}</span><span class="fill">${unsafeHTML(look.filled)}</span>`;
  }
}

if (!customElements.get('mh-icon')) customElements.define('mh-icon', MhIcon);

declare global {
  interface HTMLElementTagNameMap { 'mh-icon': MhIcon }
}
