import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { t as dutch, type Translate } from '../../i18n';
import { LIMITS, ROOMS_ID } from '../../layout/types';
import type { IconName } from '../icons/icons';
import { keptLetters, sharedStyles } from '../parts/shared-styles';
import '../parts/button';
import '../parts/icon';
import '../parts/kiosk-lock';

/** Where a tap in the rail goes: a dashboard, or a panel. */
export type RailTarget = `board:${string}` | 'theme' | 'settings';

/**
 * A dashboard in the rail; `badge` is the dot for something new on the hub. `hidden`: it is outside the bar, so it only
 * stands there while editing or while it is open, see-through.
 */
export interface RailBoard { id: string; name: string; icon: IconName; badge: boolean; hidden?: true }

/**
 * The navigation rail: the dashboards at the top, and "Nieuw" under them while editing;
 * "Bewerken" (a toggle), "Thema" and "Instellingen" at the bottom; in kiosk mode only the lock out of it. The open
 * dashboard has the indicator and a filled icon; Thema and Instellingen have it while their panel is open. More than six
 * dashboards scroll.
 */
export class MhRail extends LitElement {
  static override properties = {
    t: { attribute: false },
    boards: { attribute: false },
    activeBoard: { type: String },
    panel: { type: String },
    editing: { type: Boolean },
    editBlocked: { type: Boolean },
    useOnly: { type: Boolean },
    ownCss: { type: Boolean, attribute: 'own-css', reflect: true },
    overPhoto: { type: Boolean, attribute: 'over-photo', reflect: true },
    pointEdit: { type: Boolean, attribute: 'point-edit', reflect: true },
    kiosk: { type: Boolean },
  };
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  declare boards: RailBoard[];
  declare activeBoard: string;
  declare panel: 'none' | 'theme' | 'settings';
  declare editing: boolean;
  /** There is no dashboard to edit yet. */
  declare editBlocked: boolean;
  /** This device may not arrange the dashboards: there is no "Bewerken". */
  declare useOnly: boolean;
  /** Own CSS changes something where the bar is: Thema and Instellingen keep a ground and colour of their own, whatever it did to the bar. */
  declare ownCss: boolean;
  /** A photo lies behind the page that is seen well (`overPhoto`): what stands straight on it brings a small ground. */
  declare overPhoto: boolean;
  /** After the first start: a pointer beside "Bewerken", until it is understood. */
  declare pointEdit: boolean;
  /** Kiosk mode: the lock out of it in the place of Thema and Instellingen. */
  declare kiosk: boolean;

  constructor() {
    super();
    this.t = dutch;
    this.boards = [];
    this.activeBoard = '';
    this.panel = 'none';
    this.editing = false;
    this.editBlocked = false;
    this.useOnly = false;
    this.ownCss = false;
    this.overPhoto = false;
    this.pointEdit = false;
    this.kiosk = false;
  }

  static override styles = [sharedStyles, css`
    :host { display: block; }
    nav {
      position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; align-items: center; gap: var(--space-16);
      padding: max(var(--space-32), env(safe-area-inset-top)) 0 max(var(--space-24), env(safe-area-inset-bottom));
    }
    .boards {
      flex: 0 1 auto; display: flex; flex-direction: column; align-items: center; gap: var(--space-12); min-height: var(--rail-item-height);
      max-height: calc(6 * (var(--rail-item-height) + var(--space-12)) + var(--space-8)); overflow-y: auto; overscroll-behavior: contain;
      margin: calc(var(--space-4) * -1) 0; padding: var(--space-4);
    }
    .grow { flex: 1; }
    .tools { flex: none; display: flex; flex-direction: column; align-items: center; gap: var(--space-16); }
    /* over a photo that is seen well: as far from the edge of the window as from the page beside it */
    :host([over-photo]) nav { padding-left: var(--space-8); }
    :host([over-photo]) :is(.boards, .new, .tools) { background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); border-radius: var(--shape-xl); }
    :host([over-photo]) .boards { margin-top: calc(var(--space-10) * -1); padding-block: var(--space-8); max-height: calc(6 * (var(--rail-item-height) + var(--space-12)) + var(--space-16)); }
    :host([over-photo]) .tools { gap: var(--space-8); padding: var(--space-8) var(--space-4); }
    :host([over-photo]) .new { padding-block: var(--space-8); }
    button {
      all: unset; box-sizing: border-box; cursor: pointer; flex: none; display: grid; justify-items: center; align-content: center; gap: var(--space-4);
      min-width: var(--rail-item-min-width); min-height: var(--rail-item-height); border-radius: var(--shape-lg);
      font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); font-weight: var(--weight-strong); color: var(--rail-item-fg);
      --icon-size: var(--icon-l);
    }
    button.kept { ${keptLetters} }
    :host([own-css]) button.kept { background: var(--sheet-bg); color: var(--sheet-fg); }
    button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
    /* the ground it has over a photo draws a line of its own, that weighs more */
    :host([over-photo]) .new:focus-visible { box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge), 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
    .indicator {
      position: relative; width: var(--rail-indicator-width); height: var(--rail-indicator-height); border-radius: var(--rail-indicator-radius);
      display: grid; place-items: center; transition: background-color var(--motion-effects), color var(--motion-effects);
    }
    button:hover .indicator { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    button:disabled { cursor: default; opacity: var(--state-disabled-content); }
    button:disabled:hover .indicator { background: none; }
    button.active { color: var(--rail-item-active-fg); }
    button.active .indicator { background: var(--rail-indicator-bg); color: var(--rail-indicator-fg); }
    button.unlisted > * { opacity: var(--photo-stale-opacity, var(--state-stale)); }
    .new .indicator { border: var(--add-slot-border-width) dashed var(--add-slot-border); }
    .badge {
      position: absolute; top: var(--space-2); right: var(--space-12); width: var(--rail-badge-size); height: var(--rail-badge-size);
      border-radius: 50%; background: var(--rail-badge-bg);
    }
    .name { max-width: calc(var(--rail-width) - var(--space-12)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* a sticky bar is a layer of its own: while the pointer stands beside it, that layer lies over the page */
    :host([point-edit]) nav { z-index: var(--layer-pointer); }
    .pointed { position: relative; display: grid; }
    .pointer {
      position: absolute; z-index: var(--layer-pointer); top: 50%; left: calc(100% + var(--pointer-gap) + var(--pointer-arrow)); width: var(--pointer-width);
      display: grid; gap: var(--space-8); padding: var(--space-12) var(--space-12) var(--space-8) var(--space-16); border-radius: var(--pointer-radius);
      background: var(--pointer-bg); color: var(--pointer-fg); box-shadow: var(--shadow-overlay);
      font-size: var(--type-label-m-size); line-height: var(--type-body-l-line); transform: translateY(-50%);
      animation: point var(--motion-spatial) both;
    }
    .pointer::before {
      content: ''; position: absolute; top: 50%; right: 100%; width: var(--pointer-arrow); height: calc(2 * var(--pointer-arrow)); margin-top: calc(-1 * var(--pointer-arrow));
      background: var(--pointer-bg); clip-path: polygon(100% 0, 100% 100%, 0 50%);
    }
    .pointer mh-button { justify-self: end; --button-text-fg: var(--c-inverse-primary); }
    @keyframes point { from { opacity: 0; transform: translate(calc(-1 * var(--pointer-gap)), -50%); } }
  `];

