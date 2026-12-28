import { css, html, type TemplateResult } from 'lit';
import type { MessageKey, Translate } from '../../i18n/index';
import type { CareItem } from '../../widgets/care';
import '../parts/icon';

/** How many devices a wide maintenance widget names. */
export const CARE_FIRST = 3;

export interface CareFaceOptions {
  /** The name of the widget. */
  name: string;
  /** As it is shown: on a phone as wide as it is there. */
  wide: boolean;
  /** One line, as every tile is when compact. */
  compact: boolean;
}

export const careStyles = css`
  .care { justify-content: space-between; gap: var(--space-2); min-width: 0; }
  .care .top { display: flex; align-items: center; gap: var(--space-8); min-width: 0; --icon-size: var(--icon-m); }
  .care .top .care-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .care .count { font-size: var(--type-value-size); line-height: var(--type-value-line); font-weight: var(--weight-medium); font-variant-numeric: tabular-nums; }
  .care .reasons, .care .need { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); color: var(--_state); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .care .fine { display: flex; align-items: center; gap: var(--space-8); font-size: var(--type-title-size); line-height: var(--type-title-line); --icon-size: var(--icon-l); }
  .care .fine mh-icon { color: var(--c-primary); }
  .care .body { display: flex; align-items: flex-end; gap: var(--space-20); min-width: 0; }
  .care .main { display: grid; flex: none; }
  .care .first { display: grid; gap: var(--space-2); flex: 1; min-width: 0;
    font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
  .care .first .row { display: flex; justify-content: space-between; gap: var(--space-10); min-width: 0; }
  .care .first .device { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .care .first .reason { flex: none; font-variant-numeric: tabular-nums; }
  .care.line { flex-direction: row; align-items: center; justify-content: flex-start; gap: var(--space-8); }
  .care.line .count { font-size: var(--type-title-size); line-height: var(--type-title-line); }
  .care.line .fine { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
`;

const counted = (t: Translate, key: string, n: number): string => t(`${key}.${n === 1 ? 'one' : 'other'}` as MessageKey, { n });

/** Why one device is on the list, as the tile and the window say it. */
export function careReason(item: CareItem, t: Translate): string {
  if (item.reason === 'unavailable') return t('care.unavailable');
  return item.level === null ? t('care.flat') : t('care.battery', { n: item.level });
}

/** "2 batterijen · 1 reageert niet": the batteries first, as the eye reads the narrow tile. */
export function careWhy(items: readonly CareItem[], t: Translate): string {
  const batteries = items.filter((item) => item.reason === 'battery').length;
  const unavailable = items.length - batteries;
  return [batteries > 0 ? counted(t, 'care.batteries', batteries) : null, unavailable > 0 ? counted(t, 'care.unavailableCount', unavailable) : null]
    .filter((part): part is string => part !== null).join(' · ');
}

/** "3 apparaten vragen aandacht". */
export const careCount = (items: readonly CareItem[], t: Translate): string => counted(t, 'care.count', items.length);

/** Everything on the tile in one sentence, every device with its reason: the label of its one button. */
export function careLabel(items: readonly CareItem[], t: Translate, name: string): string {
  if (items.length === 0) return t('care.labelFine', { name });
  const list = items.map((item) => `${item.device.name}: ${careReason(item, t).toLocaleLowerCase(t.locale)}`).join('; ');
  return t('care.label', { name, count: careCount(items, t), list });
}

/**
 * What the maintenance widget shows on a tile: how many devices ask for attention and why in short; wide the number with
 * the first three; nothing the matter a tick and "Alles in orde". Only what is inside: the tile makes it its one button,
 * with the class `care`, and `line` when compact.
 */
export function careFace(items: readonly CareItem[], t: Translate, options: CareFaceOptions): TemplateResult {
  const fine = html`<span class="fine"><mh-icon name="check_circle" filled></mh-icon><span>${t('care.fine')}</span></span>`;
  if (options.compact) {
    return html`<mh-icon name="battery_alert"></mh-icon>${items.length === 0 ? fine : html`<span class="count">${items.length}</span><span class="need">${t('care.need')}</span>`}`;
  }
  const top = html`<span class="top"><mh-icon name="battery_alert"></mh-icon><span class="care-name">${options.name}</span></span>`;
  if (items.length === 0) return html`${top}${fine}`;
  if (!options.wide) return html`${top}<span class="count">${items.length}</span><span class="reasons">${careWhy(items, t)}</span>`;
  return html`${top}<span class="body">
    <span class="main"><span class="count">${items.length}</span><span class="need">${t('care.need')}</span></span>
    <span class="first">${items.slice(0, CARE_FIRST).map((item) => html`<span class="row"><span class="device">${item.device.name}</span><span class="reason">${careReason(item, t)}</span></span>`)}</span>
  </span>`;
}
