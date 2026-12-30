import { vi } from 'vitest';
import type { DeviceTileSpec, Section } from '../../src/dashboard/types';
import type { Device } from '../../src/homey/types';
import { createTranslate } from '../../src/i18n';
import type { PlanFloor, PlanSpot, PlanView } from '../../src/plan/types';
import type { DashboardStatus, UiContext } from '../../src/ui/app/context';
import { deepActiveElement } from '../../src/ui/parts/focus-trap';
import type { MhPlanAlarms } from '../../src/ui/parts/plan-alarms';
import type { MhPlanDrawing } from '../../src/ui/parts/plan-drawing';
import type { MhPlanPlace, MhPlanPoint } from '../../src/ui/parts/plan-point';
import type { MhPlanSection } from '../../src/ui/screens/plan-section';
import { cap, device } from './build';
import { key, record } from './mount';
import { aFloor, aSpot } from './plans';
import { fakeContext } from './ui-context';

const flag = (id: string, value: boolean, setable = false) => cap(id, { type: 'boolean', value, setable });

export const lamp = (id: string, name: string, on = true): Device =>
  device({ id, name, deviceClass: 'light', caps: [flag('onoff', on, true), cap('dim', { min: 0, max: 1, setable: true, value: 0.5 })] });
export const smoke = (id: string, name: string, alarm = false): Device => device({ id, name, caps: [cap('alarm_smoke', { type: 'boolean', title: 'Rook', value: alarm })] });
export const lampTile = (id: string, partial: Partial<DeviceTileSpec> = {}): DeviceTileSpec =>
  ({ kind: 'light', id: `t-${id}`, deviceId: id, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim', ...partial }) as DeviceTileSpec;
export const smokeTile = (id: string): DeviceTileSpec => ({ kind: 'generic', id: `t-${id}`, deviceId: id, size: 'single', capabilityId: 'alarm_smoke' }) as DeviceTileSpec;

/** A house with a room and stairs on each of its two floors. */
export const DOWN: PlanFloor = aFloor('f-in', {
  name: 'Beneden',
  rooms: [{ id: 'r-1', name: 'Woonkamer', shape: { x: 0, y: 0, w: 700, h: 400 }, tap: { do: 'board', boardId: 'd-2' } }, { id: 'r-2', name: 'Hal', shape: { x: 700, y: 0, w: 300, h: 400 } }],
  items: [{ id: 'i-up', kind: 'stairs', x: 860, y: 260, w: 60, h: 80, turn: 0, to: 'f-up' }],
});
export const UP: PlanFloor = aFloor('f-up', { name: 'Boven', w: 1000, h: 500, items: [{ id: 'i-down', kind: 'stairs', x: 860, y: 260, w: 60, h: 80, turn: 0, to: 'f-in' }] });
/** Four lamps far apart, one in each corner of the living room. */
export const LAMPS = ['a', 'b', 'c', 'd'] as const;
export const SPOTS: Record<string, PlanSpot[]> = {
  't-a': [aSpot({ x: 100, y: 100, look: 'dot' })], 't-b': [aSpot({ x: 500, y: 100, look: 'dot' })], 't-c': [aSpot({ x: 100, y: 300, look: 'dot' })], 't-d': [aSpot({ x: 500, y: 300, look: 'dot' })],
};

export const planned = (tiles: readonly DeviceTileSpec[], spots: Record<string, PlanSpot[]>, view: PlanView = { floors: [DOWN, UP] }, partial: Partial<Section> = {}): Section =>
  ({ id: 'own:plan', kind: 'own', titleKey: 'section.own', name: 'Huis', tiles: [...tiles], plan: { view, spots, gone: [] }, ...partial });
/** The four lamps on that house. */
export const house = (partial: Partial<Section> = {}): Section => planned(LAMPS.map((id) => lampTile(id)), SPOTS, undefined, partial);
export const HOUSE: Device[] = LAMPS.map((id) => lamp(id, `Lamp ${id}`));

/** How large things are where nothing is laid out: what is touched, the letters of a name and a value, and a label of an alarm. */
const SIZES: readonly [selector: string, w: number, h: number][] = [
  ['.box', 48, 48], ['.seen', 24, 24], ['.words', 60, 20], ['.label.value', 90, 32], ['.label', 70, 20], ['mh-chip', 140, 48], ['.beside', 20, 20], ['.face', 36, 36], ['.name', 80, 20], ['.end', 340, 72],
];

/** The room there is for a plan, on a screen that is upright or not; `resize` says another one. */
export function planRoom(room: { w: number; h: number }, upright = false) {
  const sizes = new Map<ResizeObserver, ResizeObserverCallback>();
  let [place, stands] = [room, upright];
  vi.stubGlobal('ResizeObserver', class {
    constructor(tell: ResizeObserverCallback) { sizes.set(this as unknown as ResizeObserver, tell); }
    observe(): void { /* told by `resize` */ }
    unobserve(): void { /* nothing to stop */ }
    disconnect(): void { sizes.delete(this as unknown as ResizeObserver); }
  });
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') || (query.includes('portrait') && stands), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  const sizeOf = (element: HTMLElement): [number, number] => { const found = SIZES.find(([selector]) => element.matches(selector)); return found ? [found[1], found[2]] : [0, 0]; };
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function wide(this: HTMLElement) { return sizeOf(this)[0]; });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function high(this: HTMLElement) { return sizeOf(this)[1]; });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function wide(this: HTMLElement) { return this.classList.contains('ruler') ? place.w : 0; });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function high(this: HTMLElement) { return this.classList.contains('ruler') ? place.h : 0; });
  return {
    resize: (to: { w: number; h: number }, up = stands): void => { [place, stands] = [to, up]; for (const [observer, tell] of [...sizes]) tell([], observer); },
    /** How many still look at how large something is. */
    watching: (): number => sizes.size,
  };
}

