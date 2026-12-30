import { html, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { setPart, type PartChange } from '../../../plan/draw';
import type { PlanNow } from '../../../plan/parts';
import { textOf } from '../../../plan/read';
import { PLAN_LIMITS, type PlanText } from '../../../plan/types';
import { changed, PlanPanelPart, type PlanChange } from './part';
import '../../parts/choice-group';
import '../../parts/text-field';

// The words of a text on the plan, and how large they are.

const SIZES = ['small', 'normal', 'large'] as const;
/** What is typed in, for `fields`. */
const WORDS = 'words';

export class MhPlanWordsPart extends PlanPanelPart {
  private get text(): PlanText | undefined {
    const { now, thing } = this;
    return thing?.kind === 'text' ? now?.view.floors.find(({ id }) => id === this.floor)?.texts.find(({ id }) => id === thing.id) : undefined;
  }

  private with(from: PlanNow, id: string, change: PartChange<'text'>): PlanChange {
    return changed(from, setPart(from.view, this.floor, { kind: 'text', id }, change, from.spots));
  }

  private put(id: string, text: string): void {
    this.fields.type(WORDS, text, (from) => this.with(from, id, { text }));
  }

  /** With nothing to read in it the text would be gone, and this field with it: that waits until somebody leaves it so. */
  private onInput(event: CustomEvent<{ value: string }>, id: string): void {
    event.stopPropagation();
    const { value } = event.detail;
    if (textOf(value) === '') this.fields.type(WORDS, value, null);
    else this.put(id, value);
  }

  private leave(id: string): void {
    const typed = this.fields.typed(WORDS);
    if (typed !== null && textOf(typed) === '') this.put(id, '');
    this.fields.leave();
  }

  /** The field goes, or is for another text from now on: that leaves it as well, and not every browser says so. `now`: how the plan is by then. */
  leaveField(now: PlanNow): void {
    if (!this.thing) return;
    this.now = now;
    this.leave(this.thing.id);
  }

  /** While another window has the keys the field is not left: they come back to it. */
  private onOut(event: Event, id: string): void {
    if (this.shadowRoot!.activeElement !== event.currentTarget) this.leave(id);
  }

  override render(): TemplateResult | typeof nothing {
    const { ctx, text } = this;
    if (!ctx || !text) return nothing;
    const { t } = ctx;
    const { id, size = 'normal' } = text;
    const [label, sizes] = [t('plan.words.label'), t('plan.words.size')];
    return html`<section><h3>${label}</h3><mh-text-field label=${label} hideLabel icon="edit" maxlength=${PLAN_LIMITS.text} .value=${this.fields.typed(WORDS) ?? text.text}
        @input=${(event: CustomEvent<{ value: string }>) => { this.onInput(event, id); }} @submit=${(event: Event) => { event.stopPropagation(); this.leave(id); }}
        @focusout=${(event: Event) => { this.onOut(event, id); }}></mh-text-field></section>
      <section><h3>${sizes}</h3><mh-choice-group wrap label=${sizes} .value=${live(size)} .options=${SIZES.map((one) => ({ id: one, label: t(`plan.size.${one}`) }))}
        @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.pick(id, event.detail.value as (typeof SIZES)[number]); }}></mh-choice-group></section>`;
  }

  private pick(id: string, size: (typeof SIZES)[number]): void {
    const { now } = this;
    if (now) this.tell('plan-draw', { drawn: setPart(now.view, this.floor, { kind: 'text', id }, { size: size === 'normal' ? null : size }, now.spots) });
  }
}

if (!customElements.get('mh-plan-words-part')) customElements.define('mh-plan-words-part', MhPlanWordsPart);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-words-part': MhPlanWordsPart }
}