  private emit(type: 'navigate' | 'toggle-edit' | 'new-board' | 'pointer-ok', detail?: { to: RailTarget }): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private face(icon: IconName, name: string, active: boolean, badge = false) {
    return html`<span class="indicator"><mh-icon name=${icon} ?filled=${active}></mh-icon>${badge ? html`<span class="badge"></span>` : nothing}</span><span class="name">${name}</span>`;
  }

  private board(board: RailBoard) {
    const active = board.id === this.activeBoard && (this.panel === 'none' || this.editing);
    const { name, hidden } = board;
    const outside = hidden ? this.t('nav.notInBar', { name }) : null;
    return html`<button part=${active ? 'rail-item active' : 'rail-item'} class="${active ? 'active' : ''} ${hidden ? 'unlisted' : ''}" aria-current=${active ? 'page' : 'false'} title=${outside ?? name}
      aria-label=${outside ?? (board.badge ? this.t('nav.news', { name }) : nothing)}
      @click=${() => this.emit('navigate', { to: `board:${board.id}` })}>${this.face(board.icon, board.name, active, board.badge)}</button>`;
  }

  private panelItem(to: 'theme' | 'settings', icon: IconName, name: string) {
    const active = this.panel === to;
    return html`<button class=${active ? 'active kept' : 'kept'} aria-current=${active ? 'page' : 'false'} @click=${() => this.emit('navigate', { to })}>${this.face(icon, name, active)}</button>`;
  }

  /** The focus goes to "Bewerken". */
  focusEdit(): void {
    this.shadowRoot?.querySelector<HTMLElement>('.edit')?.focus();
  }

  override render() {
    const t = this.t;
    const editing = this.editing && this.panel === 'none';
    return html`<nav part="rail" aria-label=${t('nav.label')}>
      <div class="boards">${repeat(this.boards, (board) => board.id, (board) => this.board(board))}</div>
      ${this.editing && this.boards.filter((board) => board.id !== ROOMS_ID).length < LIMITS.dashboards ? html`<button class="new" @click=${() => this.emit('new-board')}>${this.face('add', t('nav.newBoard'), false)}</button>` : nothing}
      <span class="grow"></span>
      <div class="tools">${this.useOnly ? nothing : html`<span class="pointed"><button class="edit ${editing ? 'active' : ''}" ?disabled=${this.editBlocked} aria-pressed=${this.editing ? 'true' : 'false'}
        aria-describedby=${this.pointEdit && !this.editBlocked && !this.editing ? 'pointer' : nothing} @click=${() => this.emit('toggle-edit')}>${this.face('edit', t('nav.edit'), editing)}</button>
        ${this.pointEdit && !this.editBlocked && !this.editing ? html`<div class="pointer" id="pointer" role="note">${t('pointer.edit')}<mh-button variant="text" small @click=${() => this.emit('pointer-ok')}>${t('pointer.ok')}</mh-button></div>` : nothing}</span>`}
      ${this.kiosk ? html`<mh-kiosk-lock exportparts="kiosk-lock" bar="rail" .t=${t}></mh-kiosk-lock>`
        : html`${this.panelItem('theme', 'palette', t('nav.theme'))}${this.panelItem('settings', 'settings', t('nav.settings'))}`}</div>
    </nav>`;
  }
}

if (!customElements.get('mh-rail')) customElements.define('mh-rail', MhRail);

declare global {
  interface HTMLElementTagNameMap { 'mh-rail': MhRail }
}
