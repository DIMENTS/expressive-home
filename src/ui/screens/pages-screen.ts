import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Section } from '../../dashboard/types';
import { timeText } from '../../i18n/format';
import type { ValueText } from '../../value-text/types';
import type { UiContext } from '../app/context';
import type { FullAlarm } from '../model/full-view';
import { FilledTexts } from '../parts/filled-text';
import type { MenuGroup } from '../parts/menu';
import { keptLetters, sharedStyles } from '../parts/shared-styles';
import { observeSwipe, type SwipeHandlers, type SwipeSide } from '../parts/swipe-boards';
import { pixels } from '../pixels';
import type { MhPage } from './page';
import '../parts/icon';
import '../parts/kiosk-lock';
import '../parts/menu';
import './page';

/** How long a page takes to come in, or to go back, once the finger is lifted (motion-effects). */
const SETTLE_MS = 200;
/** The lock out of kiosk mode goes away again when nobody holds it for this long; holding it takes five seconds. */
const LOCK_MS = 10_000;
/** A screen reader first has to see that there is something that can speak. */
const WARN_AFTER_MS = 100;
const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What the strip says instead of the time: nothing to say is `none`. */
export type PagesNote = 'none' | 'offline' | 'update' | 'restored';
/** Where the menu of the strip leads to. */
export type PagesGo = { board: string } | 'usual' | 'settings';
interface Sweep { side: SwipeSide; phase: 'finger' | 'back' | 'out' }

/**
 * A dashboard on a small panel on the wall: one page at a time that fills the screen, with above it a strip with the time and
 * a value somebody chose, and dots for the pages below it. A finger that goes across brings the next page; the keyboard and a
 * screen reader have a button for that. An alarm takes the place of the strip on every page, and so does a lost connection.
 * The strip opens a menu to the other panels (`pages-go` { go }); in kiosk mode only the lock out of that stands there.
 * An alarm opens its device. Also reports `retry` and `reload`.
 */
