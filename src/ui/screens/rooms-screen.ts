import { LitElement, css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { RoomPhoto } from '../../layout/types';
import type { Room } from '../../rooms/rooms';
import { rustigExpressive } from '../../theme/rustig-expressive';
import type { Style } from '../../theme/styles';
import type { Mode } from '../../theme/types';
import type { UiContext } from '../app/context';
import { RUSTIG_STYLE } from '../apply-theme';
import { PHONE_MAX_PX } from '../breakpoints';
import { coloursOn } from '../model/backdrop-view';
import type { Size } from '../model/photo-math';
import { sharedStyles } from '../parts/shared-styles';
import type { MhRoomCard } from './room-card';
import './room-card';

const NO_TOKENS: Record<string, string> = Object.freeze({});

/** The screen with the rooms: a card for every room, in the order of the hub, with its photo when it has one. A card reports `open-room` { id }. */
export class MhRooms extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    rooms: { attribute: false },
    photos: { attribute: false },
    look: { attribute: false },
    mode: { type: String },
    baseSeed: { attribute: false },
    beside: { type: Boolean, reflect: true },
  };

  declare ctx: UiContext;
  declare rooms: Room[];
  /** By the id of the room; a layout without any has none. */
  declare photos: Record<string, RoomPhoto> | undefined;
  /** What the page is drawn in, for the veil over a photo: its style, light or dark as it is shown, and its colour. */
  declare look: Style;
  declare mode: Mode;
  declare baseSeed: string;
  /** A window about one of them is open: the cards leave it its room, so that what is chosen there is seen on the card. */
  declare beside: boolean;

  constructor() {
    super();
    this.rooms = [];
    this.photos = {};
    this.look = RUSTIG_STYLE;
    this.mode = 'light';
    this.baseSeed = rustigExpressive.color.defaultSeed;
    this.beside = false;
  }

  static override styles = [sharedStyles, css`
    :host { display: block; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--room-card-min)), 1fr)); gap: var(--section-gap); }
    /* on a small tablet a card is wider than what the window leaves free */
    :host([beside]) { padding-inline-end: clamp(0px, 100% - var(--room-card-min), var(--sheet-width) + var(--sheet-margin)); }
    /* what the window leaves free can be hardly more than the least of so many cards, or on a tablet of one, and then the name of a room breaks: rather one card less in a row, or the end of it behind the window */
    :host([beside]) .grid { min-width: calc(var(--room-card-min) + var(--space-40)); grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--room-card-min) + var(--space-40)), 1fr)); }
    @media (width < ${PHONE_MAX_PX}px) {
      .grid { gap: var(--space-10); }
      mh-room-card { scroll-margin-top: var(--page-pad); }
      /* there the window comes from below: with this much under it the last card can stand above it too */
      :host([beside]) { padding: 0 0 var(--sheet-phone-height); }
      :host([beside]) .grid { min-width: 0; }
    }
  `];

  private cardOf(id: string): MhRoomCard | undefined {
    return [...(this.shadowRoot?.querySelectorAll('mh-room-card') ?? [])].find((card) => card.room.id === id);
  }

  /** Puts the focus on the card of a room. */
  focusRoom(id: string): void {
    this.cardOf(id)?.focus();
  }

  /** Brings the card of a room into view, or to the top of it. */
  showRoom(id: string, block: 'nearest' | 'start' = 'nearest'): void {
    this.cardOf(id)?.scrollIntoView({ block });
  }

  /** How large the card of a room is now; null while it is not there. */
  cardSize(id: string): Size | null {
    const { width = 0, height = 0 } = this.cardOf(id)?.getBoundingClientRect() ?? {};
    return width > 0 && height > 0 ? { width, height } : null;
  }

  override render() {
    const photos = this.photos ?? {};
    const tokens = Object.keys(photos).length > 0 ? coloursOn(this.look, this.baseSeed, this.mode) : NO_TOKENS;
    const photoOf = ({ id }: Room): RoomPhoto | null => (Object.hasOwn(photos, id) ? photos[id]! : null);
    return html`<div class="grid" role="list" aria-label=${this.ctx.t('nav.rooms')}>${repeat(this.rooms, (room) => room.id, (room) => html`<mh-room-card role="listitem" .ctx=${this.ctx} .room=${room} .photo=${photoOf(room)} .tokens=${tokens}></mh-room-card>`)}</div>`;
  }
}

if (!customElements.get('mh-rooms')) customElements.define('mh-rooms', MhRooms);

declare global {
  interface HTMLElementTagNameMap { 'mh-rooms': MhRooms }
}