/** What draws a plan, wherever it stands. */
export const settled = async (element: { updateComplete: Promise<unknown> }): Promise<void> => {
  for (let turn = 0; turn < 40; turn += 1) { await Promise.resolve(); await element.updateComplete; }
};

export interface PlanWay {
  section?: Section; devices?: Device[]; status?: Partial<DashboardStatus>; props?: Partial<MhPlanSection>; context?: (ctx: UiContext) => UiContext;
  /** As large in pixels as the first floor is in units, unless it is said. */
  room?: { w: number; h: number }; upright?: boolean;
}

/** A plan on the page by itself. */
export async function planSection({ section = house(), devices = HOUSE, status = {}, props = {}, context = (ctx) => ctx, room = { w: 1000, h: 400 }, upright = false }: PlanWay = {}) {
  const size = planRoom(room, upright);
  const fake = fakeContext(devices, status);
  const ctx = context({ ...fake.ctx, t: createTranslate('nl') });
  const element = document.createElement('mh-plan-section') as MhPlanSection;
  Object.assign(element, { section, ctx, name: 'Huis', floor: section.plan!.view.floors[0]!.id, ...props });
  document.body.append(element);
  await settled(element);
  const all = <E extends Element = HTMLElement>(selector: string): E[] => [...element.shadowRoot!.querySelectorAll<E>(selector)];
  const layer = (): MhPlanAlarms => all<MhPlanAlarms>('mh-plan-alarms')[0]!;
  const within = (of: Element | undefined, selector: string): HTMLElement | null => of?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
  return {
    ...fake, ctx, element, all, layer, size,
    settled: () => settled(element),
    drawing: () => all<MhPlanDrawing>('mh-plan-drawing')[0]!,
    points: () => all<MhPlanPoint>('mh-plan-point'),
    point: (id: string) => all<MhPlanPoint>('mh-plan-point').find((point) => point.dataset['id'] === id)!,
    place: (id: string) => all<MhPlanPlace>('mh-plan-place').find((one) => one.dataset['id'] === id)!,
    bundles: () => all<HTMLButtonElement>('button.bundle'),
    labels: () => [...layer().shadowRoot!.querySelectorAll<HTMLElement>('mh-chip[data-mark]')],
    edges: () => [...layer().shadowRoot!.querySelectorAll<HTMLElement>('mh-chip[data-edge]')],
    zooms: () => all<HTMLButtonElement>('.zooms button'),
    hint: () => all('.hint')[0]?.textContent?.trim() ?? '',
    floors: record<{ id: string }>(document.body, 'plan-floor'),
    sights: record(document.body, 'plan-sight'),
    asked: record<{ sectionId: string }>(document.body, 'open-plan'),
    say: async (deviceId: string, capabilityId: string, value: boolean | number | string) => {
      fake.store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
      fake.flush();
      await settled(element);
    },
    set: async (next: Partial<MhPlanSection>) => { Object.assign(element, next); await settled(element); },
    resize: async (to: { w: number; h: number }, up?: boolean) => { size.resize(to, up); await settled(element); },
    /** With the mouse or a finger, so not with the keyboard. */
    tap: async (target: Element | null | undefined) => { target!.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, composed: true, cancelable: true })); await settled(element); },
    press: async (name: string, init: KeyboardEventInit = {}) => { const event = key(deepActiveElement() ?? document.body, name, init); await settled(element); return event; },
    /** What the keyboard is at, by its id on the plan. */
    at: (): string | undefined => {
      let active: Element | null = document.activeElement;
      while (active) {
        if (active instanceof HTMLElement) {
          const id = active.dataset['id'] ?? active.dataset['mark'];
          if (id !== undefined) return id;
        }
        active = active.shadowRoot?.activeElement ?? null;
      }
      return undefined;
    },
    focus: async (id: string) => {
      const found = all('[data-id]').find((one) => one.dataset['id'] === id)!;
      found.focus();
      await settled(element);
    },
    touch: (of: Element | undefined) => within(of, '.touch'),
  };
}
