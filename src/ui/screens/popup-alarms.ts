import { css, html, nothing, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { isDeviceTile } from '../../dashboard/types';
import { limitNotes } from '../../smart/past';
import type { UiContext } from '../app/context';
import { alarmChips, alarmsShown, type AlarmChip } from '../model/header-view';
import { standsOnPlan } from '../model/plan-view';
import { popupTiles, type PopupView } from '../model/popup-view';
import type { MhChip } from '../parts/chip';
import type { MhPlanSection } from './plan-section';
import '../parts/chip';

/** So much of a tile has to be seen for it to be in sight. */
const IN_SIGHT = 0.5;

/** One row that moves sideways; how far it stands from the edges says the window it is in. */
export const alarmStyles = css`
  .alarms { display: flex; gap: var(--space-8); overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; }
  .alarms::-webkit-scrollbar { display: none; }
  .alarms > mh-chip { flex: none; }
`;

/**
 * By tile, what an alarm of it is seen by: the tile itself, or for one that stands on a floor plan its label there. Such a
 * tile is not among them while its label is out of sight on the plan: on another floor, or beyond the edge.
 */
export function placesOf(tiles: ReadonlyMap<string, Element>, plans: readonly Pick<MhPlanSection, 'section' | 'alarmPlaces'>[]): ReadonlyMap<string, Element> {
  const places = new Map(tiles);
  for (const plan of plans) {
    const { section } = plan;
    const labels = plan.alarmPlaces();
    for (const spec of section?.tiles ?? []) {
      if (!standsOnPlan(section!, spec)) continue;
      const label = labels.get(spec.id);
      if (label) places.set(spec.id, label);
      else places.delete(spec.id);
    }
  }
  return places;
}

/**
 * The labels under the head of a window over the page: every alarm that is not in sight there as a red tile, so also one
 * of a tile below the edge. A label that is there stays until its alarm is over, or everything would move while someone
 * scrolls. A browser that cannot say what is in sight gives every alarm a label.
 */
export class PopupAlarms {
  /** Every alarm there is, in order. */
  private chips: AlarmChip[] = [];
  /** By alarm, the tiles that are red for it. */
  private telling = new Map<string, string[]>();
  /** The alarms that have a label. */
  private readonly labelled = new Set<string>();
  /** The tiles that are looked at, and what was said of each: nothing yet, or whether it is in sight. */
  private readonly looked = new Map<string, Element>();
  private readonly sight = new Map<string, boolean>();
  private observer: IntersectionObserver | null = null;
  /** The label the row begins with. */
  private start: string | null = null;

  /** `changed` is called when there is another label. */
  constructor(private readonly changed: () => void) {}

  /** What goes on now, before the window is drawn. */
  follow(view: PopupView, { store, smart, t }: UiContext): void {
    const devices = store.getDevices();
    this.chips = alarmChips(devices, smart ? limitNotes(smart.pastLimits(), Object.fromEntries(devices.map((device) => [device.id, device])), t) : [], t);
    const alarmed = new Set(this.chips.map((chip) => chip.deviceId));
    this.telling = new Map();
    for (const spec of popupTiles(view)) {
      if (!isDeviceTile(spec) || !alarmed.has(spec.deviceId)) continue;
      for (const id of alarmsShown(spec, store.getDevice(spec.deviceId), smart?.tile(spec.id), t)) this.telling.set(id, [...this.telling.get(id) ?? [], spec.id]);
    }
    for (const id of this.labelled) if (!this.chips.some((chip) => chip.id === id)) this.labelled.delete(id);
    this.label();
  }

  /** Gives a label to what is not in sight; one of a tile nothing was said of yet waits. */
  private label(): boolean {
    const before = this.labelled.size;
    for (const { id } of this.chips) if ((this.telling.get(id) ?? []).every((tile) => this.sight.get(tile) === false)) this.labelled.add(id);
    return this.labelled.size !== before;
  }

  /** Once it is drawn: looks at the red tiles, each by what it is seen by, in what scrolls in the window. One that is not drawn is not in sight. */
  look(root: Element, tiles: ReadonlyMap<string, Element>): void {
    const red = new Set([...this.telling.values()].flat());
    for (const id of this.sight.keys()) if (!red.has(id)) this.sight.delete(id);
    for (const [id, element] of this.looked) {
      if (red.has(id) && tiles.get(id) === element && element.isConnected) continue;
      this.observer?.unobserve(element);
      this.looked.delete(id);
      this.sight.delete(id);
    }
    for (const id of red) {
      const element = tiles.get(id);
      if (!element?.isConnected || typeof IntersectionObserver !== 'function') this.sight.set(id, false);
      else if (!this.looked.has(id)) {
        this.sight.delete(id);
        this.looked.set(id, element);
        this.observer ??= new IntersectionObserver((entries) => this.hear(entries), { root, threshold: [IN_SIGHT] });
        this.observer.observe(element);
      }
    }
    if (this.label()) this.changed();
  }

  private hear(entries: readonly IntersectionObserverEntry[]): void {
    for (const { target, intersectionRatio } of entries) {
      for (const [id, element] of this.looked) if (element === target) this.sight.set(id, intersectionRatio >= IN_SIGHT);
    }
    if (this.label()) this.changed();
  }

  /** Looks no more, until it is asked to again; the labels that are there stay. */
  rest(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.looked.clear();
    this.sight.clear();
  }

  /** Something else is in the window, or nothing. */
  clear(): void {
    this.rest();
    this.chips = [];
    this.telling = new Map();
    this.labelled.clear();
    this.start = null;
  }

  /** With another label in front the row begins at its start again, unless someone is going through it. */
  toStart(row: HTMLElement, busy: boolean): void {
    const first = this.shown[0]?.id ?? null;
    if (!busy && first !== this.start) row.scrollLeft = 0;
    this.start = first;
  }

  private get shown(): AlarmChip[] {
    return this.chips.filter((chip) => this.labelled.has(chip.id));
  }

  /** `open` is called with the device of a label that is tapped. */
  render(t: UiContext['t'], open: (deviceId: string) => void): TemplateResult | typeof nothing {
    const { shown } = this;
    if (shown.length === 0) return nothing;
    return html`<div slot="alarms" class="alarms" role="alert" aria-label=${t('panel.alarmLabel')} @keydown=${this.onKey} @focusin=${this.onFocus}>${repeat(shown, (chip) => chip.id, (chip) =>
      html`<mh-chip icon="warning" tone="alert" interactive @click=${() => open(chip.deviceId)}>${chip.text}</mh-chip>`)}</div>`;
  }

  /** One the keys go to comes into sight whole: a browser leaves what it shows a part of where it is. Under a finger nothing moves. */
  private readonly onFocus = (event: FocusEvent): void => {
    const path = event.composedPath().filter((one) => one instanceof Element);
    if (path[0]?.matches(':focus-visible')) path.find((one) => one.localName === 'mh-chip')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  /** The arrows, Home and End go through the labels. */
  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const chips = [...(event.currentTarget as HTMLElement).querySelectorAll<MhChip>('mh-chip')];
    const path = event.composedPath();
    const at = chips.findIndex((chip) => path.includes(chip));
    const to = event.key === 'ArrowRight' ? at + 1 : event.key === 'ArrowLeft' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? chips.length - 1 : null;
    if (at < 0 || to === null) return;
    event.preventDefault();
    chips[Math.min(chips.length - 1, Math.max(0, to))]?.shadowRoot?.querySelector('button')?.focus();
  };
}
