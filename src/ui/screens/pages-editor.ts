import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Section, TileCols, TileRows, TileSpec } from '../../dashboard/types';
import { timeText } from '../../i18n/format';
import type { LayoutEdit } from '../../layout/edit';
import { fitsPage, PAGES_MAX, placesLeft, placesOf } from '../../layout/pages';

import type { ValueText } from '../../value-text/types';
import type { UiContext } from '../app/context';
import { tileSizes } from '../tiles/registry';
import { FilledTexts } from '../parts/filled-text';
import type { MenuGroup } from '../parts/menu';
import { keptLetters, sharedStyles } from '../parts/shared-styles';
import { themePixels } from '../theme-pixels';
import type { MhPage } from './page';
import '../parts/icon';
import '../parts/menu';
import './page';

/** The side of a page as a small panel shows it, in pixels: here it is drawn like that, and then made smaller. */
const SIDE = themePixels('pages-side');
/** A mouse that went this far drags; a finger first has to lie still for a moment, or the page scrolls. */
const DRAG_PX = 6;
const FINGER_MS = 350;
const CLICK_MS = 100;

type Sized = Parameters<typeof placesOf>[0];
/** A tile as it is drawn, for what asks how many places it takes. */
const sized = (spec: TileSpec): Sized => ({ id: spec.id, spec, size: spec.size, ...(spec.cols === undefined ? {} : { cols: spec.cols }), ...(spec.rows === undefined ? {} : { rows: spec.rows }) });
interface Drag { id: string; pointer: number; x: number; y: number; on: boolean; to: { page: string; index: number; fits: boolean } | null; timer?: ReturnType<typeof setTimeout> }

/**
 * A dashboard for a small panel as it is arranged on a larger screen: its pages beside each other, each drawn as on the panel
 * and made smaller. Tiles are dragged, also to another page, or moved from their menu; an empty place asks for a tile. A full
 * page takes nothing in. Without `editing` it only shows them, and the tiles work. Reports `layout-edit` { edit }, and what
 * the app has windows for: `open-add` and `open-tile`, `open-section-dialog` and `remove-section`, `pages-value`, `add-page`,
 * and `navigate` to another panel.
 */
