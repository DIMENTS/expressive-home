import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { TileSpec } from '../../dashboard/types';
import { placesOf } from '../../layout/pages';
import type { UiContext } from '../app/context';
import { TILE_PARTS } from '../part-names';
import { keptLetters, sharedStyles } from '../parts/shared-styles';
import '../parts/icon';
import { createTile } from '../tiles/registry';
import type { TileHost } from './section';

/**
 * One page of a small panel: two places beside each other and three below each other, which fill it whatever its size. A tile
 * that is hidden by its conditions leaves its place empty, so that no other is suddenly under a finger. With more tiles than
 * places, or too little height to read them, it scrolls. Its tiles have the roomy form, whatever was chosen for this device.
 */
export class MhPage extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    tiles: { attribute: false },
    editing: { type: Boolean },
    nameOf: { attribute: false },
    dragged: { attribute: false },
    landing: { attribute: false },
    free: { type: Number },
  };
  declare ctx: UiContext;
  declare tiles: readonly TileSpec[];
  /** Its tiles are arranged: a button over each stands for it, and an empty place asks for another. */
  declare editing: boolean;
  /** What a tile is called, by its id. */
  declare nameOf: (tileId: string) => string;
  /** The tile that is dragged now, and the one it would come before. */
  declare dragged: string | null;
  declare landing: string | null;
  /** So many places ask for a tile. */
  declare free: number;
  private readonly made = new Map<string, TileHost>();

  constructor() {
    super();
    this.tiles = [];
    this.editing = false;
    this.nameOf = () => '';
    this.dragged = null;
    this.landing = null;
    this.free = 0;
  }

  static override styles = [sharedStyles, css`
    :host {
      display: block; box-sizing: border-box; height: 100%; min-height: 0; overflow: hidden auto; overscroll-behavior-y: contain; scrollbar-width: none;
      --tile-gap: var(--page-tile-gap); --tile-pad: var(--page-tile-pad); --tile-icon-box: var(--page-tile-icon-box); --tile-height: 0px;
      --slider-height: var(--page-slider-height); --widget-note-lines: 1; --widget-note-wide-lines: 1;
    }
    .grid {
      box-sizing: border-box; height: 100%; display: grid; gap: var(--page-tile-gap);
      grid-template: repeat(3, minmax(var(--page-row-min), 1fr)) / repeat(2, minmax(0, 1fr)); grid-auto-rows: minmax(var(--page-row-min), 1fr);
    }
    /* a ring around what has the focus stays whole at the edge of the page */
    :host { padding: var(--space-4); margin: calc(-1 * var(--space-4)); }
    .place { min-width: 0; min-height: 0; display: grid; }
    .place > * { min-width: 0; min-height: 0; height: 100%; }
    .place { position: relative; }
    button { all: unset; box-sizing: border-box; cursor: pointer; -webkit-tap-highlight-color: transparent; border-radius: var(--tile-radius); ${keptLetters} }
    button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .take { position: absolute; inset: 0; cursor: grab; box-shadow: inset 0 0 0 var(--edit-ring-width) var(--edit-tile-ring); -webkit-user-select: none; user-select: none; }
    .dragged { opacity: var(--state-disabled-content); }
    .before::before { content: ''; position: absolute; z-index: var(--layer-tile-resize); inset: 0 auto 0 calc(-1 * var(--space-4)); width: calc(3 * var(--edit-ring-width)); border-radius: var(--shape-full); background: var(--c-primary); }
    .add { display: grid; place-items: center; border: var(--edit-ring-width) dashed var(--c-outline-variant); color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .wide { grid-column: span 2; }
    .two { grid-row: span 2; }
    .three { grid-row: span 3; }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('tiles')) return;
    const ids = new Set(this.tiles.map((spec) => spec.id));
    for (const id of [...this.made.keys()]) if (!ids.has(id)) this.made.delete(id);
  }

  /** What is held on it now does nothing any more. */
  letGo(): void {
    for (const tile of this.made.values()) tile.letGo();
  }

  /** Where each of its tiles is on the screen. */
  boxes(): Map<string, DOMRect> {
    return new Map([...this.shadowRoot!.querySelectorAll<HTMLElement>('.place')].map((place) => [place.dataset['place']!, place.getBoundingClientRect()]));
  }

  /** The focus on the button that stands for a tile; false when it is not here. */
  focusTile(id: string): boolean {
    const button = [...this.shadowRoot!.querySelectorAll<HTMLElement>('.place')].find((place) => place.dataset['place'] === id)?.querySelector<HTMLElement>('.take');
    button?.focus();
    return button !== null && button !== undefined;
  }

  private emit(type: 'page-down' | 'page-tile' | 'page-add', detail: object = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private tileFor(spec: TileSpec): TileHost {
    // a large number under an icon is higher than one place: there it stands beside that, as on a phone
    const density = spec.kind === 'sensor' && (spec.rows ?? 1) < 2 ? 'phone' : 'comfortable';
    let tile = this.made.get(spec.id);
    if (!tile || (tile.hasUpdated && tile.spec.kind !== spec.kind)) {
      tile = createTile(spec, this.ctx, density) as TileHost;
      tile.setAttribute('exportparts', TILE_PARTS);
      tile.dataset['tileId'] = spec.id;
      this.made.set(spec.id, tile);
    }
    if (tile.density !== density) tile.density = density;
    if (tile.spec !== spec) tile.spec = spec;
    if (tile.ctx !== this.ctx) tile.ctx = this.ctx;
    tile.inert = this.editing;
    if (tile.onWall !== this.editing) { tile.onWall = this.editing; tile.requestUpdate(); }
    return tile;
  }

  override render() {
    if (!this.ctx) return nothing;
    return html`<div class="grid">${repeat(this.tiles, (spec) => spec.id, (spec) => {
      const { cols, rows } = placesOf({ id: spec.id, spec, size: spec.size, ...(spec.cols === undefined ? {} : { cols: spec.cols }), ...(spec.rows === undefined ? {} : { rows: spec.rows }) });
      return html`<div class="place ${cols > 1 ? 'wide' : ''} ${rows === 2 ? 'two' : rows === 3 ? 'three' : ''} ${this.dragged === spec.id ? 'dragged' : ''} ${this.landing === spec.id ? 'before' : ''}" data-place=${spec.id}>${this.tileFor(spec)}${this.editing
        ? html`<button type="button" class="take" aria-haspopup="menu" aria-label=${this.ctx.t('edit.tile.open', { name: this.nameOf(spec.id) })} @click=${(event: MouseEvent) => this.emit('page-tile', { id: spec.id, pointed: event.detail > 0 })}
          @pointerdown=${(event: PointerEvent) => this.emit('page-down', { id: spec.id, event })} @contextmenu=${(event: Event) => event.preventDefault()}></button>` : nothing}</div>`;
    })}${Array.from({ length: this.free }, () => html`<button type="button" class="add" aria-label=${this.ctx.t('edit.addTile')} @click=${() => this.emit('page-add')}><mh-icon name="add"></mh-icon></button>`)}</div>`;
  }
}

if (!customElements.get('mh-page')) customElements.define('mh-page', MhPage);

declare global {
  interface HTMLElementTagNameMap { 'mh-page': MhPage }
}
