import { vi } from 'vitest';
import type { Section } from '../../src/dashboard/types';
import type { Device } from '../../src/homey/types';
import { createTranslate } from '../../src/i18n';
import { boardFromLayout } from '../../src/layout/board';
import { applyEdit, type LayoutEdit } from '../../src/layout/edit';
import type { HubLayout, SectionLayout, TileLayout } from '../../src/layout/types';
import { createUndoStack } from '../../src/layout/undo';
import { planBytes } from '../../src/plan/size';
import { PLAN_LIMITS, type PlanFloor, type PlanPoint, type PlanSpot, type PlanView } from '../../src/plan/types';
import type { UiContext } from '../../src/ui/app/context';
import type { MhPlanEditor } from '../../src/ui/panels/plan-editor';
import '../../src/ui/panels/plan-editor';
import type { PlanAskDetail, PlanEditDetail } from '../../src/ui/panels/plan-floors';
import { deepActiveElement } from '../../src/ui/parts/focus-trap';
import { cap, device } from './build';
import { deepAll, renderedText } from './deep';
import { board, hubLayout, ownSection, sensorTile, tileLayout } from './layout';
import { key, record } from './mount';
import { aFloor, aSpot, biggestPlan } from './plans';
import { fakeContext } from './ui-context';

/** Where the plan is on the page. A floor of 1000 by 400 is as large in pixels as in units there. */
export const [LEFT, TOP] = [20, 100];

