import { css, html, nothing, type CSSResult, type PropertyValues } from 'lit';
import { applyTokens, tokensRead } from '../../theme/engine';
import type { FoundFile } from '../../files/resolve';
import { withoutOwnLetter } from '../../theme/letters';
import type { ThemeFile } from '../../theme/look';
import { computeLook, isOverPhoto, overPhoto, styleOf, type LivePart } from '../../theme/styles';
import type { Mode } from '../../theme/types';
import type { FilesContext } from '../app/context';
import '../backdrop';
import { photoLights } from '../model/photo-lights';
import { behindPage, MIDDLE, themePhoto } from '../model/theme-photo';
import { ChoiceBase, type ChoiceOption } from './choice-group';
import { sharedStyles } from './shared-styles';

/** A theme to choose, shown as a little dashboard in its own colours, with its colour and light or dark. */
export interface LookOption extends ChoiceOption {
  note: string;
  file: ThemeFile;
  seed: string;
  mode: Mode;
  /** What follows something, as its card shows it. */
  live?: LivePart;
  /** A theme to begin with, which nobody has yet: choosing it asks for it to be kept. */
  starter?: boolean;
  /** Why it cannot be chosen, in place of the note. */
  reason?: string;
}

/**
 * The cards to choose a theme: each a little dashboard drawn by the app with that theme's own values, on the photo of the
 * theme under the veil it has on the page, as a radio group with one tab stop. Reports `change` with { value: the theme's id },
 * and `look-starter` with { id } for a theme to begin with: that is chosen once somebody keeps it, and the arrow keys only pass it.
 */
export class MhLookPicker extends ChoiceBase {
  static override properties = { ...ChoiceBase.properties, files: { attribute: false } };

  declare options: LookOption[];
  /** The files of the house, for the photos of the themes; without them a card has none. */
  declare files: FilesContext | undefined;
  private readonly lights = photoLights(() => this.requestUpdate());
  /** What each little dashboard was last drawn with. */
  private drawn = new WeakMap<HTMLElement, string>();

  static override styles: CSSResult[] = [sharedStyles, css`
    :host { display: block; }
    .group { display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--look-picker-min), 1fr)); gap: var(--space-10); }
    .option {
      cursor: pointer; display: grid; align-content: start; gap: var(--space-6); padding: var(--look-card-pad); min-width: 0;
      border-radius: var(--look-card-radius); background: var(--look-card-bg); color: var(--look-card-fg);
      transition: box-shadow var(--motion-effects);
    }
    .option:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--look-card-bg)); }
    .option[aria-checked="true"] { box-shadow: inset 0 0 0 var(--look-card-ring) var(--c-primary); }
    .option:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .preview {
      height: var(--look-preview-height); border-radius: var(--look-preview-radius); overflow: hidden; padding: var(--space-6);
      display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); background: var(--page-bg); font-family: var(--font-family);
    }
    .pictured { position: relative; isolation: isolate; }
    .pictured > mh-backdrop { position: absolute; }
    .hero {
      display: flex; align-items: flex-end; padding: var(--space-6); border-radius: var(--shape-md);
      background: var(--section-hero-bg); color: var(--section-hero-fg);
      font-size: var(--type-title-size); line-height: var(--type-hero-line); font-weight: var(--weight-strong);
    }
    .section {
      display: grid; gap: var(--space-4); padding: var(--space-4); border-radius: var(--shape-md);
      background: var(--section-bg); box-shadow: inset 0 0 0 var(--section-outline-width) var(--section-outline);
    }
    /* as on the page: there a section has no ground of its own */
    .over-photo > .section { background: transparent; box-shadow: none; }
    .tile {
      display: flex; align-items: center; gap: var(--space-4); padding: 0 var(--space-4); border-radius: var(--shape-sm);
      background: var(--tile-bg); box-shadow: inset 0 0 0 var(--tile-outline-width) var(--tile-outline);
    }
    .tile.on { background: var(--tile-on-bg); }
    .dot { flex: none; width: var(--icon-xs); height: var(--icon-xs); border-radius: var(--shape-full); background: var(--tile-icon-bg); }
    .on .dot { background: var(--tile-icon-on-bg); }
    .mark { flex: 1; height: var(--space-4); border-radius: var(--shape-full); background: color-mix(in srgb, var(--tile-fg) var(--look-preview-mark), transparent); }
    .on .mark { background: color-mix(in srgb, var(--tile-on-fg) var(--look-preview-mark), transparent); }
    .text { display: grid; gap: var(--space-2); min-width: 0; padding: 0 var(--space-4) var(--space-4); }
    .name { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .note { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--look-card-note-fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .reason { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--look-card-note-fg); overflow-wrap: anywhere; }
    /* what cannot be chosen fades, and why not stays readable */
    .starter[aria-disabled="true"] { cursor: default; background: var(--look-card-bg); }
    .starter[aria-disabled="true"] :is(.preview, .name) { opacity: var(--state-disabled-content); }
  `];

