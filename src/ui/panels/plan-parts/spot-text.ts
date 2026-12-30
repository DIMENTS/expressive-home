import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { isDeviceTile, type DeviceTileSpec } from '../../../dashboard/types';
import { spotAt } from '../../../plan/parts';
import { limitView } from '../../../smart/limit-view';
import { tileView } from '../../model/tile-view';
import { FilledTexts, scopeFor, type OwnFacts } from '../../parts/filled-text';
import { onSheetStyles, WrittenText } from '../written-text';
import { PlanPanelPart } from './part';

// A text of ones own under a point, with values in it: of its own device and the time, so there is no device to choose.

/** Whether it can be chosen for what stands under a point. */
export const SPOT_TEXT: boolean = true;

export class MhPlanSpotText extends PlanPanelPart {
  static override styles = [...PlanPanelPart.styles, onSheetStyles];

  /** What is written, and for which point. */
  private writing: { of: string; text: WrittenText } | null = null;
  private readonly texts = new FilledTexts(this, { ctx: () => this.ctx ?? undefined, uses: () => (this.writing ? [this.writing.text.use] : []) });

  protected override willUpdate(changes: PropertyValues): void {
    super.willUpdate(changes);
    const { ctx, now, thing, point, writing } = this;
    if (!ctx || !now || !point?.spec || thing?.kind !== 'point') return;
    const label = spotAt(now, thing.id)?.spot.label ?? null;
    if (writing?.of === thing.id) {
      writing.text.follow(null, label);
      return;
    }
    // a flow has no values, so there it is only about the time
    const text = new WrittenText(this, { ctx: () => this.ctx!, place: 'plan', changed: () => { this.store(); }, ...(isDeviceTile(point.spec) ? { own: () => this.ownFacts() } : {}) });
    text.begin(null, label);
    this.writing = { of: thing.id, text };
  }

  private ownFacts(): OwnFacts {
    const { store, busy, smart, t } = this.ctx!;
    const spec = this.point!.spec as DeviceTileSpec;
    const device = store.getDevice(spec.deviceId);
    return { spec, device, view: limitView(tileView(spec, device, t, busy(spec.deviceId)), spec, device, smart?.tile(spec.id), t) };
  }

  /** With every letter; not while it cannot be read or is too long. */
  private store(): void {
    const { of, text } = this.writing!;
    if (text.kept) this.tell('plan-spot', { change: { label: text.whole ?? undefined }, group: `plan:label:${of}` });
  }

  override render(): TemplateResult | typeof nothing {
    const { ctx, point, writing, texts: { now } } = this;
    if (!ctx || !point || !writing) return nothing;
    const { t } = ctx;
    const { text } = writing;
    const [example] = scopeFor(ctx, text.use, now).names();
    return html`<div>${text.renderField({ label: t('plan.own.label'), help: t('plan.own.text', { value: `{${example!.name}}` }), direct: true }, now)}
      ${point.real ? html`<p class="help">${t('plan.own.real')}</p>` : nothing}</div>`;
  }
}

if (!customElements.get('mh-plan-spot-text')) customElements.define('mh-plan-spot-text', MhPlanSpotText);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-spot-text': MhPlanSpotText }
}
