import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { t as dutch, type Translate } from '../../i18n';
import { builtInWidget, type OwnLookup } from '../../widgets/catalog';
import { KEPT_MS } from '../../widgets/store-local';
import type { StoreClient, StoreInfo, StoreManage } from '../../widgets/stores';
import type { MhButton } from '../parts/button';
import { deepActiveElement } from '../parts/focus-trap';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles } from './panel-styles';
import '../parts/button';
import '../parts/icon';
import '../parts/note';

const DAY = 86_400_000;
const KILO = 1024;

/** On how many dashboards a store stands, in words. */
export const standsOn = ({ boards }: StoreInfo, t: Translate): string => t(boards === 0 ? 'stores.unused' : boards === 1 ? 'stores.onOne' : 'stores.on', { n: boards });
/** What a store is called: by its own name, else by that of its widget. */
export const storeName = ({ name, widget }: StoreInfo, t: Translate, ownName: OwnLookup): string => name.trim() || widgetOf(widget, t, ownName);

function widgetOf(widget: string, t: Translate, ownName: OwnLookup): string {
  const builtIn = builtInWidget(widget);
  return builtIn ? t(builtIn.name) : ownName(widget) ?? t('widget.unnamed');
}

/** "22 december"; of another year with the year. */
export function dayOf(time: number, t: Translate): string {
  const date = new Date(time);
  const year = date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' as const };
  return new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', ...year }).format(date);
}

/** The time of day, "14:32", for what was changed on the same day. */
export const timeOf = (time: number, t: Translate): string => new Intl.DateTimeFormat(t.locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(time));

/**
 * In the settings: what the widgets keep, a row for each store. One can be taken away, after a question (`ask`), and put
 * back for as long as it is still there. What the hub makes of that comes back in `infos`.
 */
export class MhStoresSection extends LitElement {
  static override properties = {
    t: { attribute: false },
    infos: { attribute: false },
    where: { type: String },
    may: { type: Boolean },
    nameOf: { attribute: false },
    ask: { attribute: false },
    manage: { attribute: false },
    busy: { state: true },
    trouble: { state: true },
  };

  declare t: Translate;
  declare infos: readonly StoreInfo[];
  /** Kept on the hub, on a page at home or away from it, or only in this browser. */
  declare where: 'home' | 'away' | 'here';
  /** Whether this device may take one away here. */
  declare may: boolean;
  /** The name of an own widget. */
  declare nameOf: OwnLookup;
  /** The question before one is taken away; true when it was answered yes. */
  declare ask: (info: StoreInfo) => Promise<boolean>;
  declare manage: StoreClient['manage'];
  /** The store that is being changed, by its id. */
  declare busy: string | null;
  /** Why the last change was not made. */
  declare trouble: string | null;
  /** What was done, while the list does not show it yet; `lists`: how many may come, as the first can be one that was asked before it. */
  private expected: { op: StoreManage; lists: number } | null = null;

  constructor() {
    super();
    this.t = dutch;
    this.infos = [];
    this.where = 'home';
    this.may = false;
    this.nameOf = () => undefined;
    this.ask = async () => false;
    this.manage = async () => 'refused';
    this.busy = null;
    this.trouble = null;
  }

  static override styles = [sharedStyles, panelStyles, css`
    :host { display: block; }
    .row > mh-icon { color: var(--c-on-surface-variant); --icon-size: var(--icon-l); }
    .row > mh-button { flex: none; }
    .label { overflow-wrap: anywhere; }
    .help { margin: var(--space-8) 0 0 var(--space-16); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
    mh-note { margin-top: var(--space-8); }
  `];

  protected override updated(changed: PropertyValues<this>): void {
    const { expected } = this;
    if (!changed.has('infos') || !expected) return;
    expected.lists -= 1;
    if (expected.lists === 0 || this.shows(expected.op)) void this.finish();
  }

  private shows(op: StoreManage): boolean {
    const info = this.infos.find(({ id }) => id === this.busy);
    return !info || (info.removed !== undefined) === ('remove' in op);
  }