  protected override choose(id: string, focus = false): void {
    const starter = this.options.find((option) => option.id === id && option.starter);
    if (!starter) { super.choose(id, focus); return; }
    if (this.disabled || starter.disabled) return;
    if (focus) this.card(id)?.focus();
    else this.dispatchEvent(new CustomEvent('look-starter', { detail: { id }, bubbles: true, composed: true }));
  }

  private card(id: string): HTMLElement | null {
    return this.shadowRoot?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`) ?? null;
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (!changed.has('options') && !changed.has('files')) return;
    const previews = this.shadowRoot?.querySelectorAll<HTMLElement>('.preview') ?? [];
    this.options.forEach((option, index) => {
      this.card(option.id)?.classList.toggle('starter', option.starter === true);
      const preview = previews[index];
      // worked out again only when its theme, colour or light or dark changed
      const pictured = this.photoOf(option) !== null;
      const key = `${JSON.stringify([option.file, option.live])} ${option.seed} ${option.mode} ${pictured}`;
      if (!preview || this.drawn.get(preview) === key) return;
      // only what its parts read: a whole look is hundreds of values, and a card is drawn for every theme
      const tokens = computeLook(pictured ? overPhoto(styleOf(option.file)) : styleOf(option.file), { seed: option.seed, mode: option.mode, density: 'comfortable' }, false, option.live);
      // a letter that comes with the app: for those of the house the page would have to load the one of every theme
      tokens['--font-family'] = withoutOwnLetter(tokens['--font-family']!);
      for (const name of Array.from(preview.style)) preview.style.removeProperty(name);
      applyTokens(preview, tokensRead(tokens, stylesText()));
      this.drawn.set(preview, key);
    });
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (changed.has('files')) this.lights.again();
  }

  /** The photo of a theme as the house has it, with the veil it says itself. */
  private photoOf({ file, mode }: LookOption): { found: FoundFile; veil: number | null } | null {
    const photo = themePhoto(styleOf(file), mode);
    const found = (photo && this.files?.find(photo.file, 'photo')) ?? null;
    return photo && found && { found, veil: photo.veil };
  }

  private renderPhoto(option: LookOption) {
    const photo = this.photoOf(option);
    if (!photo) return nothing;
    const { file, seed, mode } = option;
    const { src, veil } = behindPage(photo.found, photo.veil, this.lights, { style: overPhoto(styleOf(file)), seed, mode }, 'small');
    return html`<mh-backdrop .free=${false} .photo=${{ src, focus: MIDDLE, from: 'theme' }} .veil=${veil}></mh-backdrop>`;
  }

  private renderPreview(option: LookOption) {
    const photo = this.renderPhoto(option);
    const over = photo !== nothing && isOverPhoto(overPhoto(styleOf(option.file)));
    return html`<div class=${photo === nothing ? 'preview' : over ? 'preview pictured over-photo' : 'preview pictured'} aria-hidden="true">${photo}<div class="hero">76</div><div class="section">
          <div class="tile on"><span class="dot"></span><span class="mark"></span></div>
          <div class="tile"><span class="dot"></span><span class="mark"></span></div></div></div>`;
  }

  override render() {
    return html`<div class="group" role="radiogroup" aria-label=${this.label}>${this.options.map((option, index) => {
      const { label, note, reason } = option;
      return this.renderOption({ ...option, label: reason || note ? `${label}, ${reason || note}` : label }, index, html`${this.renderPreview(option)}
        <div class="text"><span class="name">${label}</span><span class=${reason ? 'reason' : 'note'}>${reason || note}</span></div>`);
    })}</div>`;
  }
}

/** The picker's styles as text, read once: what its little dashboards read of their theme. */
let styles: string | undefined;
const stylesText = (): string => (styles ??= MhLookPicker.styles.map((sheet) => sheet.cssText).join('\n'));

if (!customElements.get('mh-look-picker')) customElements.define('mh-look-picker', MhLookPicker);

declare global {
  interface HTMLElementTagNameMap { 'mh-look-picker': MhLookPicker }
}
