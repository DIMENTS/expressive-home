import { css, html, LitElement, nothing } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import type { ReadState } from '../../widgets/live-reads';
import { shownMoods, type Mood } from '../../widgets/moods';
import type { UiContext } from '../app/context';
import { MoodSetting, mayNotSetMoods, moodPill, moodPillStyles, moodTitle } from '../tiles/mood-face';
import { panelStyles } from './panel-styles';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/sheet';

/**
 * The window behind "+N" of a moods widget: all its moods, as the same pills that wrap, set the same way, guarded ones
 * held or asked about. It reads the moods and follows the devices only while it is open.
 */
export class MhMoodPanel extends LitElement {
  static override properties = { ctx: { attribute: false }, spec: { attribute: false }, read: { state: true } };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec | null;
  declare read: ReadState<Mood[]> | null;
  private stops: (() => void)[] = [];
  private readonly setting = new MoodSetting(this);

  static override styles = [sharedStyles, panelStyles, moodPillStyles, css`
    :host { display: contents; }
    .pills { padding: var(--space-4) 0; }
    .say { margin: 0; color: var(--c-on-surface-variant); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .help { margin: 0 var(--space-4); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--c-on-surface-variant); }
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
    if (this.stops.length > 0) return;
    const source = this.ctx.widgets?.moods;
    this.stops = [this.ctx.store.subscribeStructure(() => this.requestUpdate()), ...(source ? [source.listen((state) => { this.read = state; })] : [])];
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  override render() {
    if (!this.ctx) return nothing;
    const { t } = this.ctx;
    const moods = this.read?.value ?? [];
    const shown = this.spec ? shownMoods(moods, this.spec.settings) : [];
    const heading = this.spec ? moodTitle(this.ctx, this.spec, moods).name : t('widget.mood');
    const empty = this.read?.value ? (moods.length === 0 ? t('moodWidget.none') : t('moodWidget.noneHere')) : null;
    return html`<mh-sheet .t=${t} ?open=${this.spec !== null} icon="palette" heading=${heading} subheading=${heading === t('widget.mood') ? '' : t('widget.mood')}
        @close=${(e: Event) => { e.stopPropagation(); this.close(); }}>
      ${shown.length > 0
        ? html`<div class="pills${this.read?.error ? ' stale' : ''}">${shown.map((mood) => moodPill(this.ctx, mood, { done: this.setting.done === mood.id, spare: false, set: (held) => this.setting.set(mood, held) }))}</div>`
        : empty === null ? nothing : html`<p class="say">${empty}</p>`}
      ${shown.length > 0 && mayNotSetMoods(this.ctx) ? html`<p class="help">${t('moodWidget.noSetRight')}</p>` : nothing}
      <span class="unseen" role="status">${this.setting.said}</span>
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-mood-panel')) customElements.define('mh-mood-panel', MhMoodPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-mood-panel': MhMoodPanel }
}
