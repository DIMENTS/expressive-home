import { LitElement, css, html, nothing, type PropertyDeclarations, type PropertyValues, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { live } from 'lit/directives/live.js';
import type { FoundFile } from '../../files/resolve';
import type { Device } from '../../homey/types';
import type { RoomPhoto } from '../../layout/types';
import { roomCard, type Room, type RoomCard } from '../../rooms/rooms';
import { limitNotes } from '../../smart/past';
import { cardVeil, type LightMap } from '../../theme/photo-light';
import type { UiContext } from '../app/context';
import { PHONE_MAX_PX } from '../breakpoints';
import { cutIcon, iconCutStyles } from '../icon-cut';
import { signSet } from '../icons/sign-set';
import { lightOf, veilUnder } from '../model/backdrop-view';
import { iconCut } from '../model/tile-icon';
import { keptLetters, sharedStyles } from '../parts/shared-styles';
import '../parts/button';
import '../parts/icon';
import '../parts/photo';
import '../parts/switch';

/** What a room says of itself now; null before the hub answered. */
export function roomNow(room: Room, ctx: UiContext): RoomCard | null {
  const snapshot = ctx.store.getSnapshot();
  if (!snapshot) return null;
  const devices = Object.fromEntries(room.deviceIds.flatMap((id): [string, Device][] => { const device = ctx.store.getDevice(id); return device ? [[id, device]] : []; }));
  const limits = ctx.smart ? limitNotes(ctx.smart.pastLimits(), devices, ctx.t) : [];
  return roomCard(room, { ...snapshot, devices }, ctx.t, limits);
}

/** What the card of a room and its head have in common: what there is, and the switch for its lamps. */
abstract class RoomElement extends LitElement {
  static override properties: PropertyDeclarations = {
    ctx: { attribute: false },
    room: { attribute: false },
    lit: { type: Boolean, reflect: true },
  };

  declare ctx: UiContext;
  declare room: Room;
  /** A lamp is on. */
  declare lit: boolean;
  protected card: RoomCard = { lit: false, lamps: null, facts: [] };
  private listening: (() => void)[] = [];

  static override styles = [sharedStyles, css`
    :host { display: block; min-width: 0; }
    .facts { display: flex; flex-wrap: wrap; gap: var(--space-6) var(--space-16); min-height: var(--icon-m); }
    .fact {
      display: inline-flex; align-items: center; gap: var(--space-6); min-width: 0; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line);
      font-weight: var(--weight-medium); color: var(--_muted, var(--c-on-surface-variant)); --icon-size: var(--icon-s); ${keptLetters}
    }
    .fact.danger { color: var(--tile-alert-fg); background: var(--tile-alert-bg); border-radius: var(--shape-full); padding: var(--space-2) var(--space-10) var(--space-2) var(--space-6); margin: calc(var(--space-2) * -1) 0; }
    .fact.danger { outline: var(--photo-alert-edge-width) solid var(--photo-alert-edge); outline-offset: calc(var(--photo-alert-edge-width) * -1); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.listening) stop();
    this.listening = [];
  }

  private listen(): void {
    for (const stop of this.listening) stop();
    this.listening = !this.ctx || !this.room || !this.isConnected ? []
      : [this.ctx.store.subscribeStructure(() => this.readAnew()), ...this.room.deviceIds.map((id) => this.ctx.store.subscribeDevice(id, () => this.requestUpdate())),
        ...(this.ctx.smart ? [this.ctx.smart.subscribe(() => this.requestUpdate())] : [])];
  }

  /** The hub is there again, or other devices are. */
  protected readAnew(): void {
    this.requestUpdate();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('ctx') || changed.has('room')) this.listen();
    const card = this.ctx && this.room ? roomNow(this.room, this.ctx) : null;
    if (!card) return;
    this.card = card;
    this.lit = card.lit;
  }

  /** `said`: the name of what they stand in says them already. */
  protected renderFacts(said = false): TemplateResult {
    return html`<div class="facts" aria-hidden=${said ? 'true' : nothing}>${this.card.facts.map((fact) => html`<span class="fact ${fact.danger ? 'danger' : ''}"><mh-icon name=${fact.icon} .set=${signSet(fact.icon, fact.danger)} ?filled=${fact.danger ?? false}></mh-icon>${fact.text}</span>`)}</div>`;
  }

  protected renderLamps(): TemplateResult | typeof nothing {
    const { lamps } = this.card;
    if (!lamps) return nothing;
    const stop = (event: Event): void => event.stopPropagation();
    return html`<mh-switch label=${this.ctx.t('rooms.lamps', { name: this.room.name })} .checked=${live(lamps.on > 0)} @click=${stop} @keydown=${stop}
      @change=${(event: CustomEvent<{ checked: boolean }>) => {
        event.stopPropagation();
        this.ctx.actions.lamps(lamps.ids, event.detail.checked);
        // draw again: when nothing came of it, live() puts the switch back
        this.requestUpdate();
      }}></mh-switch>`;
  }
}

/**
 * A room on the screen with the rooms: its name, what there is, and a switch for its lamps. Reports `open-room`. A photo
 * of the room lies on the card under a veil in its colours: seen once it came in and its light is known, until then it is the plain card.
 */
export class MhRoomCard extends RoomElement {
  static override properties: PropertyDeclarations = {
    photo: { attribute: false },
    tokens: { attribute: false },
    came: { state: true },
    light: { state: true },
    attempt: { state: true },
  };

  declare photo: RoomPhoto | null;
  /** The values the page is drawn with (`coloursOn`), for how strong the veil has to be. */
  declare tokens: Record<string, string>;
  /** The photo came in, and can be shown. */
  private declare came: boolean;
  /** How light the photo with this number is; no map when that could not be told. */
  private declare light: { of: string; map: LightMap | null } | null;
  /** Counts how often a photo that did not come was asked for again. */
  private declare attempt: number;
  private failed = false;
  /** The photo as the house has it, and where its small version is. */
  private file: FoundFile | null = null;
  private src: string | null = null;

  constructor() {
    super();
    this.photo = null;
    this.tokens = {};
    this.came = false;
    this.light = null;
    this.attempt = 0;
  }

  static override styles = [...RoomElement.styles, css`
    .card {
      --_bg: var(--section-bg); --_fg: var(--section-fg);
      display: grid; align-content: space-between; gap: var(--space-14); height: 100%; min-height: var(--room-card-height); padding: var(--space-16) var(--space-20); border-radius: var(--section-radius);
      background: var(--_bg); color: var(--_fg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); cursor: pointer; user-select: none; -webkit-user-select: none;
      transition: background-color var(--motion-effects), color var(--motion-effects), transform var(--motion-spatial), border-radius var(--motion-spatial);
    }
    :host([lit]) .card {
      --_bg: var(--tile-on-bg); --_fg: var(--tile-on-fg); --_muted: var(--tile-on-fg);
      box-shadow: inset 0 0 0 var(--photo-on-edge-width) var(--photo-on-edge), inset 0 0 0 var(--photo-edge-width) var(--photo-edge);
    }
    .pictured { position: relative; isolation: isolate; }
    .photo { position: absolute; inset: 0; z-index: var(--layer-page-backdrop); border-radius: inherit; overflow: clip; opacity: 0; }
    .photo.shown { opacity: 1; transition: opacity var(--motion-effects); }
    /* the colour of the card on that of the page, with one strength for both: a card that can be seen through covers too little by itself */
    .veil { position: absolute; inset: 0; background: var(--page-bg); opacity: var(--_veil); transition: opacity var(--motion-effects); }
    .veil::after { content: ""; position: absolute; inset: 0; background: var(--_bg); transition: background-color var(--motion-effects); }
    .card:hover, .card:hover .veil::after { background: color-mix(in srgb, var(--_fg) var(--state-hover), var(--_bg)); }
    .card:active:not(:has(mh-switch:active)) { transform: scale(var(--press-scale)); }
    .card:has(.face:focus-visible) { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge), 0 0 0 var(--focus-offset) var(--photo-ring-bg); }
    .top { display: flex; align-items: center; gap: var(--space-12); min-width: 0; }
    .face { display: flex; align-items: center; gap: var(--space-12); flex: 1; min-width: 0; outline: none; }
    .icon {
      flex: none; width: var(--sheet-icon-box); height: var(--sheet-icon-box); display: grid; place-items: center; border-radius: var(--shape-full);
      background: var(--tile-bg); color: var(--tile-icon-fg); clip-path: var(--shape-icon-off); transition: background-color var(--motion-effects), color var(--motion-effects), clip-path var(--motion-spatial);
    }
    /* a shape that somebody chose is seen up to its corners */
    :host([icon-chosen]) .icon { border-radius: 0; }
    :host([lit]) .icon { background: var(--tile-icon-on-bg); color: var(--tile-icon-on-fg); clip-path: var(--shape-icon-on); }
    b { min-width: 0; font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; hyphens: auto; }
    @media (width < ${PHONE_MAX_PX}px) {
      .card { padding: var(--space-14) var(--space-16); min-height: 0; gap: var(--space-10); }
      b { font-size: var(--type-body-l-size); }
    }
    @media (prefers-reduced-motion: reduce) { :host([lit]) .icon { clip-path: var(--shape-icon-still); } }
  `, iconCutStyles];

  protected override readAnew(): void {
    this.askAgain();
    super.readAnew();
  }

  /** What did not come of the photo may do so now. */
  private askAgain(): void {
    if (this.failed) this.attempt += 1;
    this.failed = false;
    if (this.light?.map === null) void this.readLight();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    this.file = (this.photo && this.ctx?.files?.find(this.photo.file, 'photo')) ?? null;
    const src = this.file?.address('small') ?? null;
    if (src !== this.src) this.came = this.failed = false;
    this.src = src;
    if (changed.has('ctx')) this.askAgain();
  }

  protected override updated(): void {
    this.toggleAttribute('icon-chosen', this.ctx?.style?.iconChosen === true);
    cutIcon(this, iconCut(this.ctx?.style, this.lit ? 'on' : 'off'));
    if (this.light) this.shadowRoot!.querySelector<HTMLElement>('.veil')?.style.setProperty('--_veil', `${this.veilOver(this.light.map) / 100}`);
  }

  private veilOver(map: LightMap | null): number {
    return cardVeil(map && veilUnder(map, this.tokens, this.lit ? 'card-lit' : 'card'));
  }

  private async readLight(): Promise<void> {
    const { file } = this;
    if (!file) return;
    const map = await lightOf(file);
    if (this.file?.info.id === file.info.id) this.light = { of: file.info.id, map };
  }

  private told(came: boolean, src: string): void {
    if (src !== this.src) return;
    this.came = came;
    this.failed = !came;
    if (came) void this.readLight();
  }

  private renderPhoto(): TemplateResult | typeof nothing {
    const { file, src } = this;
    if (!file || src === null) return nothing;
    const shown = this.came && this.light?.of === file.info.id;
    return html`<div class=${shown ? 'photo shown' : 'photo'} aria-hidden="true">${keyed(this.attempt, html`<mh-photo .src=${src} .focusPoint=${this.photo!.focus}
      @photo-shown=${(event: CustomEvent<{ src: string }>) => this.told(true, event.detail.src)} @photo-failed=${(event: CustomEvent<{ src: string }>) => this.told(false, event.detail.src)}></mh-photo>`)}<div class="veil"></div></div>`;
  }

  private open(): void {
    this.dispatchEvent(new CustomEvent('open-room', { detail: { id: this.room.id }, bubbles: true, composed: true }));
  }

  /** Puts the focus on the card. */
  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector<HTMLElement>('.face')?.focus(options);
  }

  override render() {
    const { room, card } = this;
    const label = [room.name, ...card.facts.map((fact) => fact.text)].join(', ');
    return html`<div class=${this.src === null ? 'card' : 'card pictured'} @click=${() => this.open()}>
      ${this.renderPhoto()}
      <div class="top">
        <div class="face" role="button" tabindex="0" aria-label=${label}
          @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.open(); } }}>
          <span class="icon"><mh-icon name=${room.icon} ?filled=${this.lit}></mh-icon></span><b>${room.name}</b>
        </div>
        ${this.renderLamps()}
      </div>
      ${this.renderFacts(true)}
    </div>`;
  }
}

/** The head of an open room: the way back, its name, what there is, and the switch for its lamps. Reports `back`. */
export class MhRoomHead extends RoomElement {
  /** Puts the focus on the name of the room: where one is now. */
  override focus(options?: FocusOptions): void {
    this.shadowRoot?.querySelector('h2')?.focus(options);
  }

  static override properties: PropertyDeclarations = { overPhoto: { type: Boolean, attribute: 'over-photo', reflect: true } };

  /** A photo lies behind the page that is seen well (`overPhoto`): what stands straight on it brings a small ground. */
  declare overPhoto: boolean;

  constructor() {
    super();
    this.overPhoto = false;
  }

  static override styles = [...RoomElement.styles, css`
    .head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8) var(--space-12); margin: 0 var(--space-4) var(--space-20); }
    .back { margin-left: calc(var(--space-8) * -1); }
    h2:focus { outline: none; }
    h2 { margin: 0; min-width: 0; font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; }
    .facts { flex: 1 1 auto; margin-left: var(--space-8); }
    .name { display: flex; align-items: center; gap: var(--space-10); min-width: 0; --icon-size: var(--icon-l); }
    @media (width < ${PHONE_MAX_PX}px) { .facts { flex: 1 0 100%; order: 3; margin: 0; } .name { flex: 1; } .head { margin-bottom: var(--space-14); } }
    /* over a photo that is seen well: a small ground under each thing that would lie straight on it */
    :host([over-photo]) :is(.back, .name, .fact:not(.danger)) { background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge); }
    :host([over-photo]) .back { margin-left: calc(var(--space-4) * -1); border-radius: var(--shape-full); }
    :host([over-photo]) .name { flex: 0 1 auto; border-radius: var(--shape-xl); padding: var(--space-6) var(--space-16) var(--space-6) var(--space-12); }
    :host([over-photo]) .fact:not(.danger) { border-radius: var(--shape-full); padding: var(--space-4) var(--space-12) var(--space-4) var(--space-10); }
    :host([over-photo]) .facts { gap: var(--space-6) var(--space-8); }
    :host([over-photo]) mh-switch { margin-left: auto; }
  `];

  override render() {
    const { t } = this.ctx;
    return html`<div class="head">
      <mh-button class="back" variant="icon" label=${t('rooms.back')} @click=${() => this.dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }))}><mh-icon name="arrow_back"></mh-icon></mh-button>
      <div class="name"><mh-icon name=${this.room.icon} filled></mh-icon><h2 tabindex="-1">${this.room.name}</h2></div>
      ${this.renderFacts()}${this.renderLamps()}
    </div>`;
  }
}

if (!customElements.get('mh-room-card')) customElements.define('mh-room-card', MhRoomCard);
if (!customElements.get('mh-room-head')) customElements.define('mh-room-head', MhRoomHead);

declare global {
  interface HTMLElementTagNameMap { 'mh-room-card': MhRoomCard; 'mh-room-head': MhRoomHead }
}