export const lamp = (id: string, name: string, on = true): Device => device({
  id, name, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', value: on, setable: true }), cap('dim', { min: 0, max: 1, setable: true, value: 0.5 })],
});
export const lampTile = (id: string, deviceId: string, at?: PlanSpot[]): TileLayout =>
  tileLayout({ kind: 'light', id, deviceId, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, at ? { at } : {});

export const DEVICES: Device[] = [
  lamp('left', 'Leeslamp links'), lamp('right', 'Leeslamp rechts'), device({ id: 'boiler', name: 'Boiler', caps: [cap('measure_temperature', { value: 48, units: '°C' })] }),
  device({ id: 'lock', name: 'Voordeur', deviceClass: 'lock', caps: [cap('locked', { type: 'boolean', value: true, setable: true })] }),
];
export const TILES = (): TileLayout[] => [
  lampTile('t-left', 'left', [aSpot({ x: 228, y: 60, look: 'dot' })]), lampTile('t-right', 'right', [aSpot({ x: 400, y: 300, look: 'dot' })]), sensorTile('t-boiler', 'boiler'),
];
/** A room with a bed, beside it another one, a door between them, a word and a line around it all. */
export const FLOOR = (partial: Partial<PlanFloor> = {}): PlanFloor => aFloor('f-in', {
  rooms: [{ id: 'r-1', name: 'Slaapkamer', shape: { x: 100, y: 40, w: 400, h: 320 } }, { id: 'r-2', name: 'Hal', shape: { x: 500, y: 40, w: 200, h: 320 } }],
  shapes: [{ id: 's-1', shape: { x: 40, y: 20, w: 900, h: 360 }, line: 'wall', fill: true }],
  items: [{ id: 'i-1', kind: 'bed', x: 120, y: 120, w: 160, h: 100, turn: 0 }],
  doors: [{ id: 'o-1', kind: 'door', x1: 500, y1: 160, x2: 500, y2: 220, hinge: 'start', side: 1 }],
  texts: [{ id: 'x-1', x: 820, y: 200, text: 'Tuin' }],
  ...partial,
});

/** A plan that begins with this floor and has so many bytes free, and the tiles on it. */
export function nearlyFull(free: number, floor = FLOOR(), tiles = TILES()): { plan: PlanView; tiles: TileLayout[] } {
  const plan = biggestPlan();
  plan.floors.splice(5);
  plan.floors[0] = floor;
  const taken = () => planBytes(plan, tiles.map(({ at }) => at ?? []));
  for (let i = 0; i < 400 && taken() < PLAN_LIMITS.bytes - free - 200; i += 1) plan.floors[1 + (i % 4)]!.texts.push({ id: `y-${i % 4}-${i}`, x: 1000, y: 400, text: 'n'.repeat(PLAN_LIMITS.text) });
  const last = { id: 'y-last', x: 1000, y: 400, text: '' };
  plan.floors[1]!.texts.push(last);
  for (let more = PLAN_LIMITS.bytes - free - taken(); more > 0; more = PLAN_LIMITS.bytes - free - taken()) {
    if (last.text.length + more <= PLAN_LIMITS.text) last.text += 'n'.repeat(more);
    else plan.floors[1]!.name += 'n';
  }
  return { plan, tiles };
}

export interface EditorWay {
  plan?: PlanView; tiles?: TileLayout[]; devices?: Device[]; context?: (ctx: UiContext) => UiContext; props?: Partial<MhPlanEditor>;
  /** The other sections there are; and how large the place for the plan is. */
  others?: SectionLayout[]; room?: { w: number; h: number };
  /** Whoever holds the layout goes a step back when that is asked; without it nothing comes of it. */
  undoes?: boolean;
}

/** An editor whose changes are done to a layout, as whoever holds it does, and that shows what comes of that next. */
export async function planEditor({ plan = { floors: [FLOOR()] }, tiles = TILES(), devices = DEVICES, context = (ctx) => ctx, props = {}, others = [], room = { w: 1000, h: 640 }, undoes = false }: EditorWay = {}) {
  const sizes: ResizeObserverCallback[] = [];
  const watched = new Set<unknown>();
  vi.stubGlobal('ResizeObserver', class {
    constructor(tell: ResizeObserverCallback) { sizes.push(tell); }
    // told by `resize`
    observe(): void { watched.add(this); }
    unobserve(): void { /* nothing to stop */ }
    disconnect(): void { watched.delete(this); }
  });
  const place = { ...room };
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => place.w);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => place.h);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: HTMLElement) { return this.classList.contains('stage') ? new DOMRect(LEFT, TOP, 1000, 400) : new DOMRect(); });
  vi.spyOn(HTMLElement.prototype, 'setPointerCapture').mockImplementation(() => undefined);

  let layout: HubLayout = hubLayout([board('d-1', [ownSection('own:plan', tiles, { plan, name: 'Camper' }), ...others])]);
  const { ctx: bare, actions, store, flush } = fakeContext(devices);
  const ctx = context({ ...bare, t: createTranslate('nl') });
  const stored = (): SectionLayout => layout.dashboards[0]!.sections![0]!;
  const section = (): Section => boardFromLayout(layout.dashboards[0]!, { ...store.getSnapshot()!, scopes: ['homey'] }, 'nl').left.flatMap((block) => (block.type === 'section' && block.section.id === 'own:plan' ? [block.section] : []))[0]!;
  const element = document.createElement('mh-plan-editor') as MhPlanEditor;
  const edits = record<PlanEditDetail>(element, 'plan-edit');
  const happened: string[] = [];
  for (const type of ['plan-edit', 'plan-undo', 'plan-done', 'undo', 'done']) element.addEventListener(type, () => { happened.push(type); });
  const giveBack = (): void => { Object.assign(element, { layout, section: section() }); };
  let refuses = false;
  const steps = createUndoStack<HubLayout>();
  let last: string | undefined;
  element.addEventListener('plan-edit', (event) => {
    if (refuses) return;
    const { edit, group } = (event as CustomEvent<PlanEditDetail>).detail;
    const next = applyEdit(layout, edit);
    if (next !== layout && (group === undefined || group !== last)) steps.push(layout);
    [layout, last] = [next, group];
    // it is known at once, and given back with the next drawing
    void Promise.resolve().then(() => { giveBack(); element.canUndo = true; });
  });
  if (undoes) element.addEventListener('plan-undo', () => {
    [layout, last] = [steps.pop() ?? layout, undefined];
    void Promise.resolve().then(() => { giveBack(); element.canUndo = steps.size > 0; });
  });
  Object.assign(element, { layout, section: section(), ctx, floor: plan.floors[0]!.id, ...props });
  document.body.append(element);
  const settled = async (): Promise<void> => { for (let turn = 0; turn < 24; turn += 1) { await Promise.resolve(); await element.updateComplete; } };
  await settled();

  const all = (selector: string): HTMLElement[] => deepAll(element, selector);
  const one = <E extends HTMLElement>(selector: string): E => {
    const [found] = all(selector);
    if (!found) throw new Error(`nothing matches ${selector}`);
    return found as E;
  };
  const stage = (): HTMLElement => one('.stage');
  /** `at` in units of the first floor, and so in pixels of the plan. */
  const finger = (type: string, [x, y]: PlanPoint, init: PointerEventInit = {}, target: EventTarget = stage()): PointerEvent => {
    const event = new PointerEvent(type, {
      clientX: LEFT + x, clientY: TOP + y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, composed: true, cancelable: true, ...init,
    });
    target.dispatchEvent(event);
    return event;
  };
  const drag = async (from: PlanPoint, to: PlanPoint, init: PointerEventInit = {}): Promise<void> => {
    finger('pointerdown', from, init);
    finger('pointermove', [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], init);
    finger('pointermove', to, init);
    await settled();
  };
  const floor = (): PlanFloor => stored().plan!.floors[0]!;
  return {
    element, settled, edits, happened, actions, store, flush, all, one, stage, finger, drag, floor, stored, key,
    asks: record<PlanAskDetail>(element, 'plan-ask'),
    refuse: () => { refuses = true; },
    /** Another screen of the house changes something. */
    elsewhere: async (edit: LayoutEdit) => { layout = applyEdit(layout, edit); giveBack(); await settled(); },
    resize: async (to: { w: number; h: number }) => { Object.assign(place, to); for (const tell of sizes) tell([], {} as ResizeObserver); await settled(); },
    /** How many still look at how large something is. */
    watching: () => watched.size,
    drop: async (at: PlanPoint, init: PointerEventInit = {}) => { finger('pointerup', at, init); await settled(); },
    tap: async (at: PlanPoint, init: PointerEventInit = {}) => { finger('pointerdown', at, init); finger('pointerup', at, init); await settled(); },
    press: async (name: string, init: KeyboardEventInit = {}) => { const event = key(deepActiveElement() ?? document.body, name, init); await settled(); return event; },
    spots: (tile: string) => stored().tiles.find(({ id }) => id === tile)?.at?.map(({ x, y }) => [x, y]),
    chosen: () => all('.thing[aria-pressed="true"]').map((thing) => thing.dataset['id']),
    thing: (id: string) => one<HTMLElement>(`.thing[data-id="${id}"]`),
    said: () => one('.said').textContent!.trim(),
    bubble: () => all('.bubble').map((label) => label.textContent!.trim())[0],
    guides: () => all('.guide').length,
    bar: () => [...one('mh-edit-bar').shadowRoot!.querySelectorAll('.title > *, mh-button')].map((part) => part.textContent!.trim()).join(' '),
    button: (label: string) => all('button').find((button) => renderedText(button).replace(/\s+/g, ' ').trim() === label || button.getAttribute('aria-label') === label),
    says: () => renderedText(element).replace(/\s+/g, ' ').trim(),
    /** With the mouse or a finger, so not with the keyboard. */
    click: async (button: HTMLElement | undefined) => { button!.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, composed: true, cancelable: true })); await settled(); },
    focused: () => { const active = deepActiveElement() as HTMLElement | null; return active?.dataset['id'] ?? active?.getAttribute('aria-label') ?? active?.textContent?.trim(); },
  };
}
