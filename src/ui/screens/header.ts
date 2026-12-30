import { LitElement, css, html, nothing } from 'lit';
import { dateLine, greetingKey } from '../../i18n/format';
import type { ValueText } from '../../value-text/types';
import type { UiContext } from '../app/context';
import type { HeaderChip } from '../model/header-view';
import { textReadsReal } from '../model/reads-real';
import { PHONE_MAX_PX } from '../breakpoints';
import { FilledTexts, type TextUse } from '../parts/filled-text';
import { safeLetters, sharedStyles } from '../parts/shared-styles';
import '../parts/chip';

/**
 * The header: the date line, the greeting by the time of day or one of its own, and the labels. An alarm
 * label opens its device; "Alleen bekijken" and "Voorbeeld" open the settings, except in kiosk mode. The clock ticks each minute. On a
 * phone a connection that is there is only an icon beside the title; what there is to say is under it.
 */
export class MhHeader extends LitElement {
  static override properties = {
    chips: { attribute: false },
    now: { attribute: false },
    ctx: { attribute: false },
    phone: { type: Boolean },
    kiosk: { type: Boolean },
    greeting: { attribute: false },
    overPhoto: { type: Boolean, attribute: 'over-photo', reflect: true },
  };

  declare chips: HeaderChip[];
  declare now: Date;
  declare ctx: UiContext;
  declare phone: boolean;
  /** Kiosk mode: the settings are not for this tablet. */
  declare kiosk: boolean;
  /** What stands there instead of the greeting by the time of day; null is that one. */
  declare greeting: ValueText | null;
  /** A photo lies behind the page that is seen well (`overPhoto`): what stands straight on it brings a small ground. */
  declare overPhoto: boolean;
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => [this.ownGreeting], clock: false });
  private clock: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    super();
    this.chips = [];
    this.now = new Date();
    this.phone = false;
    this.kiosk = false;
    this.greeting = null;
    this.overPhoto = false;
  }

  static override styles = [sharedStyles, css`
    :host { display: block; }
    header {
      display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: var(--space-16);
      margin: var(--space-8) var(--space-4) var(--space-24);
    }
    p { margin: 0 0 var(--space-4); color: var(--header-eyebrow-fg); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-medium); }
    h1 { margin: 0; font-family: var(--font-display, inherit); font-size: var(--header-title-size); line-height: var(--type-greeting-line); font-weight: var(--weight-strong); letter-spacing: var(--tracking-display); }
    /* a greeting that says whether something is open or locked is never in letters out of a file, in which the one could be drawn as the other */
    :host([kept-letter]) h1 { ${safeLetters} }
    /* two lines at most, further apart than those of the usual one: an accent and a tail stay in their own line, so nothing
       of the next line shows below. The first line stands where the usual one stands. The room around them is for what
       leans out, an accent above and a j at the side; below, the edge is right under the tails */
    h1.own {
      --greeting-line: max(var(--type-greeting-line), var(--header-greeting-line));
      --greeting-lift: calc((var(--type-greeting-line) - var(--greeting-line)) * var(--header-title-size) * .5);
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--header-greeting-lines); overflow: hidden; overflow-wrap: anywhere;
      line-height: var(--greeting-line); clip-path: inset(0 0 calc(var(--header-greeting-bleed) * .4));
      padding: var(--header-greeting-bleed) var(--header-greeting-bleed) 0;
      margin: calc(var(--greeting-lift) - var(--header-greeting-bleed)) calc(-1 * var(--header-greeting-bleed)) var(--greeting-lift);
    }
    .chips { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    /* over a photo that is seen well: its left edge stands above that of the sections, and it keeps off them */
    :host([over-photo]) header > div:first-child {
      margin: calc(var(--space-10) * -1) 0 0 calc(var(--space-4) * -1); padding: var(--space-8) var(--space-20) var(--space-10) var(--space-16); border-radius: var(--shape-2xl);
      background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge);
    }
    @media (width < ${PHONE_MAX_PX}px) {
      header { flex-wrap: nowrap; align-items: center; margin: var(--space-6) var(--space-4) var(--space-14); }
      header > div { min-width: 0; }
      h1 { overflow-wrap: anywhere; hyphens: auto; }
      :host([over-photo]) header > div:first-child { margin: calc(var(--space-6) * -1) 0 0 calc(var(--space-4) * -1); padding: var(--space-8) var(--space-16) var(--space-10); }
      .chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin: calc(var(--space-6) * -1) 0 var(--space-6); padding: var(--space-6) var(--space-4); }
      .chips::-webkit-scrollbar { display: none; }
      .chips > mh-chip { flex: none; }
    }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    this.tick();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.clock !== null) clearTimeout(this.clock);
    this.clock = null;
  }

  /** Redraws on the next whole minute, then again each minute after. */
  private tick(): void {
    if (this.clock !== null) clearTimeout(this.clock);
    const wait = 60_000 - (Date.now() % 60_000);
    this.clock = setTimeout(() => {
      this.now = new Date();
      this.tick();
    }, wait);
  }

  private navigate(): void {
    this.dispatchEvent(new CustomEvent('navigate', { detail: { to: 'settings' }, bubbles: true, composed: true }));
  }

  private chip(chip: HeaderChip) {
    const t = this.ctx.t;
    switch (chip.kind) {
      case 'route':
        if (chip.connecting) return html`<mh-chip part="chip" icon="progress_activity" spinning>${t('chip.connecting')}</mh-chip>`;
        if (chip.route === null) return html`<mh-chip part="chip" icon="cloud_off" tone="alert">${t('chip.offline')}</mh-chip>`;
        return chip.route === 'local'
          ? html`<mh-chip part="chip" icon="home">${t('chip.local')}</mh-chip>`
          : html`<mh-chip part="chip" icon="cloud">${t('chip.cloud')}</mh-chip>`;
      case 'alarm':
        return html`<mh-chip part="chip alert" icon="warning" tone="alert" interactive @click=${() => this.ctx.actions.openDevice(chip.deviceId)}>${chip.text}</mh-chip>`;
      case 'more':
        return html`<mh-chip part="chip alert" tone="alert">${t('chip.more', { n: chip.count })}</mh-chip>`;
      case 'readonly':
        return this.kiosk ? html`<mh-chip part="chip" icon="visibility">${t('chip.readonly')}</mh-chip>`
          : html`<mh-chip part="chip" icon="visibility" interactive @click=${() => this.navigate()}>${t('chip.readonly')}</mh-chip>`;
      case 'demo':
        return this.kiosk ? html`<mh-chip part="chip" icon="science">${t('chip.demo')}</mh-chip>`
          : html`<mh-chip part="chip" icon="science" interactive @click=${() => this.navigate()}>${t('chip.demo')}</mh-chip>`;
    }
  }

  /** A connection that is there, as an icon; null when there is something to say about it. */
  private routeIcon(): { icon: 'home' | 'cloud'; label: string } | null {
    const route = this.chips.find((chip) => chip.kind === 'route');
    if (!route || route.connecting || route.route === null) return null;
    return route.route === 'local' ? { icon: 'home', label: this.ctx.t('chip.local') } : { icon: 'cloud', label: this.ctx.t('chip.cloud') };
  }

  protected override willUpdate(): void {
    this.toggleAttribute('kept-letter', this.ctx?.style?.ownLetters === true && textReadsReal(this.greeting, (id) => this.ctx.store.getDevice(id)));
  }

  private get ownGreeting(): TextUse {
    return { value: this.greeting ?? undefined, place: 'greeting' };
  }

  override render() {
    const usual = this.ctx.t(greetingKey(this.now));
    this.texts.now = this.now;
    const greeting = this.texts.fill(this.ownGreeting, usual);
    const title = html`<div><p part="date">${dateLine(this.now, this.ctx.t)}</p><h1 class=${greeting === usual ? nothing : 'own'} part="greeting">${greeting}</h1></div>`;
    if (!this.phone) return html`<header part="header">${title}<div class="chips">${this.chips.map((chip) => this.chip(chip))}</div></header>`;
    const route = this.routeIcon();
    const rest = route ? this.chips.filter((chip) => chip.kind !== 'route') : this.chips;
    return html`<header part="header">${title}${route ? html`<mh-chip part="chip" .iconOnly=${true} icon=${route.icon} label=${route.label}></mh-chip>` : nothing}</header>
      ${rest.length > 0 ? html`<div class="chips" data-own-swipe>${rest.map((chip) => this.chip(chip))}</div>` : nothing}`;
  }
}

if (!customElements.get('mh-header')) customElements.define('mh-header', MhHeader);

declare global {
  interface HTMLElementTagNameMap { 'mh-header': MhHeader }
}
