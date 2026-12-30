import { css, html, nothing, type PropertyDeclarations, type PropertyValues, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import type { MessageKey } from '../../../i18n';
import { setCorner, setPart, swapKind, type Drawn, type PartChange, type PlanPart } from '../../../plan/draw';
import type { PlanNow } from '../../../plan/parts';
import type { PlanFloor, PlanPoint, PlanRoom, PlanShape } from '../../../plan/types';
import { cornersOf } from '../../../plan/walls';
import type { IconName } from '../../icons/icons';
import { newRoomName } from '../plan-floors';
import { lineChosen } from '../plan-tools/shape';
import { changed, heardAgain, PlanPanelPart } from './part';
import '../../parts/button';
import '../../parts/choice-group';
import '../../parts/icon';
import '../../parts/switch';

// The line of a shape, the corners of a shape or a room, and making the one of the other.

const LINES: readonly PlanShape['line'][] = ['wall', 'thin', 'dash'];

export class MhPlanShapePart extends PlanPanelPart {
  static override properties: PropertyDeclarations = { corner: { state: true }, said: { state: true } };
  static override styles = [...PlanPanelPart.styles, css`
    .which { display: flex; align-items: center; gap: var(--space-4); }
    .which h3 { flex: 1; min-width: 0; margin-block-end: 0; }
  `];

  /** Which one the fields are of; past the end it is the last. */
  private declare corner: number;
  /** The corner that was gone to, for a screen reader. */
  private declare said: string;

  /** What was chosen when it was drawn last, and which corner of that lights up in the drawing. */
  private shown = '';
  private marked = '';

  constructor() {
    super();
    this.corner = 0;
    this.said = '';
  }

  /** The shape or the room that is chosen, with its corners. */
  private get found(): { now: PlanNow; floor: PlanFloor; part: PlanPart & { kind: 'shape' | 'room' }; one: PlanShape | PlanRoom; corners: PlanPoint[]; at: number } | null {
    const { now, thing } = this;
    const floor = now?.view.floors.find(({ id }) => id === this.floor);
    if (!now || !floor || (thing?.kind !== 'shape' && thing?.kind !== 'room')) return null;
    const one = (thing.kind === 'shape' ? floor.shapes : floor.rooms).find(({ id }) => id === thing.id);
    if (!one) return null;
    const corners = cornersOf(one.shape);
    return { now, floor, part: { kind: thing.kind, id: thing.id }, one, corners, at: Math.min(this.corner, corners.length - 1) };
  }

  protected override willUpdate(changes: PropertyValues): void {
    super.willUpdate(changes);
    const shown = this.thing ? `${this.thing.kind} ${this.thing.id}` : '';
    if (shown !== this.shown) [this.shown, this.corner, this.said] = [shown, 0, ''];
    // it goes out by itself when something else is chosen
    const at = this.found?.at;
    const lit = `${shown} ${at}`;
    if (lit === this.marked || at === undefined) return;
    this.marked = lit;
    this.tell('plan-mark', { corner: at });
  }

  /** What was done to the drawing. `said`: what is heard when it could be done. False: it could not. */
  private draw(drawn: Drawn, said?: string): boolean {
    return this.tell('plan-draw', { drawn, said });
  }

  private cornerText(at: number, [x, y]: PlanPoint): string {
    return this.ctx!.t('plan.drew.corner', { n: at + 1, x, y });
  }

  private go(by: 1 | -1): void {
    const { corners, at } = this.found!;
    this.corner = (at + by + corners.length) % corners.length;
    this.said = heardAgain(this.said, this.cornerText(this.corner, corners[this.corner]!));
  }

  /** One in the middle of the side after it, and that is what the fields are of from then on. */
  private add(): void {
    const { now, part, corners, at } = this.found!;
    const [[x1, y1], [x2, y2]] = [corners[at]!, corners[(at + 1) % corners.length]!];
    const middle: PlanPoint = [Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2)];
    if (this.draw(setCorner(now.view, this.floor, part, at, 'add', now.spots), this.cornerText(at + 1, middle))) this.corner = at + 1;
  }

  private takeAway(): void {
    const { now, part, at } = this.found!;
    this.draw(setCorner(now.view, this.floor, part, at, 'remove', now.spots), this.ctx!.t('plan.drew.cornerBack', { n: at + 1 }));
  }

  /** `name`: what it is called from then on. */
  private swap(name: string): void {
    const { now, part } = this.found!;
    this.draw(swapKind(now.view, this.floor, part, name, now.spots), this.ctx!.t('plan.drew.added', { name }));
  }

  private renderLook({ id, line, fill }: PlanShape): TemplateResult {
    const { t } = this.ctx!;
    const [title, filled] = [t('plan.shape.line'), t('plan.shape.fill')];
    const set = (change: PartChange<'shape'>): void => { const { now } = this.found!; this.draw(setPart(now.view, this.floor, { kind: 'shape', id }, change, now.spots)); };
    return html`<section><h3>${title}</h3><mh-choice-group wrap label=${title} .value=${live(line)} .options=${LINES.map((one) => ({ id: one, label: t(`plan.shape.line.${one}`) }))}
        @change=${(event: CustomEvent<{ value: PlanShape['line'] }>) => { event.stopPropagation(); lineChosen(event.detail.value); set({ line: event.detail.value }); }}></mh-choice-group></section>
      <div class="row"><span class="label">${filled}</span><mh-switch label=${filled} .checked=${live(fill === true)}
        @change=${(event: CustomEvent<{ checked: boolean }>) => { event.stopPropagation(); set({ fill: event.detail.checked ? true : null }); }}></mh-switch></div>`;
  }

  private renderCorner({ corners, part, at }: NonNullable<typeof this.found>): TemplateResult {
    const { t } = this.ctx!;
    const [x, y] = corners[at]!;
    const to = (from: PlanNow, place: PlanPoint) => changed(from, setCorner(from.view, this.floor, part, at, place, from.spots));
    const button = (label: MessageKey, icon: IconName, click: () => void, variant: 'icon' | 'tonal') => {
      const text = t(label);
      return html`<mh-button variant=${variant} label=${variant === 'icon' ? text : ''} @click=${click}><mh-icon name=${icon}></mh-icon>${variant === 'icon' ? nothing : text}</mh-button>`;
    };
    return html`<div class="rows" role="group" aria-labelledby="which">
        <div class="which"><h3 id="which">${t('plan.shape.corner', { n: at + 1, count: corners.length })}</h3>
          ${button('plan.shape.cornerPrev', 'chevron_left', () => { this.go(-1); }, 'icon')}${button('plan.shape.cornerNext', 'chevron_right', () => { this.go(1); }, 'icon')}</div>
        <div class="fields">${this.fields.number(t('plan.place.x'), x, (from, value) => to(from, [value, y]), false, `corner ${at} x`)}${this.fields.number(t('plan.place.y'), y, (from, value) => to(from, [x, value]), false, `corner ${at} y`)}</div>
        <div class="ways">${button('plan.shape.cornerAdd', 'add', () => { this.add(); }, 'tonal')}${button('plan.shape.cornerRemove', 'remove', () => { this.takeAway(); }, 'tonal')}</div>
      </div><p class="unseen" role="status">${this.said}</p>`;
  }

  private renderSwap({ part: { kind }, floor }: NonNullable<typeof this.found>): TemplateResult {
    const { t } = this.ctx!;
    const shape = kind === 'shape';
    const name = shape ? newRoomName(floor, t) : t('plan.shape.name', { n: floor.shapes.length + 1 });
    return html`<div><div class="ways"><mh-button variant="tonal" @click=${() => { this.swap(name); }}><mh-icon name=${shape ? 'crop_square' : 'pentagon'}></mh-icon>${t(shape ? 'plan.shape.toRoom' : 'plan.shape.toShape')}</mh-button></div>
      ${shape ? nothing : html`<p class="help">${t('plan.shape.toShapeText')}</p>`}</div>`;
  }

  override render(): TemplateResult | typeof nothing {
    const { ctx, found } = this;
    if (!ctx || !found) return nothing;
    return html`${'line' in found.one ? this.renderLook(found.one) : nothing}${this.renderCorner(found)}${this.renderSwap(found)}`;
  }
}

if (!customElements.get('mh-plan-shape-part')) customElements.define('mh-plan-shape-part', MhPlanShapePart);

declare global {
  interface HTMLElementTagNameMap { 'mh-plan-shape-part': MhPlanShapePart }
}
