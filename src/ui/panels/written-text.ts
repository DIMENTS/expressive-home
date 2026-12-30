import { css, html, nothing, type LitElement, type TemplateResult } from 'lit';
import { checkLength } from '../../value-text/errors';
import { fromField, toField, usedSlots, type FieldText } from '../../value-text/fields';
import { parseValueText, tagsOf, type Place } from '../../value-text/parse';
import type { Slots, ValuePlace, ValueText } from '../../value-text/types';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { scopeFor, type TextUse } from '../parts/filled-text';
import './value-slots';
import './value-text-field';

/** On a sheet, which has the colour of the buttons under a field: there they get that of the field. */
export const onSheetStyles = css`
  mh-value-text-field { --chip-bg: var(--field-bg); --chip-fg: var(--field-fg); }
`;

/** A device that is being chosen: for a name in the text or a new one, which comes `at` a place in it; `typing` when it was asked for there. */
interface Picking { name: string | null; at: Place | null; typing: boolean }

/** What to store of a text: a plain name without values, or a text with values, next to which the plain name stays what it was. */
export interface Kept { plain: string | null; value: ValueText | null }

/** How its field looks in the window it is in. */
export interface FieldLook {
  label: string; hideLabel?: boolean; icon?: IconName; placeholder?: string; help?: string;
  /** Enter makes a new line. */
  paragraphs?: boolean;
  /** Every letter is stored as it is typed. */
  direct?: boolean;
}

interface Options {
  ctx: () => UiContext;
  place: ValuePlace;
  /** At most this many characters without values; absent when that makes no difference. */
  plainMax?: number;
  /** What the text can say besides the time, the house and its devices. */
  facts?: TextUse['facts'];
  /** The device it is about, where that is one and no other. */
  own?: TextUse['own'];
  /** Another text or another device. */
  changed?: () => void;
  /** Enter in the field. */
  submit?: () => void;
}

const samePlain = (a: string | null, b: string | null): boolean => (a ?? '').trim() === (b ?? '').trim();

function sameValue(a: ValueText | null | undefined, b: ValueText | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  const [mine, other] = [a.slots ?? {}, b.slots ?? {}];
  const names = Object.keys(mine);
  return a.text === b.text && names.length === Object.keys(other).length
    && names.every((name) => mine[name]!.deviceId === other[name]?.deviceId && mine[name]!.capabilityId === other[name]?.capabilityId);
}

/**
 * A text with values while it is written in a window: its field, the devices in it, and the choice of one, which that
 * window shows in the place of everything else for as long as `picking` is there. The field stays on the page then, out
 * of sight, so that the caret is where it was.
 */
export class WrittenText {
  text = '';
  slots: Slots = {};
  picking: Picking | null = null;
  /** It has a value in it: from the first that is whole until the last is gone, also while that one is typed anew. */
  valued = false;
  private readonly host: LitElement;
  private readonly options: Options;
  /** What was stored when it was last looked at. */
  private stored: Kept = { plain: null, value: null };

  constructor(host: LitElement, options: Options) {
    this.host = host;
    this.options = options;
  }

  /** Begins with what is stored: a text with values, or else the plain name. */
  begin(plain: string | null, value: ValueText | null = null): void {
    this.stored = { plain, value };
    this.picking = null;
    this.valued = false;
    this.write(toField(plain, value ?? undefined));
  }

  /**
   * For a window that stores as it is written: goes on with what is there for as long as that is what is stored, or
   * could not be, and begins again with what comes from elsewhere, such as from a step back.
   */
  follow(plain: string | null, value: ValueText | null = null): void {
    const before = this.stored;
    this.stored = { plain, value };
    const { kept } = this;
    const written = kept !== null && (value ? sameValue(kept.value ?? this.whole, value) : kept.value === null && samePlain(kept.plain, plain));
    if (!written && !(samePlain(before.plain, plain) && sameValue(before.value, value))) this.begin(plain, value);
  }

  private write({ text, slots }: FieldText): void {
    const tags = tagsOf(text);
    this.text = text;
    this.slots = slots;
    this.valued = tags.some(({ closed }) => closed) || (this.valued && tags.length > 0);
  }

  /** Null while it cannot be read or is too long, so that nothing is stored. */
  get kept(): Kept | null {
    const { ctx, place, plainMax = 0 } = this.options;
    const kept = fromField(this.text, this.slots);
    return kept && checkLength(this.text, place, plainMax, ctx().t) === null ? kept : null;
  }

  /** The same where no plain name stands beside it: the text itself, or null when nothing is written. */
  get whole(): ValueText | null {
    const { text } = this;
    const slots = this.used;
    return text.trim() === '' ? null : { text, ...(Object.keys(slots).length > 0 ? { slots } : {}) };
  }