export class MhPagesScreen extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    pages: { attribute: false },
    value: { attribute: false },
    boardId: { type: String },
    panels: { attribute: false },
    alarms: { attribute: false },
    note: { type: String },
    overlaid: { type: Boolean },
    at: { state: true },
    menuOpen: { state: true },
    sweep: { state: true },
    said: { state: true },
    warned: { state: true },
  };
  declare ctx: UiContext;
  declare pages: readonly Section[];
  /** What stands at the right of the strip. */
  declare value: ValueText | null;
  declare boardId: string;
  /** Every dashboard for a small panel, for the menu. */
  declare panels: readonly { id: string; name: string }[];
  /** The worst first. */
  declare alarms: readonly FullAlarm[];
  declare note: PagesNote;
  /** Something lies over it: a finger is for that. */
  declare overlaid: boolean;
  private declare at: number;
  private declare menuOpen: boolean;
  private declare sweep: Sweep | null;
  private declare said: string;
  private stopSwipe: (() => void) | null = null;
  /** What a screen reader hears of alarms, in a place that is there before one comes; and which it heard of. */
  private declare warned: string;
  private known: ReadonlySet<string> = new Set();
  private warnTimer: ReturnType<typeof setTimeout> | undefined;
  /** The strip had the focus, and becomes something else now. */
  private hadStrip = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private clock: ReturnType<typeof setTimeout> | undefined;
  private lockTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => [this.use], clock: false });

  constructor() {
    super();
    this.pages = [];
    this.value = null;
    this.boardId = '';
    this.panels = [];
    this.alarms = [];
    this.note = 'none';
    this.overlaid = false;
    this.at = 0;
    this.menuOpen = false;
    this.sweep = null;
    this.said = '';
    this.warned = '';
  }

  static override styles = [sharedStyles, css`
    :host { position: fixed; inset: 0; box-sizing: border-box; display: flex; flex-direction: column; overflow: hidden; background: var(--page-bg); color: var(--page-fg);
      padding: max(var(--space-4), env(safe-area-inset-top)) max(var(--page-side), env(safe-area-inset-right)) env(safe-area-inset-bottom) max(var(--page-side), env(safe-area-inset-left)); }
    button { all: unset; box-sizing: border-box; cursor: pointer; -webkit-tap-highlight-color: transparent; touch-action: manipulation; ${keptLetters} }
    button:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .top { flex: none; display: flex; min-height: var(--target-min); }
    .top { position: relative; }
    .menu { position: absolute; z-index: var(--layer-nav-bar); top: 0; right: 0; }
    .strip { flex: 1; min-width: 0; min-height: var(--target-min); display: flex; align-items: center; justify-content: space-between; gap: var(--space-12); padding: 0 var(--space-8); border-radius: var(--shape-lg); }
    .time { flex: none; font-size: var(--page-time-size); line-height: var(--page-time-line); font-weight: var(--weight-strong); }
    .value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); color: var(--c-on-surface-variant); }
    .say { background: var(--c-inverse-surface); color: var(--c-inverse-on-surface); --focus-color: var(--c-inverse-on-surface); }
    /* the same with every theme, as the bar of an alarm over a widget */
    .alarm { background: var(--full-alarm-bar-bg); color: var(--full-alarm-bar-fg); --focus-color: var(--full-alarm-bar-fg); }
    .words { flex: 1; min-width: 0; font-size: var(--full-alarm-text-size); line-height: var(--full-alarm-line); font-weight: var(--weight-strong); }
    .words > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .words small { font-size: var(--full-alarm-small-size); font-weight: var(--weight-regular); }
    .act { flex: none; font-size: var(--full-alarm-text-size); font-weight: var(--weight-strong); }
    .dots-menu { flex: none; display: grid; place-items: center; width: var(--target-min); height: var(--target-min); border-radius: var(--shape-full); }
    main { position: relative; flex: 1; min-height: 0; margin-top: var(--space-8); outline: none; }
    .page { position: absolute; inset: 0; }
    .page.previous { transform: translateX(calc(-100% - var(--page-side))); }
    .page.next { transform: translateX(calc(100% + var(--page-side))); }
    .reel { position: absolute; inset: 0; }
    .reel.settles { transition: transform var(--motion-effects); }
    .foot { flex: none; position: relative; height: var(--page-dots-height); display: flex; align-items: center; justify-content: center; gap: var(--page-dot-size); }
    .foot i { width: var(--page-dot-size); height: var(--page-dot-size); border-radius: var(--shape-full); background: var(--c-outline-variant); transition: width var(--motion-effects); }
    .foot i.here { width: var(--page-dot-here); background: var(--c-primary); }
    /* for the keyboard and a screen reader: a finger goes across */
    .foot button { position: absolute; bottom: 0; min-width: var(--target-min); min-height: var(--target-min); display: grid; place-items: center; border-radius: var(--shape-full); background: var(--c-inverse-surface); color: var(--c-inverse-on-surface); --focus-color: var(--c-primary); }
    .foot button:not(:focus-visible) { opacity: 0; pointer-events: none; }
    .foot .to-previous { left: 0; }
    .foot .to-next { right: 0; }
    .menu:has(.lock) { top: 100%; }
    /* takes the tap beside the lock, so that the tile under it does nothing */
    .beside { position: fixed; inset: 0; }
    .lock { position: relative; display: grid; padding: var(--space-8); border-radius: var(--section-menu-radius); background: var(--section-menu-bg); color: var(--section-menu-fg); box-shadow: var(--shadow-overlay); }
    .none { display: grid; place-content: center; height: 100%; text-align: center; color: var(--c-on-surface-variant); }
    @media (prefers-reduced-motion: reduce) { .reel.settles, .foot i { transition: none; } }
  `];

  private get use() {
    return { value: this.value ?? undefined, place: 'greeting' as const };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.tick();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.clock);
    clearTimeout(this.timer);
    clearTimeout(this.warnTimer);
    this.known = new Set();
    this.watchLock(false);
    this.stopSwipe?.();
    this.stopSwipe = null;
  }

  /** The time goes on at each whole minute. */
  private tick(): void {
    clearTimeout(this.clock);
    this.requestUpdate();
    this.clock = setTimeout(() => this.tick(), 60_000 - (Date.now() % 60_000));
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // another panel begins at its first page, and one that lost some has its last
    if (changed.has('boardId')) { this.endSweep(); this.at = 0; }
    this.at = Math.max(0, Math.min(this.at, this.pages.length - 1));
    if (changed.has('overlaid') && this.overlaid) this.menuOpen = false;
    if (changed.has('alarms') || changed.has('note')) this.hadStrip = Boolean(this.shadowRoot?.activeElement?.closest('.strip'));
    this.warn();
  }

  /** Says each alarm once; the place for it has to be empty and there first. */
  private warn(): void {
    const fresh = this.alarms.filter(({ id }) => !this.known.has(id));
    this.known = new Set(this.alarms.map(({ id }) => id));
    if (this.alarms.length === 0) { clearTimeout(this.warnTimer); this.warned = ''; }
    if (fresh.length === 0) return;
    clearTimeout(this.warnTimer);
    this.warnTimer = setTimeout(() => { this.warned = fresh.map((alarm) => `${this.whatOf(alarm)}, ${alarm.device}`).join('. '); }, WARN_AFTER_MS);
  }

  private whatOf({ alarm, room }: FullAlarm): string {
    return room === null ? alarm : this.ctx.t('corner.alarmIn', { alarm, room });
  }

  protected override updated(changed: PropertyValues): void {
    if (this.hadStrip && !this.shadowRoot!.activeElement) this.shadowRoot!.querySelector<HTMLElement>('.opens')?.focus();
    this.hadStrip = false;
    if (changed.has('menuOpen')) this.watchLock(this.menuOpen && this.kiosk);
    const main = this.isConnected ? this.shadowRoot!.querySelector<HTMLElement>('main') : null;
    if (main) this.stopSwipe ??= observeSwipe(main, this.handlers, this);
  }

  /** The lock closes with a tap beside it, with Escape, and after a while. */
  private watchLock(on: boolean): void {
    clearTimeout(this.lockTimer);
    window.removeEventListener('pointerdown', this.besideLock, true);
    window.removeEventListener('keydown', this.leaveLock, true);
    if (!on) return;
    this.lockTimer = setTimeout(() => { this.menuOpen = false; }, LOCK_MS);
    window.addEventListener('pointerdown', this.besideLock, true);
    window.addEventListener('keydown', this.leaveLock, true);
  }

  private readonly besideLock = (event: Event): void => {
    const path = event.composedPath();
    // held from now on: the time begins anew
    if (path.some((one) => one instanceof Element && one.localName === 'mh-kiosk-lock')) this.watchLock(true);
  };

  private readonly leaveLock = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    this.menuOpen = false;
    this.shadowRoot?.querySelector<HTMLElement>('.opens')?.focus();
  };

  /** Back to the first page, without moving there: when the screen wakes up. */
  begin(): void {
    this.endSweep();
    this.menuOpen = false;
    this.at = 0;
  }

  private has(side: SwipeSide): boolean {
    return side === 'next' ? this.at < this.pages.length - 1 : this.at > 0;
  }

  private readonly handlers: SwipeHandlers = {
    enabled: () => !this.overlaid && !this.menuOpen && this.pages.length > 1 && this.sweep?.phase !== 'out',
    has: (side) => this.has(side),
    begin: (side) => {
      clearTimeout(this.timer);
      for (const page of this.shadowRoot!.querySelectorAll<MhPage>('mh-page')) page.letGo();
      this.sweep = { side, phase: 'finger' };
    },
    move: (offset, side) => {
      if (this.sweep?.phase !== 'finger') return;
      if (this.sweep.side !== side) this.sweep = { side, phase: 'finger' };
      if (!reducedMotion()) this.place(pixels(offset));
    },
    end: (side) => {
      if (this.sweep?.phase !== 'finger') return;
      if (side !== null && reducedMotion()) { this.go(side); return; }
      this.sweep = { side: side ?? this.sweep.side, phase: side === null ? 'back' : 'out' };
      // drawn first with what makes it move by itself
      void this.updateComplete.then(() => this.place(side === null ? '0px' : side === 'next' ? 'calc(-100% - var(--page-side))' : 'calc(100% + var(--page-side))'));
      this.timer = setTimeout(() => (side === null ? this.endSweep() : this.go(side)), SETTLE_MS);
    },
  };

  private place(across: string | null): void {
    const reel = this.shadowRoot?.querySelector<HTMLElement>('.reel');
    if (across === null) reel?.style.removeProperty('transform');
    else reel?.style.setProperty('transform', `translateX(${across})`);
  }

  private endSweep(): void {
    clearTimeout(this.timer);
    if (!this.sweep) return;
    this.sweep = null;
    this.place(null);
  }

  private go(side: SwipeSide): void {
    this.endSweep();
    if (!this.has(side)) return;
    this.at += side === 'next' ? 1 : -1;
    this.said = this.nameOf(this.at);
  }

  private nameOf(at: number): string {
    const { t } = this.ctx;
    const place = t('pages.at', { n: at + 1, count: this.pages.length });
    const name = this.pages[at]?.name;
    return name ? t('tile.join', { a: name, b: place }) : place;
  }

  private emit(type: 'pages-go' | 'retry' | 'reload', detail: { go?: PagesGo } = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private get kiosk(): boolean {
    return this.ctx.status().kiosk === true;
  }

  private onSelect(event: CustomEvent<{ group: string; id: string }>): void {
    event.stopPropagation();
    this.menuOpen = false;
    const { group, id } = event.detail;
    this.emit('pages-go', { go: group === 'panels' ? { board: id } : id === 'usual' ? 'usual' : 'settings' });
  }

  private renderMenu() {
    if (!this.menuOpen) return nothing;
    const { t } = this.ctx;
    if (this.kiosk) return html`<div class="beside" @click=${() => { this.menuOpen = false; }}></div><div class="lock"><mh-kiosk-lock bar="menu" .t=${t}></mh-kiosk-lock></div>`;
    const groups: MenuGroup[] = [
      ...(this.panels.length > 1 ? [{ kind: 'items' as const, id: 'panels', title: t('pages.panels'), items: this.panels.map(({ id, name }) => ({ id, label: name, checked: id === this.boardId })) }] : []),
      { kind: 'items', id: 'rest', title: '', items: [{ id: 'usual', label: t('pages.usual'), checked: null, icon: 'dashboard' }, { id: 'settings', label: t('nav.settings'), checked: null, icon: 'settings' }] },
    ];
    return html`<mh-menu open .t=${t} label=${t('pages.menu')} .groups=${groups} .anchor=${this.shadowRoot?.querySelector<HTMLElement>('.opens') ?? null}
      @select=${(e: CustomEvent<{ group: string; id: string }>) => this.onSelect(e)} @close=${(e: Event) => { e.stopPropagation(); this.menuOpen = false; }}></mh-menu>`;
  }

  private readonly toggleMenu = (): void => { this.menuOpen = !this.menuOpen; };

  /** Beside something that is more urgent than the time, the way to the menu is a button of its own. */
  private renderOpener() {
    return html`<button type="button" class="dots-menu opens" aria-haspopup="menu" aria-expanded=${this.menuOpen ? 'true' : 'false'} aria-label=${this.ctx.t('pages.menu')} @click=${this.toggleMenu}><mh-icon name="more_vert"></mh-icon></button>`;
  }

  private renderTop() {
    const { ctx, alarms: [alarm, ...more], note } = this;
    const { t } = ctx;
    if (alarm) {
      return html`<button type="button" class="strip alarm" @click=${() => ctx.actions.openDevice(alarm.deviceId)}><mh-icon name="warning" filled></mh-icon>
        <span class="words"><span>${this.whatOf(alarm)}</span><small>${alarm.device}${more.length === 0 ? nothing : html`, ${t(more.length === 1 ? 'corner.moreSay.one' : 'corner.moreSay.other', { n: more.length })}`}</small></span></button>${this.renderOpener()}`;
    }
    if (note !== 'none') {
      const title = t(note === 'offline' ? 'banner.offline.title' : note === 'update' ? 'banner.update.title' : 'banner.back.title');
      const act = note === 'offline' ? { label: t('banner.retry'), type: 'retry' as const } : note === 'update' ? { label: t('banner.update.action'), type: 'reload' as const } : null;
      return html`<div class="strip say"><span class="words" role="status"><span>${title}</span></span>${act ? html`<button type="button" class="act strip-act" @click=${() => this.emit(act.type)}>${act.label}</button>` : nothing}</div>${this.renderOpener()}`;
    }
    const now = new Date();
    this.texts.now = now;
    const value = this.value ? this.texts.fill(this.use, '') : '';
    const time = timeText(now, t);
    return html`<button type="button" class="strip opens" aria-haspopup="menu" aria-expanded=${this.menuOpen ? 'true' : 'false'} aria-label=${[time, value, t('pages.menu')].filter(Boolean).join(', ')} @click=${this.toggleMenu}>
      <span class="time">${time}</span><span class="value">${value}</span></button>`;
  }

  /** The page that is shown, and during a swipe the one beside it, which stays the same element when it takes its place. */
  private renderReel() {
    const { at, sweep, pages } = this;
    const beside = sweep ? at + (sweep.side === 'next' ? 1 : -1) : at;
    const shown = [...new Set([at, beside])].filter((index) => pages[index]).sort((a, b) => a - b);
    return repeat(shown, (index) => pages[index]!.id, (index) => html`<mh-page class="page ${index === at ? '' : sweep!.side}" exportparts="tile" .ctx=${this.ctx} .tiles=${pages[index]!.tiles} ?inert=${index !== at}></mh-page>`);
  }

  override render() {
    if (!this.ctx) return nothing;
    const { t } = this.ctx;
    const { at, sweep, pages } = this;
    return html`<div class="top">${this.renderTop()}<div class="menu">${this.renderMenu()}</div></div>
      <main tabindex="-1" aria-label=${pages.length > 1 ? this.nameOf(at) : pages[at]?.name ?? t('nav.label')}>
        ${pages.length === 0 || pages.every(({ tiles }) => tiles.length === 0) ? html`<p class="none">${t('pages.empty')}</p>`
          : html`<div class="reel ${sweep && sweep.phase !== 'finger' ? 'settles' : ''}">${this.renderReel()}</div>`}
      </main>
      <div class="foot">${pages.length > 1 ? html`<button type="button" class="to-previous" aria-disabled=${at === 0 ? 'true' : 'false'} aria-label=${t('pages.previous')} @click=${() => this.go('previous')}><mh-icon name="chevron_left"></mh-icon></button>
        ${pages.map((_, index) => html`<i class=${index === at ? 'here' : ''}></i>`)}
        <button type="button" class="to-next" aria-disabled=${at === pages.length - 1 ? 'true' : 'false'} aria-label=${t('pages.next')} @click=${() => this.go('next')}><mh-icon name="chevron_right"></mh-icon></button>` : nothing}</div>
      <p class="unseen" aria-live="polite">${this.said}</p><p class="unseen" role="alert">${this.warned}</p>`;
  }
}

if (!customElements.get('mh-pages-screen')) customElements.define('mh-pages-screen', MhPagesScreen);

declare global {
  interface HTMLElementTagNameMap { 'mh-pages-screen': MhPagesScreen }
}