export class MhPagesEditor extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    pages: { attribute: false },
    value: { attribute: false },
    boardId: { type: String },
    panels: { attribute: false },
    editing: { type: Boolean },
    nameOf: { attribute: false },
    menu: { state: true },
    drag: { state: true },
  };
  declare ctx: UiContext;
  declare pages: readonly Section[];
  declare value: ValueText | null;
  declare boardId: string;
  declare panels: readonly { id: string; name: string }[];
  declare editing: boolean;
  /** What a tile is called, by its id. */
  declare nameOf: (tileId: string) => string;
  /** The menu that is open: of a tile, or of a page. */
  private declare menu: { of: 'tile' | 'page'; id: string } | null;
  private declare drag: Drag | null;
  private widths: ResizeObserver | null = null;
  /** When a drag ended: the click that comes with it is none. */
  private dragged = Number.NEGATIVE_INFINITY;
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => [this.use] });

  constructor() {
    super();
    this.pages = [];
    this.value = null;
    this.boardId = '';
    this.panels = [];
    this.editing = false;
    this.nameOf = () => '';
    this.menu = null;
    this.drag = null;
  }

  static override styles = [sharedStyles, css`
    :host { display: block; }
    button { all: unset; box-sizing: border-box; cursor: pointer; -webkit-tap-highlight-color: transparent; ${keptLetters} }
    button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
    .panels { display: flex; flex-wrap: wrap; gap: var(--space-8); margin-bottom: var(--space-16); }
    .panels button { min-height: var(--target-min); padding: 0 var(--space-20); border-radius: var(--shape-full); display: grid; place-items: center; background: var(--c-surface-container-high); font-weight: var(--weight-medium); }
    .panels button[aria-current="page"] { background: var(--c-secondary-container); color: var(--c-on-secondary-container); }
    .pages { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--pages-mini-min)), 1fr)); gap: var(--space-24); align-items: start; }
    .one { min-width: 0; max-width: var(--pages-side); }
    .head { position: relative; display: flex; align-items: center; gap: var(--space-8); min-height: var(--target-min); padding-inline-start: var(--space-8); }
    h2 { flex: 1; min-width: 0; margin: 0; font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .more { display: grid; place-items: center; width: var(--target-min); height: var(--target-min); border-radius: var(--shape-full); }
    .place-menu { position: absolute; top: 100%; right: 0; z-index: var(--layer-tile-resize); }
    .mini { position: relative; aspect-ratio: 1; border-radius: var(--pages-mini-radius); overflow: hidden; background: var(--page-bg); box-shadow: 0 0 0 var(--edit-ring-width) var(--c-outline-variant); }
    .mini.over { box-shadow: 0 0 0 var(--edit-ring-width) var(--c-primary); }
    .mini.full { box-shadow: 0 0 0 var(--edit-ring-width) var(--c-error); }
    .screen { width: var(--pages-side); height: var(--pages-side); transform-origin: 0 0; transform: scale(var(--_scale, 1)); display: flex; flex-direction: column; box-sizing: border-box; padding: var(--space-4) var(--page-side) 0; }
    .strip { flex: none; min-height: var(--target-min); width: 100%; display: flex; align-items: center; justify-content: space-between; gap: var(--space-12); padding: 0 var(--space-8); border-radius: var(--shape-lg); }
    .time { flex: none; font-size: var(--page-time-size); line-height: var(--page-time-line); font-weight: var(--weight-strong); }
    .value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--type-body-l-size); color: var(--c-on-surface-variant); }
    /* as large under a finger as anything else, however small its page is drawn */
    button.strip { min-height: calc(var(--target-min) / var(--_scale, 1)); box-shadow: inset 0 0 0 var(--edit-ring-width) var(--edit-tile-ring); }
    .ground { flex: 1; min-height: 0; margin-top: var(--space-4); }
    .foot { flex: none; height: var(--page-dots-height); }
    .note { margin: var(--space-8) var(--space-8) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-error); }
    .new { aspect-ratio: 1; margin-top: var(--target-min); width: 100%; max-width: var(--pages-side); display: grid; place-content: center; justify-items: center; gap: var(--space-8); border: var(--edit-ring-width) dashed var(--c-outline); border-radius: var(--pages-mini-radius); color: var(--c-on-surface-variant); font-weight: var(--weight-strong); --icon-size: var(--icon-l); }
  `];

  private get use() {
    return { value: this.value ?? undefined, place: 'greeting' as const };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onCancel);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.endDrag();
    this.widths?.disconnect();
    this.widths = null;
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onCancel);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('boardId') || (changed.has('editing') && !this.editing)) { this.menu = null; this.endDrag(); }
  }

  protected override updated(): void {
    if (typeof ResizeObserver === 'undefined') return;
    this.widths ??= new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries) (target as HTMLElement).style.setProperty('--_scale', String(contentRect.width / SIDE));
    });
    for (const mini of this.shadowRoot!.querySelectorAll('.mini')) this.widths.observe(mini);
  }

  private emit(type: string, detail: object = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  /** `then`: what gets the focus once that is drawn, for what had it can have moved or gone. */
  private edit(edit: LayoutEdit, then?: { tile: string } | { page: string | number }): void {
    this.emit('layout-edit', { edit });
    if (then) void ('tile' in then ? this.focusTile(then.tile) : this.focusPage(then.page));
  }

  private async drawn(): Promise<MhPage[]> {
    // the app draws first, and what it draws after that
    await new Promise((done) => { requestAnimationFrame(done); });
    await this.updateComplete;
    const pages = [...this.shadowRoot!.querySelectorAll<MhPage>('mh-page')];
    await Promise.all(pages.map((page) => page.updateComplete));
    return pages;
  }

  async focusTile(id: string): Promise<void> {
    for (const page of await this.drawn()) if (page.focusTile(id)) return;
  }

  /** The menu of a page, by its id or its place; of the last one when it is gone. */
  async focusPage(which: string | number): Promise<void> {
    await this.drawn();
    const menus = [...this.shadowRoot!.querySelectorAll<HTMLElement>('.more')];
    const at = typeof which === 'number' ? which : this.pages.findIndex((page) => page.id === which);
    (menus[at] ?? menus.at(-1) ?? this.shadowRoot!.querySelector<HTMLElement>('.new'))?.focus();
  }

  // --- dragging ---------------------------------------------------------------------------------------------------------

  private readonly onDown = (event: CustomEvent<{ id: string; event: PointerEvent }>): void => {
    event.stopPropagation();
    const { id, event: down } = event.detail;
    if (!this.editing || !down.isPrimary || down.button > 0) return;
    this.endDrag();
    const drag: Drag = { id, pointer: down.pointerId, x: down.clientX, y: down.clientY, on: false, to: null };
    if (down.pointerType !== 'mouse') drag.timer = setTimeout(() => { if (this.drag === drag) this.lift(); }, FINGER_MS);
    this.drag = drag;
  };

  private lift(): void {
    if (!this.drag) return;
    this.menu = null;
    this.drag = { ...this.drag, on: true };
    // the page stays where it is while a finger drags
    document.addEventListener('touchmove', this.still, { passive: false });
  }

  private readonly still = (event: Event): void => { if (event.cancelable) event.preventDefault(); };

  private readonly onMove = (event: PointerEvent): void => {
    const { drag } = this;
    if (drag?.pointer !== event.pointerId) return;
    if (!drag.on) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_PX) return;
      if (event.pointerType !== 'mouse') { this.endDrag(); return; }
      this.lift();
    }
    const to = this.placeAt(event.clientX, event.clientY);
    const now = this.drag!;
    if (to?.page !== now.to?.page || to?.index !== now.to?.index) this.drag = { ...now, to };
  };

  /** The page under the pointer, and before which of its tiles. */
  private placeAt(x: number, y: number): Drag['to'] {
    const { id } = this.drag!;
    for (const mini of this.shadowRoot!.querySelectorAll<HTMLElement>('.mini')) {
      const box = mini.getBoundingClientRect();
      if (x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
      const page = this.pages.find((one) => one.id === mini.dataset['page'])!;
      const rest = page.tiles.filter((spec) => spec.id !== id);
      const boxes = mini.querySelector<MhPage>('mh-page')!.boxes();
      // before the first tile that lies further on, line by line
      const index = rest.findIndex((spec) => { const at = boxes.get(spec.id); return at !== undefined && (y < at.top || (y < at.bottom && x < at.left + at.width / 2)); });
      const spec = this.pages.flatMap(({ tiles }) => tiles).find((one) => one.id === id);
      const next = index < 0 ? rest.length : index;
      if (!spec) return null;
      const after = [...rest.slice(0, next), spec, ...rest.slice(next)].map(sized);
      return { page: page.id, index: next, fits: fitsPage(after) || (page.tiles.some((one) => one.id === id) && !fitsPage(page.tiles.map(sized))) };
    }
    return null;
  }

  private readonly onUp = (event: PointerEvent): void => {
    const { drag } = this;
    if (drag?.pointer !== event.pointerId) return;
    if (drag.on) this.dragged = event.timeStamp;
    this.endDrag();
    if (!drag.on || !drag.to) return;
    if (drag.to.fits) this.edit({ type: 'move-tile', dashboardId: this.boardId, tileId: drag.id, toSectionId: drag.to.page, index: drag.to.index });
    else this.emit('pages-full');
  };

  private readonly onCancel = (event: PointerEvent): void => { if (this.drag?.pointer === event.pointerId) this.endDrag(); };

  private endDrag(): void {
    clearTimeout(this.drag?.timer);
    document.removeEventListener('touchmove', this.still);
    if (this.drag) this.drag = null;
  }

  // --- menus ------------------------------------------------------------------------------------------------------------

  private tileGroups(id: string): MenuGroup[] {
    const { t } = this.ctx;
    const page = this.pages.find(({ tiles }) => tiles.some((spec) => spec.id === id))!;
    const at = page.tiles.findIndex((spec) => spec.id === id);
    const spec = page.tiles[at]!;
    const now = placesOf(sized(spec));
    const beside = page.tiles.filter((one) => one !== spec).map(sized);
    const fits = (cols: 1 | 2, rows: 1 | 2 | 3): boolean => {
      const other = { ...sized(spec), size: cols === 2 ? 'wide' : 'single', cols: spec.kind === 'flow' ? cols : undefined, rows } as Sized;
      return fitsPage([...beside.slice(0, at), other, ...beside.slice(at)]);
    };
    const widths = spec.kind === 'multi' ? [2] : !tileSizes(spec.kind).includes('wide') && spec.kind !== 'flow' ? [1] : [1, 2];
    const heights = spec.kind === 'flow' ? [1] : [1, 2, 3];
    // the one it has, and every other there is room for
    const sizes = heights.flatMap((rows) => widths.map((cols) => ({ cols, rows, checked: now.cols === cols && now.rows === rows })))
      .filter(({ cols, rows, checked }) => checked || fits(cols as 1 | 2, rows as 1 | 2 | 3));
    const others = this.pages.map((one, index) => ({ one, index })).filter(({ one }) => one !== page);
    return [
      { kind: 'items', id: 'do', title: this.nameOf(id), items: [
        { id: 'settings', label: t('pages.tileSettings'), checked: null, icon: 'tune' as const },
        { id: 'earlier', label: t('pages.earlier'), checked: null, icon: 'arrow_back', ...(at === 0 ? { disabled: true } : {}) },
        { id: 'later', label: t('pages.later'), checked: null, icon: 'arrow_forward', ...(at === page.tiles.length - 1 ? { disabled: true } : {}) },
      ] },
      ...(sizes.length > 1 ? [{ kind: 'items' as const, id: 'size', title: t('pages.sizeTitle'), items: sizes.map(({ cols, rows, checked }) => ({ id: `${cols}x${rows}`, label: t('pages.size', { cols, rows }), checked })) }] : []),
      ...(others.length > 0 ? [{ kind: 'items' as const, id: 'to', title: t('pages.moveTo'), items: others.map(({ one, index }) => ({
        id: one.id, label: this.titleOf(one, index), checked: null, ...(fitsPage(one.tiles.map(sized), sized(spec)) ? {} : { disabled: true, reason: t('pages.isFull') }),
      })) }] : []),
      { kind: 'items', id: 'remove', title: '', items: [{ id: 'remove', label: t('pages.removeTile'), checked: null, icon: 'delete' }] },
    ];
  }

  private pageGroups(id: string): MenuGroup[] {
    const { t } = this.ctx;
    const at = this.pages.findIndex((page) => page.id === id);
    return [
      { kind: 'items', id: 'page', title: this.titleOf(this.pages[at]!, at), items: [
        { id: 'rename', label: t('pages.rename'), checked: null, icon: 'edit' },
        { id: 'left', label: t('pages.toLeft'), checked: null, icon: 'arrow_back', ...(at === 0 ? { disabled: true } : {}) },
        { id: 'right', label: t('pages.toRight'), checked: null, icon: 'arrow_forward', ...(at === this.pages.length - 1 ? { disabled: true } : {}) },
      ] },
      { kind: 'items', id: 'remove', title: '', items: [{ id: 'remove', label: t('pages.removePage'), checked: null, icon: 'delete' }] },
    ];
  }

  private onSelect(event: CustomEvent<{ group: string; id: string }>): void {
    event.stopPropagation();
    const { menu } = this;
    if (!menu) return;
    const { group, id } = event.detail;
    this.menu = null;
    const dashboardId = this.boardId;
    if (menu.of === 'page') {
      const at = this.pages.findIndex((page) => page.id === menu.id);
      if (id === 'rename') this.emit('open-section-dialog', { sectionId: menu.id, column: 'left' });
      else if (id === 'remove') this.emit('remove-section', { sectionId: menu.id });
      else this.edit({ type: 'reorder-section', dashboardId, sectionId: menu.id, index: at + (id === 'left' ? -1 : 1) }, { page: menu.id });
      return;
    }
    const tileId = menu.id;
    const page = this.pages.find(({ tiles }) => tiles.some((spec) => spec.id === tileId));
    if (!page) return;
    const at = page.tiles.findIndex((spec) => spec.id === tileId);
    if (group === 'to') this.edit({ type: 'move-tile', dashboardId, tileId, toSectionId: id, index: Infinity }, { tile: tileId });
    else if (group === 'size') {
      const [cols, rows] = id.split('x').map(Number) as [TileCols, TileRows];
      this.edit({ type: 'set-tile', dashboardId, tileId, patch: { cols, rows } }, { tile: tileId });
    } else if (id === 'settings') this.emit('open-tile', { tileId });
    else if (id === 'remove') {
      const next = page.tiles[at + 1] ?? page.tiles[at - 1];
      this.edit({ type: 'remove-tile', dashboardId, tileId }, next ? { tile: next.id } : { page: page.id });
    }
    else this.edit({ type: 'move-tile', dashboardId, tileId, toSectionId: page.id, index: at + (id === 'earlier' ? -1 : 1) }, { tile: tileId });
  }

  private renderMenu(of: 'tile' | 'page', id: string) {
    if (this.menu?.of !== of || this.menu.id !== id) return nothing;
    return html`<mh-menu open .t=${this.ctx.t} label=${this.ctx.t('pages.menuLabel')} .groups=${of === 'tile' ? this.tileGroups(id) : this.pageGroups(id)}
      @select=${(e: CustomEvent<{ group: string; id: string }>) => this.onSelect(e)} @close=${(e: Event) => { e.stopPropagation(); this.menu = null; }}></mh-menu>`;
  }

  // --- drawing ----------------------------------------------------------------------------------------------------------

  private titleOf(page: Section, at: number): string {
    return page.name ?? this.ctx.t('pages.page', { n: at + 1 });
  }

  private renderStrip(text: string) {
    const { t } = this.ctx;
    const time = html`<span class="time">${timeText(this.texts.now, t)}</span>`;
    return this.editing
      ? html`<button type="button" class="strip" aria-label=${text ? t('tile.join', { a: t('pages.value'), b: text }) : t('pages.value')} @click=${() => this.emit('pages-value')}>${time}<span class="value">${text || t('pages.addValue')}</span></button>`
      : html`<div class="strip">${time}<span class="value">${text}</span></div>`;
  }

  private renderPage(page: Section, at: number, text: string) {
    const { editing, drag } = this;
    const { t } = this.ctx;
    const over = drag?.on === true && drag.to?.page === page.id ? drag.to : null;
    const tileMenu = this.menu?.of === 'tile' && page.tiles.some((spec) => spec.id === this.menu!.id) ? this.menu.id : null;
    const title = this.titleOf(page, at);
    const now = page.tiles.map(sized);
    return html`<section class="one" aria-label=${title}><div class="head"><h2>${title}</h2>
        ${editing ? html`<button type="button" class="more" aria-haspopup="menu" aria-label=${t('pages.pageMenu', { name: title })} @click=${() => { this.menu = this.menu?.of === 'page' && this.menu.id === page.id ? null : { of: 'page', id: page.id }; }}><mh-icon name="more_vert"></mh-icon></button>
          <div class="place-menu">${this.renderMenu('page', page.id)}${tileMenu ? this.renderMenu('tile', tileMenu) : nothing}</div>` : nothing}</div>
      <div class="mini ${over ? (over.fits ? 'over' : 'full') : ''}" data-page=${page.id}><div class="screen">${this.renderStrip(text)}
        <div class="ground"><mh-page .ctx=${this.ctx} .tiles=${page.tiles} ?editing=${editing} .nameOf=${this.nameOf} .dragged=${drag?.on ? drag.id : null} .landing=${over?.fits ? page.tiles.filter((spec) => spec.id !== drag!.id)[over.index]?.id ?? null : null} .free=${editing ? placesLeft(now) : 0}
          @page-down=${this.onDown} @page-tile=${(e: CustomEvent<{ id: string; pointed: boolean }>) => { e.stopPropagation(); if (e.detail.pointed && performance.now() - this.dragged < CLICK_MS) return; this.menu = this.menu?.id === e.detail.id ? null : { of: 'tile', id: e.detail.id }; }}
          @page-add=${(e: Event) => { e.stopPropagation(); this.emit('open-add', { sectionId: page.id }); }}></mh-page></div><div class="foot"></div></div></div>
      ${editing && !fitsPage(now) ? html`<p class="note">${t('pages.tooFull')}</p>` : nothing}</section>`;
  }

  override render() {
    if (!this.ctx) return nothing;
    const { pages, editing, panels } = this;
    const { t } = this.ctx;
    const text = this.value ? this.texts.fill(this.use, '') : '';
    return html`${panels.length > 1 ? html`<nav class="panels" aria-label=${t('pages.panels')}>${panels.map(({ id, name }) => html`<button type="button" aria-current=${id === this.boardId ? 'page' : 'false'} @click=${() => this.emit('navigate', { to: `board:${id}` })}>${name}</button>`)}</nav>` : nothing}
      <div class="pages">${repeat(pages, (page) => page.id, (page, at) => this.renderPage(page, at, text))}
        ${editing && pages.length < PAGES_MAX ? html`<button type="button" class="new" @click=${() => this.emit('add-page')}><mh-icon name="add"></mh-icon>${t('pages.add')}</button>` : nothing}</div>`;
  }
}

if (!customElements.get('mh-pages-editor')) customElements.define('mh-pages-editor', MhPagesEditor);

declare global {
  interface HTMLElementTagNameMap { 'mh-pages-editor': MhPagesEditor }
}