  private get used(): Slots {
    return usedSlots(parseValueText(this.text), this.slots);
  }

  get use(): TextUse {
    const { place, facts, own } = this.options;
    return { value: { text: this.text, slots: this.used }, place, ...(facts ? { facts } : {}), ...(own ? { own } : {}) };
  }

  // --- where the focus goes ---------------------------------------------------------------------------------------------

  private find<K extends 'mh-value-text-field' | 'mh-value-slots' | 'mh-slot-picker'>(tag: K): HTMLElementTagNameMap[K] | null {
    return this.host.renderRoot.querySelector<HTMLElementTagNameMap[K]>(`${tag}[data-text="${this.options.place}"]`);
  }

  /** The window around it takes the focus itself when it opens or shows something else. */
  private async drawn(): Promise<void> {
    await this.host.updateComplete;
    await this.host.renderRoot.querySelector<HTMLElementTagNameMap['mh-dialog' | 'mh-sheet']>('mh-dialog, mh-sheet')?.updateComplete;
  }

  /** To the text, where its caret was or at that place, once the window shows it. */
  async focus(caret?: number): Promise<void> {
    await this.drawn();
    const field = this.find('mh-value-text-field');
    await field?.updateComplete;
    if (caret === undefined) field?.focus();
    else field?.focusAt(caret);
  }

  // --- choosing a device ------------------------------------------------------------------------------------------------

  private async pick(picking: Picking): Promise<void> {
    this.picking = picking;
    this.host.requestUpdate();
    await this.drawn();
    await this.find('mh-slot-picker')?.focusFirst();
  }

  /** Back to the text, or to the row it was about for as long as there are rows. */
  private async unpick(name: string | null, caret: number | undefined): Promise<void> {
    const typing = this.picking?.typing === true;
    this.picking = null;
    this.host.requestUpdate();
    await this.drawn();
    const rows = this.find('mh-value-slots');
    if (typing || caret !== undefined || !rows) await this.focus(caret);
    else await rows.focusOn(name);
  }

  /** One step back, from the button of the window; false when no device is being chosen. */
  back(): boolean {
    const picker = this.find('mh-slot-picker');
    picker?.back();
    return picker !== null;
  }

  // --- drawing ----------------------------------------------------------------------------------------------------------

  private changed(next: FieldText): void {
    this.write(next);
    this.host.requestUpdate();
    this.options.changed?.();
  }

  renderField({ label, hideLabel = false, icon, placeholder = '', help = '', paragraphs = false, direct = false }: FieldLook, now: Date): TemplateResult {
    const { ctx: of, place, plainMax = 0, submit } = this.options;
    const ctx = of();
    return html`<mh-value-text-field data-text=${place} place=${place} label=${label} ?hideLabel=${hideLabel} icon=${icon ?? ''} placeholder=${placeholder} help=${help} plainMax=${plainMax}
      ?paragraphs=${paragraphs} ?direct=${direct} .t=${ctx.t} .text=${this.text} .scope=${scopeFor(ctx, this.use, now)}
      @input=${(e: CustomEvent<{ text: string }>) => { e.stopPropagation(); this.changed({ text: e.detail.text, slots: this.slots }); }}
      @check=${(e: Event) => e.stopPropagation()}
      @submit=${(e: Event) => { e.stopPropagation(); submit?.(); }}
      @pick-device=${(e: CustomEvent<{ at: Place }>) => { e.stopPropagation(); void this.pick({ name: null, at: e.detail.at, typing: true }); }}></mh-value-text-field>`;
  }

  /** The devices in the text, each with a button to change it, and one to add another. */
  renderSlots(): TemplateResult {
    return html`<mh-value-slots data-text=${this.options.place} .ctx=${this.options.ctx()} .text=${this.text} .slots=${this.slots}
      @pick-slot=${(e: CustomEvent<{ name: string | null }>) => { e.stopPropagation(); void this.pick({ name: e.detail.name, at: this.find('mh-value-text-field')?.spot ?? null, typing: false }); }}></mh-value-slots>`;
  }

  /** `short` is for a dialog, where the devices scroll by themselves. */
  renderPicker(short = false): TemplateResult | typeof nothing {
    const { picking } = this;
    if (!picking) return nothing;
    return html`<mh-slot-picker data-text=${this.options.place} ?short=${short} .ctx=${this.options.ctx()} .text=${this.text} .slots=${this.slots} .name=${picking.name} .at=${picking.at}
      @slots=${(e: CustomEvent<FieldText>) => { e.stopPropagation(); this.changed(e.detail); }}
      @back=${(e: CustomEvent<{ name: string | null; caret?: number }>) => { e.stopPropagation(); void this.unpick(e.detail.name, e.detail.caret); }}></mh-slot-picker>`;
  }
}
