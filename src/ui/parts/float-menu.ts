import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { t as dutch, type Translate } from '../../i18n';
import { pixels } from '../pixels';
import type { MenuGroup, MhMenu } from './menu';
import './menu';

/** The click that ends a press comes at once; after this long another click is another click. */
const SWALLOW_MS = 100;

/** What somebody asked for a menu, and has no answer to yet. */
interface Asked { anchor: HTMLElement; label: string; groups: MenuGroup[]; answer(id: string | null): void }

/** The press that closes a menu does nothing else: the click it ends in reaches nobody. */
function swallowClick(): void {
  const over = new AbortController();
  const stop = (): void => over.abort();
  const on = (type: string, listener: (event: Event) => void): void => window.addEventListener(type, listener, { capture: true, signal: over.signal });
  on('click', (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    stop();
  });
  on('pointerup', () => { setTimeout(stop, SWALLOW_MS); });
  for (const type of ['pointercancel', 'keydown']) on(type, stop);
}

/**
 * One menu for whoever stands in something that would cut a menu off, as a line in a tile or in a sheet: it lies over
 * everything but a message. `ask` opens it at an element and answers with the choice, or with null when it closed without one;
 * a second question closes the first. The focus goes back to the element. A tap beside it closes it and does nothing else.
 */
export class MhFloatMenu extends LitElement {
  static override properties = { t: { attribute: false }, open: { type: Boolean, reflect: true }, asked: { state: true } };
  /** The texts, in the language of the app; Dutch until the app sets it. */
  declare t: Translate;
  /** Set by `ask` and by what closes the menu. */
  declare open: boolean;
  private declare asked: Asked | null;
  private stop: AbortController | null = null;

  static override styles = [css`
    :host { display: contents; }
    /* without a size of its own: what is beside the menu stays free */
    .place { position: fixed; z-index: var(--layer-float-menu); top: var(--_y); left: var(--_x); }
    .edge { position: absolute; top: 0; right: 0; margin-top: var(--space-4); }
  `];

  constructor() {
    super();
    this.t = dutch;
    this.open = false;
    this.asked = null;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.close(null, false);
  }

  /** Opens a menu at an element. The answer comes within the tap that chose, so a field can still open the keyboard. */
  ask(anchor: HTMLElement, label: string, groups: MenuGroup[]): Promise<string | null> {
    this.close(null, false);
    if (!this.isConnected) return Promise.resolve(null);
    return new Promise((answer) => {
      this.asked = { anchor, label, groups, answer };
      this.open = true;
      this.listen();
    });
  }

  /** Closes it, as a tap beside it does. What it hangs from does not get the focus back when that is on its way out itself. */
  dismiss(back = true): void {
    this.close(null, back);
  }

  private close(id: string | null, back = true): void {
    const { asked } = this;
    if (!asked) return;
    this.stop?.abort();
    [this.stop, this.asked, this.open] = [null, null, false];
    if (back) asked.anchor.focus({ preventScroll: true });
    asked.answer(id);
  }

  private get menu(): MhMenu | null {
    return this.shadowRoot?.querySelector('mh-menu') ?? null;
  }

  private listen(): void {
    this.stop = new AbortController();
    const { signal } = this.stop;
    const beside = (event: Event): boolean => !event.composedPath().includes(this);
    window.addEventListener('pointerdown', (event) => {
      if (!beside(event)) return;
      swallowClick();
      this.close(null);
    }, { capture: true, signal });
    // what it hangs from can scroll away from under it, also in a sheet, that tells nobody
    window.addEventListener('wheel', (event) => { if (beside(event)) this.close(null); }, { capture: true, passive: true, signal });
    for (const type of ['resize', 'scroll']) window.addEventListener(type, () => this.follow(), { capture: true, signal });
  }

  /** Puts it at its element, and lets the menu see again what fits. */
  private follow(): void {
    const place = this.shadowRoot?.querySelector<HTMLElement>('.place');
    if (!place || !this.asked?.anchor.isConnected) return;
    const { right, bottom } = this.asked.anchor.getBoundingClientRect();
    place.style.setProperty('--_x', pixels(right));
    place.style.setProperty('--_y', pixels(bottom));
    // a new one looks where it stands by itself, as soon as it has drawn itself
    if (this.menu?.hasUpdated) this.menu.place();
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    // before the menu draws itself and looks where it stands
    if (changed.has('asked')) this.follow();
  }

  override render() {
    const { asked } = this;
    if (!asked) return nothing;
    return html`<div class="place" role="dialog" aria-modal="true" aria-label=${asked.label}><div class="edge">${keyed(asked, html`
      <mh-menu open .t=${this.t} label=${asked.label} .groups=${asked.groups} .anchor=${asked.anchor}
        @select=${(event: CustomEvent<{ id: string }>) => { event.stopPropagation(); this.close(event.detail.id); }}
        @close=${(event: Event) => { event.stopPropagation(); this.close(null); }}></mh-menu>`)}</div></div>`;
  }
}

if (!customElements.get('mh-float-menu')) customElements.define('mh-float-menu', MhFloatMenu);

declare global {
  interface HTMLElementTagNameMap { 'mh-float-menu': MhFloatMenu }
}