  /** The button can be used again. It has the focus once more, unless somebody went on to something else. */
  private async finish(): Promise<void> {
    const id = this.busy;
    this.expected = this.busy = null;
    await this.updateComplete;
    const button = this.shadowRoot?.querySelector<MhButton>(`mh-button[data-store="${id}"]`);
    await button?.updateComplete;
    const active = deepActiveElement();
    if (active === null || active === document.body || active.matches('[role="dialog"]')) button?.focus();
  }

  private async change(id: string, op: StoreManage): Promise<void> {
    if (this.busy !== null) return;
    [this.busy, this.trouble] = [id, null];
    const said = await this.manage(op);
    if (said === 'ok') {
      if (this.shows(op)) return this.finish();
      this.expected = { op, lists: 2 };
      return;
    }
    this.trouble = this.t(this.where === 'here' ? 'stores.failedHere' : said === 'refused' ? 'stores.atHome' : 'stores.failed');
    await this.finish();
  }

  private async takeAway(info: StoreInfo): Promise<void> {
    if (this.busy === null && await this.ask(info)) await this.change(info.id, { remove: info.id });
  }

  /** What there is to know of it beside its name: a line about what it is, and one about how it stands. */
  private linesOf(info: StoreInfo): string[] {
    const { t } = this;
    const { widget, bytes, changed, removed, unreadable, missing, disk } = info;
    const about = [
      info.name.trim() ? widgetOf(widget, t, this.nameOf) : null,
      unreadable || missing ? null : t('stores.size', { size: bytes === 0 ? 0 : Math.max(1, Math.round(bytes / KILO)) }),
      changed === null ? null : t('stores.changed', { when: dayOf(changed, t) }),
    ];
    if (removed !== undefined) {
      // by the clock of who keeps it, and that of this device can be another
      const n = Math.min(Math.max(Math.ceil((removed + KEPT_MS - Date.now()) / DAY), 1), KEPT_MS / DAY);
      return [about.filter(Boolean).join(' · '), t(n === 1 ? 'stores.removedOne' : 'stores.removed', { n })];
    }
    const trouble = unreadable ? t('stores.unreadable') : missing ? t('stores.missing') : disk ? t('stores.disk') : null;
    return [about, [trouble, standsOn(info, t)]].map((parts) => parts.filter(Boolean).join(' · '));
  }

  private renderButton(info: StoreInfo, name: string) {
    const { t } = this;
    if (!this.may) return nothing;
    const back = info.removed !== undefined;
    return html`<mh-button data-store=${info.id} variant="tonal" small ?busy=${this.busy === info.id}
      label=${back ? `${name}, ${t('stores.restore')}` : t('stores.removeLabel', { name })}
      @click=${() => { void (back ? this.change(info.id, { restore: info.id }) : this.takeAway(info)); }}>${t(back ? 'stores.restore' : 'stores.remove')}</mh-button>`;
  }

  private renderRow(info: StoreInfo) {
    const name = storeName(info, this.t, this.nameOf);
    return html`<div class="row" role="listitem"><mh-icon name=${builtInWidget(info.widget)?.icon ?? 'widgets'}></mh-icon>
      <span class="label">${name}${this.linesOf(info).map((line) => (line === '' ? nothing : html`<small>${line}</small>`))}</span>
      ${this.renderButton(info, name)}</div>`;
  }

  override render() {
    const { t } = this;
    const nameOf = (info: StoreInfo): string => storeName(info, t, this.nameOf);
    const infos = [...this.infos].sort((a, b) => nameOf(a).localeCompare(nameOf(b), t.locale) || (a.id < b.id ? -1 : 1));
    return html`<section><h3>${t('stores.title')}</h3>
      <div class="rows" role="list" aria-label=${t('stores.title')}>${repeat(infos, ({ id }) => id, (info) => this.renderRow(info))}</div>
      ${this.trouble === null ? nothing : html`<mh-note icon="error" tone="error" role="alert">${this.trouble}</mh-note>`}
      ${this.may ? nothing : html`<p class="help">${t('stores.atHome')}</p>`}</section>`;
  }
}

if (!customElements.get('mh-stores-section')) customElements.define('mh-stores-section', MhStoresSection);

declare global {
  interface HTMLElementTagNameMap { 'mh-stores-section': MhStoresSection }
}
