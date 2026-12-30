import { LitElement, css, html, type PropertyValues } from 'lit';
import type { BoardSketch } from '../model/board-sketch';
import { safeLetters, sharedStyles } from '../parts/shared-styles';
import type { SwipeSide } from '../parts/swipe-boards';
import { pixels } from '../pixels';
import '../parts/icon';

/**
 * The dashboard that comes while a finger swipes, drawn as a sketch: its name and a card for the head of each section. It is
 * as wide as the screen, lies against the side of the page where it comes from, above the bar at the bottom, and goes along
 * with the page by `--_swipe`, which the dashboard sets. On the seam a label says where it goes; it changes colour once a
 * finger lifted there really goes there (`ready`). Its first card stands where the first section will (`start`), so that nothing
 * jumps once the dashboard is there. Only to look at: whoever does not see it has the bar.
 */
export class MhBoardSketch extends LitElement {
  static override properties = {
    sketch: { attribute: false },
    side: { type: String, reflect: true },
    label: { type: String },
    ready: { type: Boolean, reflect: true },
    start: { type: Number },
    overPhoto: { type: Boolean, attribute: 'over-photo', reflect: true },
  };

  declare sketch: BoardSketch;
  /** The side it comes from: the next one from the right. */
  declare side: SwipeSide;
  /** Where it goes. */
  declare label: string;
  /** Lifted now, the finger goes there. */
  declare ready: boolean;
  /** How far under the top of the page the sections begin, as measured; 0 where that is not known: right under the name. */
  declare start: number;
  /** A photo lies behind the page that is seen well (`overPhoto`): its name brings a small ground. */
  declare overPhoto: boolean;

  constructor() {
    super();
    this.sketch = { name: '', heads: [] };
    this.side = 'next';
    this.label = '';
    this.ready = false;
    this.start = 0;
    this.overPhoto = false;
  }

  static override styles = [sharedStyles, css`
    :host {
      position: fixed; top: 0; bottom: calc(var(--nav-bar-height) + env(safe-area-inset-bottom)); left: 100%; width: 100%;
      transform: translateX(var(--_swipe, 0)); pointer-events: none; --_top: max(var(--page-pad), env(safe-area-inset-top));
    }
    :host([side='previous']) { left: auto; right: 100%; }
    .page { height: 100%; overflow: hidden; padding: var(--_top) var(--page-pad) 0; }
    /* as high as the header with its labels */
    .head { display: flow-root; min-height: calc(var(--_start) - var(--_top)); }
    p { margin: 0; }
    /* in the letters they will have on the page, where the name of a room is no heading */
    .name, .title { font-family: var(--font-display, inherit); }
    .rooms .title { font-family: inherit; }
    .title[kept-letter] { ${safeLetters} }
    /* where the greeting stands: under the line with the date */
    .name {
      margin: calc(var(--space-6) + var(--type-label-m-size) * var(--type-label-m-line) + var(--space-4)) var(--space-4) var(--space-14); overflow-wrap: anywhere;
      font-size: var(--header-title-size); line-height: var(--type-greeting-line); font-weight: var(--weight-strong); letter-spacing: var(--tracking-display);
    }
    :host([over-photo]) .name {
      width: fit-content; box-sizing: border-box; max-width: 100%; margin-inline: 0; margin-bottom: var(--space-4); border-radius: var(--shape-2xl);
      margin-top: calc(var(--space-6) + var(--type-label-m-size) * var(--type-label-m-line) + var(--space-4) - var(--space-8)); padding: var(--space-8) var(--space-16) var(--space-10);
      background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge);
    }
    .cards { display: grid; gap: var(--section-gap); }
    /* a section with room for one row of tiles */
    .card {
      display: flex; align-items: center; gap: var(--space-8); min-width: 0; padding: var(--section-pad); padding-bottom: calc(var(--section-pad) + var(--section-title-gap) + var(--tile-height));
      border-radius: var(--section-radius); background: var(--section-bg); color: var(--section-fg); box-shadow: inset 0 0 0 var(--section-outline-width) var(--section-outline);
      font-size: var(--section-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); --icon-size: var(--section-title-size);
    }
    .card > mh-icon { color: var(--section-title-icon-fg); }
    .title { min-width: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
    /* no wider than what is left of the page once a finger has gone far enough (SWIPE_PART), so that it is seen whole there */
    .label {
      position: absolute; top: 25%; right: 100%; transform: translateY(-50%); margin: 0 var(--page-pad); max-width: calc(65% - 2 * var(--page-pad));
      display: flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); padding: 0 var(--space-12) 0 var(--space-20);
      border-radius: var(--shape-full); background: var(--swipe-label-bg); color: var(--swipe-label-fg); box-shadow: var(--shadow-overlay);
      font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); font-weight: var(--weight-strong); --icon-size: var(--icon-m);
      transition: background-color var(--motion-effects), color var(--motion-effects);
    }
    :host([side='previous']) .label { right: auto; left: 100%; padding: 0 var(--space-20) 0 var(--space-12); }
    :host([ready]) .label { background: var(--swipe-label-fg); color: var(--swipe-label-bg); }
    .label > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute('aria-hidden', 'true');
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('start')) this.style.setProperty('--_start', pixels(this.start));
  }

  override render() {
    const { sketch, label } = this;
    const text = html`<span>${label}</span>`;
    return html`<div class="page">
        <div class="head"><p class="name">${sketch.name}</p></div>
        <div class=${sketch.rooms ? 'cards rooms' : 'cards'}>${sketch.heads.map((head) => html`<div class="card"><mh-icon name=${head.icon} filled></mh-icon><span class="title" ?kept-letter=${head.real}>${head.title}</span></div>`)}</div>
      </div>
      <div class="label">${this.side === 'next' ? html`${text}<mh-icon name="chevron_right"></mh-icon>` : html`<mh-icon name="chevron_left"></mh-icon>${text}`}</div>`;
  }
}

if (!customElements.get('mh-board-sketch')) customElements.define('mh-board-sketch', MhBoardSketch);

declare global {
  interface HTMLElementTagNameMap { 'mh-board-sketch': MhBoardSketch }
}
