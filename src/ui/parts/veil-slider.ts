import { LitElement, css, html, nothing } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import { shownVeil, STRONGEST } from '../../theme/photo-light';
import type { Mode } from '../../theme/types';
import './button';
import { sharedStyles } from './shared-styles';
import './slider';
import type { MhSlider } from './slider';

/**
 * How strong the veil over a photo is, 0–90, with up to where text on it is hard to read. Reports `slide` while it is dragged
 * and `commit` when that is done, both with { value }, and `auto` when it should go by what is measured again.
 */
export class MhVeilSlider extends LitElement {
  static override properties = {
    t: { attribute: false },
    value: { attribute: false },
    least: { attribute: false },
    mode: { type: String },
    idle: { type: Boolean },
  };

  declare t: Translate;
  /** The number somebody chose; null: as strong as what was measured asks for, by day and by night each its own. */
  declare value: number | null;
  /** The weakest veil that text reads on. A mode that is not there was not measured yet; null: even the strongest is not enough. */
  declare least: Partial<Record<Mode, number | null>>;
  /** The mode the photo is shown in now. */
  declare mode: Mode;
  /** There is no photo now that it is over: the number alone, for nothing is measured and nothing is to be read on it. */
  declare idle: boolean;
  /** The button that mends it was tapped, and goes away once it is mended. */
  private mending = false;

  constructor() {
    super();
    this.t = dutch;
    this.value = null;
    this.least = {};
    this.mode = 'light';
    this.idle = false;
  }

  static override styles = [sharedStyles, css`
    :host { display: grid; gap: var(--space-8); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    p { margin: 0; color: var(--c-on-surface-variant); }
    .line { display: flex; align-items: center; gap: var(--space-12); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .title { font-weight: var(--weight-strong); }
    .number { font-variant-numeric: tabular-nums; color: var(--c-on-surface-variant); }
    .track { position: relative; flex: 1; min-width: 0; }
    /* over the slider, and not in the way of a finger on it */
    .weak {
      position: absolute; top: 50%; left: 0; width: calc(var(--_least) * 1%); height: var(--slider-height); transform: translateY(-50%); pointer-events: none;
      box-sizing: border-box; border-inline-end: var(--veil-line-width) solid var(--veil-line);
      /* every line has an edge, for the full and the empty part of the slider are each as light as one of the two */
      background: var(--veil-hatch), var(--veil-hatch-edge);
      border-radius: var(--slider-radius) 0 0 var(--slider-radius);
    }
    .poor { color: var(--c-error); }
    mh-button { justify-self: start; }
  `];

  private emit(type: 'slide' | 'commit', event: CustomEvent<{ fraction: number }>): void {
    event.stopPropagation();
    this.value = Math.round(event.detail.fraction * STRONGEST);
    this.dispatchEvent(new CustomEvent(type, { detail: { value: this.value }, bubbles: true, composed: true }));
  }

  private mend(): void {
    this.mending = true;
    this.dispatchEvent(new CustomEvent('auto', { bubbles: true, composed: true }));
  }

  protected override updated(): void {
    const { renderRoot, mending } = this;
    // through the CSSOM: the content security policy allows no style attribute
    const least = this.least[this.mode];
    renderRoot.querySelector<HTMLElement>('.weak')?.style.setProperty('--_least', String(((least ?? STRONGEST) / STRONGEST) * 100));
    if (!mending || renderRoot.querySelector('mh-button')) return;
    this.mending = false;
    renderRoot.querySelector<MhSlider>('mh-slider')!.shadowRoot!.querySelector<HTMLElement>('[role="slider"]')?.focus();
  }

  override render() {
    const { t, value, least, mode, idle } = this;
    const other: Mode = mode === 'light' ? 'dark' : 'light';
    const [here, there] = [least[mode], least[other]];
    const shown = shownVeil(value ?? undefined, here);
    const measured = here !== undefined;
    const weak = here === null || (measured && shown < here);
    // what nobody chose is measured for each mode by itself
    const weakThere = value !== null && typeof there === 'number' && value < there;
    const mends = value !== null && ((typeof here === 'number' && weak) || weakThere);
    const word = t(weak ? 'veil.poor' : 'veil.good');
    const number = idle && value === null ? t('values.veilAuto') : t('veil.value', { n: shown });
    return html`<div class="line"><span class="title" aria-hidden="true">${t('veil.title')}</span>
        <div class="track"><mh-slider label=${t('veil.title')} .fraction=${shown / STRONGEST} .step=${1 / STRONGEST} valueText=${measured ? t('veil.said', { n: shown, word: word.toLowerCase() }) : number}
            @slide=${(event: CustomEvent<{ fraction: number }>) => { this.emit('slide', event); }} @commit=${(event: CustomEvent<{ fraction: number }>) => { this.emit('commit', event); }}></mh-slider>
          ${measured && here !== 0 ? html`<span class="weak" aria-hidden="true"></span>` : nothing}</div>
        <span class="number">${number}</span></div>
      ${measured ? html`<p class=${weak ? 'poor' : 'good'}>${word}</p>` : idle ? nothing : html`<p>${t('veil.measuring')}</p>`}
      ${typeof here === 'number' && here > 0 ? html`<p>${t('veil.under', { n: here })}</p>` : nothing}
      ${here === null || there === null ? html`<p class="poor">${t('veil.never', { n: STRONGEST })}</p>` : nothing}
      ${weakThere ? html`<p class="poor">${t(other === 'light' ? 'backdrop.needLight' : 'backdrop.needDark', { n: there })}</p>` : nothing}
      ${mends ? html`<mh-button variant="tonal" @click=${() => { this.mend(); }}>${t('veil.fix')}</mh-button>` : nothing}`;
  }
}

if (!customElements.get('mh-veil-slider')) customElements.define('mh-veil-slider', MhVeilSlider);

declare global {
  interface HTMLElementTagNameMap { 'mh-veil-slider': MhVeilSlider }
}
