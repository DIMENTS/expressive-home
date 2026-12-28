import { css, html, LitElement, nothing } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import { widgetName } from '../../widgets/catalog';
import type { ReadState } from '../../widgets/live-reads';
import { personName, personState, shownPeople, stateWord, type Person } from '../../widgets/people';
import { timeText } from '../../i18n/format';
import type { UiContext } from '../app/context';
import { personCircle, personStyles } from '../tiles/people-face';
import { panelStyles } from './panel-styles';
import { readSay } from '../tiles/read-say';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/sheet';

/**
 * The window of a Who's home widget: everyone it shows, each a row with their circle, name and word, and when that was
 * read. It opens with a tap on the tile, also when everyone fits there, and reads the users only while it is open.
 */
export class MhPeoplePanel extends LitElement {
  static override properties = { ctx: { attribute: false }, spec: { attribute: false }, read: { state: true } };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec | null;
  declare read: ReadState<Person[]> | null;
  private stops: (() => void)[] = [];

  static override styles = [sharedStyles, panelStyles, personStyles, css`
    :host { display: contents; }
    .row { --person-cut: var(--sheet-row-bg); }
    .row .text { display: grid; flex: 1; min-width: 0; }
    .row .name { overflow-wrap: anywhere; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
    .row .word { color: var(--c-on-surface-variant); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    .stale { opacity: var(--state-disabled-content); }
    .say { margin: 0; color: var(--c-on-surface-variant); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .help { margin: var(--space-16) var(--space-4) 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = null;
    this.read = null;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopListening();
  }

  private stopListening(): void {
    for (const stop of this.stops) stop();
    this.stops = [];
  }

  protected override willUpdate(): void {
    const open = this.spec !== null && this.ctx !== undefined && this.isConnected;
    if (!open) { this.stopListening(); this.read = null; return; }
    const source = this.ctx.widgets?.people;
    if (this.stops.length > 0 || !source) return;
    this.stops = [source.listen((state) => { this.read = state; })];
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  /** What the window says when there is nobody to show. */
  private said(): string | null {
    const { t } = this.ctx;
    const read = this.read;
    if (!read || (read.at === null && read.error === null)) return t('widget.reading');
    if (read.value === null) return readSay(read.error, 'peopleWidget', t, this.ctx.status().served ?? false)?.long ?? t('chip.offline');
    if (!read.value.some((person) => person.enabled)) return t('peopleWidget.none');
    return this.spec && shownPeople(read.value, this.spec.settings).length === 0 ? t('peopleWidget.choose') : null;
  }

  override render() {
    if (!this.ctx) return nothing;
    const { t } = this.ctx;
    const showSleep = this.spec?.settings['sleep'] !== false;
    const all = this.spec && this.read?.value ? shownPeople(this.read.value, this.spec.settings) : [];
    const said = this.said();
    const at = this.read?.at ?? null;
    return html`<mh-sheet .t=${t} ?open=${this.spec !== null} icon="group" heading=${this.spec ? this.spec.label ?? widgetName(this.spec, t) : t('widget.people')}
        @close=${(e: Event) => { e.stopPropagation(); this.close(); }}>
      ${said !== null ? html`<p class="say">${said}</p>` : html`<div class="rows${this.read?.error ? ' stale' : ''}">${all.map((person) => {
        const state = personState(person, showSleep);
        return html`<div class="row" part="person">${personCircle(person, state, t.locale)}<span class="text"><span class="name">${personName(person, t)}</span><span class="word">${stateWord(state, t)}</span></span></div>`;
      })}</div>`}
      ${at !== null && all.length > 0 ? html`<p class="help">${t('peopleWidget.updated', { time: timeText(new Date(at), t) })}</p>` : nothing}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-people-panel')) customElements.define('mh-people-panel', MhPeoplePanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-people-panel': MhPeoplePanel }
}
