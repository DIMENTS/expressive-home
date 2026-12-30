import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import type { PanelCorner } from '../../layout/types';
import type { CornerGo, CornerItem } from '../model/full-view';
import { deepActiveElement } from './focus-trap';
import type { MhKioskLock } from './kiosk-lock';
import { keptLetters, sharedStyles } from './shared-styles';
import './icon';
import './kiosk-lock';

/** The focus that goes into a frame this long after Tab was pressed went there by it. */
const TAB_MS = 500;
/** A frame that takes the focus itself gives it back after this long, and so often at the most. A browser lets it try for five seconds after somebody was in it. */
const BACK_MS = 500;
const BACK_TIMES = 12;

/**
 * The round button in a corner of the screen over a widget that fills it, and the menu it opens: the dashboards, with a
 * tick at the open one, and under a line what else there is (`items`). A choice reports `corner-go` with { go }; the lock
 * out of kiosk mode is held in the menu itself and reports `kiosk-held` or `kiosk-hint`. The cross, Escape, a tap beside
 * the menu and going on with Tab close it. With `alarm` there is a dot on the button. Its colours and its letters are the
 * same with every theme, and own CSS has no name for any of it.
 */
export class MhCornerButton extends LitElement {
  static override properties = {
    t: { attribute: false },
    items: { attribute: false },
    corner: { type: String, reflect: true },
    alarm: { type: Boolean },
    open: { type: Boolean, reflect: true },
  };
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  /** What stands in the menu; one that goes to `lock` is the lock itself. */
  declare items: { boards: CornerItem[]; rest: CornerItem[] };
  /** The corner of the screen it lies in. */
  declare corner: PanelCorner;
  /** There is an alarm: the button has a dot, and says so. */
  declare alarm: boolean;
  /** The menu; only the button itself opens it. */
  declare open: boolean;
  private watching: AbortController | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.items = { boards: [], rest: [] };
    this.corner = 'br';
    this.alarm = false;
    this.open = false;
    // from one of its own pieces to another it does not get this far
    this.addEventListener('focusout', ({ relatedTarget }) => { if (relatedTarget instanceof Node && !this.holds(relatedTarget)) this.open = false; });
  }

  static override styles = [sharedStyles, css`
    /* what is general in the page has a value of its own here, also for the lock: a theme can make that as small and as faint as it likes */
    :host {
      display: contents; --focus-color: var(--corner-button-ring); --icon-l: var(--corner-button-icon-size);
      --type-body-l-size: var(--corner-menu-text-size); --type-body-l-line: var(--corner-menu-line);
      --type-label-m-size: var(--corner-menu-small-size); --type-label-m-line: var(--corner-menu-line); --state-stale: var(--corner-menu-unlisted);
    }
    /* takes the tap beside the menu, so that the widget under it does nothing; the bar of an alarm lies over it */
    .beside { position: fixed; inset: 0; z-index: var(--layer-nav-bar); }
    .place { position: fixed; z-index: var(--layer-nav-bar); }
    /* and the menu over that bar, or its first dashboards could not be reached */
    :host([open]) .place { z-index: calc(var(--layer-nav-bar) + 1); }
    :host([corner='br']) .place { bottom: max(var(--corner-button-gap), env(safe-area-inset-bottom)); right: max(var(--corner-button-gap), env(safe-area-inset-right)); }
    :host([corner='bl']) .place { bottom: max(var(--corner-button-gap), env(safe-area-inset-bottom)); left: max(var(--corner-button-gap), env(safe-area-inset-left)); }
    :host([corner='tr']) .place { top: max(var(--corner-button-gap), env(safe-area-inset-top)); right: max(var(--corner-button-gap), env(safe-area-inset-right)); }
    :host([corner='tl']) .place { top: max(var(--corner-button-gap), env(safe-area-inset-top)); left: max(var(--corner-button-gap), env(safe-area-inset-left)); }
    .button {
      all: unset; box-sizing: border-box; cursor: pointer; position: relative; display: grid; place-items: center;
      width: var(--corner-button-size); height: var(--corner-button-size); border-radius: 50%; border: var(--corner-button-ring-width) solid var(--corner-button-ring);
      background: var(--corner-button-bg); color: var(--corner-button-fg); -webkit-tap-highlight-color: transparent; touch-action: manipulation;
      --icon-size: var(--icon-l);
    }
    /* dark on both sides of the light ring: one of the two stands out on whatever the widget draws there */
    .button:focus-visible {
      outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset);
      box-shadow: 0 0 0 calc(var(--focus-offset) + 2 * var(--focus-width)) var(--corner-button-bg);
    }
    .dot {
      position: absolute; top: 0; right: 0; width: var(--full-alarm-dot-size); height: var(--full-alarm-dot-size); border-radius: 50%;
      background: var(--full-alarm-dot); box-shadow: 0 0 0 var(--corner-button-ring-width) var(--corner-button-bg);
    }
    .menu {
      position: absolute; width: min(var(--corner-menu-width), calc(100vw - 2 * var(--corner-button-gap))); padding: var(--space-8) 0;
      max-height: calc(100dvh - var(--corner-button-size) - 2 * var(--corner-button-gap) - var(--space-12) - env(safe-area-inset-top) - env(safe-area-inset-bottom));
      overflow: auto; overscroll-behavior: contain; outline: none;
      border-radius: var(--section-menu-radius); background: var(--corner-button-bg); color: var(--corner-button-fg); box-shadow: var(--shadow-overlay);
      font-size: var(--type-body-l-size); line-height: var(--type-body-l-line); font-weight: var(--weight-regular); text-align: start; ${keptLetters}
      animation: come var(--motion-effects);
    }
    .menu[hidden] { display: none; }
    :host([corner='br']) .menu { bottom: calc(100% + var(--space-12)); right: 0; }
    :host([corner='bl']) .menu { bottom: calc(100% + var(--space-12)); left: 0; }
    :host([corner='tr']) .menu { top: calc(100% + var(--space-12)); right: 0; }
    :host([corner='tl']) .menu { top: calc(100% + var(--space-12)); left: 0; }
    @keyframes come { from { opacity: 0; } }
    .title { margin: 0; padding: var(--space-8) var(--space-20) var(--space-4); color: var(--corner-menu-title); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); }
    .item {
      all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: var(--space-12); margin: 0 var(--space-8); width: calc(100% - 2 * var(--space-8));
      min-height: var(--target-min); padding: var(--space-8) var(--space-12); border-radius: var(--corner-menu-current-round); -webkit-tap-highlight-color: transparent;
      --icon-size: var(--icon-l);
    }
    .item:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .item[aria-current] { background: var(--corner-menu-current-bg); color: var(--corner-menu-current-fg); }
    .item[aria-current]:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--corner-menu-current-bg)); }
    .item:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: calc(-1 * var(--focus-width)); }
    .unlisted > * { opacity: var(--state-stale); }
    /* on its own ground those letters would be too faint */
    .unlisted[aria-current] > * { opacity: 1; }
    .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    hr { height: 0; margin: var(--space-8) var(--space-16); border: 0; border-top: var(--section-menu-divider) solid currentColor; opacity: var(--state-disabled-content); }
  `];

  /** The focus goes to the button, for who left the widget with a key: it is shown, as this page knows nothing of a key pressed in a frame. */
  focusButton(): void {
    this.button?.focus({ focusVisible: true });
  }

  /** Closes the menu, as a tap beside it does. */
  dismiss(): void {
    if (this.open) this.close();
  }

  /** How large the button is and how far it lies from the edges, in pixels, for what a widget leaves free there. */
  box(): { size: number; gap: number } {
    const style = getComputedStyle(this);
    const [size, gap] = ['--corner-button-size', '--corner-button-gap'].map((name) => Number.parseFloat(style.getPropertyValue(name)) || 0) as [number, number];
    return { size, gap };
  }

  private get button(): HTMLButtonElement | null {
    return this.shadowRoot?.querySelector<HTMLButtonElement>('.button') ?? null;
  }

  /** Whether something is one of its pieces, also inside one of those. */
  private holds(node: Node): boolean {
    const root = node.getRootNode();
    return root === this.shadowRoot || (root instanceof ShadowRoot && this.holds(root.host));
  }

  /** In a frame that fills the screen a finger has nothing to scroll: the browser would go back a page with it, or load this one again. */
  override connectedCallback(): void {
    super.connectedCallback();
    document.documentElement.style.setProperty('overscroll-behavior', 'none');
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.documentElement.style.removeProperty('overscroll-behavior');
    this.open = false;
    this.watch();
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('open')) this.watch();
  }

  /**
   * While the menu is open: a press on what lies over it closes it, and so does Tab that goes on into a frame. A frame that
   * takes the focus itself does not, or a widget could keep somebody from ever leaving it: the focus comes back.
   */
  private watch(): void {
    this.watching?.abort();
    this.watching = null;
    if (!this.open || !this.isConnected) return;
    this.watching = new AbortController();
    const { signal } = this.watching;
    let tabbed = -Infinity;
    let times = 0;
    let had: HTMLElement | null = this.button;
    window.addEventListener('pointerdown', (event) => { if (!event.composedPath().includes(this)) this.open = false; }, { capture: true, signal });
    window.addEventListener('keydown', ({ key }) => { tabbed = key === 'Tab' ? performance.now() : -Infinity; }, { capture: true, signal });
    // a Tab that brought the focus to one of its own pieces led nowhere else
    this.shadowRoot!.addEventListener('focusin', (event) => { [had, tabbed] = [event.target as HTMLElement, -Infinity]; }, { signal });
    window.addEventListener('blur', () => {
      if (performance.now() - tabbed < TAB_MS) { this.open = false; return; }
      setTimeout(() => {
        if (signal.aborted || times >= BACK_TIMES || !(deepActiveElement() instanceof HTMLIFrameElement)) return;
        times += 1;
        had?.focus();
      }, BACK_MS);
    }, { signal });
  }

  /** Closes the menu with the focus on the button, before what stood in it goes. */
  private close(): void {
    this.button?.focus();
    this.open = false;
  }

  private toggle(): void {
    // a browser that gives a button no focus with a tap would not hear the keys after it
    this.button?.focus();
    this.open = !this.open;
  }

  private go(go: CornerGo): void {
    this.close();
    this.dispatchEvent(new CustomEvent('corner-go', { detail: { go }, bubbles: true, composed: true }));
  }

  private onKey(event: KeyboardEvent): void {
    if (!this.open || event.ctrlKey || event.altKey || event.metaKey) return;
    const stops = [...this.shadowRoot!.querySelectorAll<HTMLElement | MhKioskLock>('.item, mh-kiosk-lock')];
    const at = stops.findIndex((stop) => event.composedPath().includes(stop));
    const last = stops.length - 1;
    const next = new Map([['ArrowDown', at === last ? 0 : at + 1], ['ArrowUp', at <= 0 ? last : at - 1], ['Home', 0], ['End', last]]).get(event.key);
    if (next === undefined && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (next === undefined) this.close();
    else stops[next]?.focus();
  }

  /** What an item is called: a dashboard has a name, the rest is what the bars call it. */
  private nameOf({ go, name }: CornerItem): string {
    return typeof go === 'object' || go === 'lock' ? name : this.t(`nav.${go}`);
  }

  private item(item: CornerItem) {
    const name = this.nameOf(item);
    const outside = item.seeThrough ? this.t('nav.notInBar', { name }) : nothing;
    return html`<button type="button" class="item ${item.seeThrough ? 'unlisted' : ''}" aria-current=${item.current ? 'page' : nothing} aria-label=${outside} title=${outside}
      @click=${() => this.go(item.go)}><mh-icon name=${item.icon} ?filled=${item.current}></mh-icon><span class="name">${name}</span>${item.current ? html`<mh-icon name="check"></mh-icon>` : nothing}</button>`;
  }

  private renderItems() {
    const { t, items } = this;
    return html`<p class="title" id="boards">${t('corner.boards')}</p>
      <div role="group" aria-labelledby="boards">${items.boards.map((item) => this.item(item))}</div>
      ${items.rest.length > 0 ? html`<hr>` : nothing}
      ${items.rest.map((item) => (item.go === 'lock' ? html`<mh-kiosk-lock bar="menu" .t=${t} @kiosk-held=${() => this.close()}></mh-kiosk-lock>` : this.item(item)))}`;
  }

  override render() {
    const { t, open } = this;
    return html`${open ? html`<div class="beside" @click=${() => this.close()}></div>` : nothing}<div class="place" @keydown=${(event: KeyboardEvent) => this.onKey(event)}>
      <button type="button" class="button" aria-label=${t(open ? 'corner.close' : this.alarm ? 'corner.openAlarm' : 'corner.open')} aria-expanded=${open ? 'true' : 'false'} aria-controls="menu"
        @click=${() => this.toggle()}><mh-icon name=${open ? 'close' : 'dashboard'}></mh-icon>${this.alarm ? html`<span class="dot"></span>` : nothing}</button>
      <nav class="menu" id="menu" aria-label=${t('nav.label')} tabindex="-1" ?hidden=${!open}>${open ? this.renderItems() : nothing}</nav>
    </div>`;
  }
}

if (!customElements.get('mh-corner-button')) customElements.define('mh-corner-button', MhCornerButton);

declare global {
  interface HTMLElementTagNameMap { 'mh-corner-button': MhCornerButton }
}
