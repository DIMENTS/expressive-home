import { html, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import type { CapRef, DeviceTileSpec } from '../../dashboard/types';
import type { Capability, Device } from '../../homey/types';
import type { Translate } from '../../i18n';
import { formatValue, joinValue } from '../../i18n/format';
import { LIMITS } from '../../layout/types';
import '../parts/choice-group';

/** How many decimals this value has from now on, wherever it is shown; null leaves that to the app. */
export interface SetPlaces { ref: CapRef; places: number | null }

const AUTOMATIC = 'auto';

/** The numbers that a tile shows of its device and that somebody chose for it. */
export function numbersOn(spec: DeviceTileSpec, device: Device): Capability[] {
  const ids = spec.kind === 'sensor' || spec.kind === 'generic' ? [spec.capabilityId] : spec.kind === 'multi' ? spec.capabilityIds : spec.kind === 'switch' ? [spec.detailCapabilityId] : [];
  return ids.flatMap((id) => {
    const cap = id !== null && Object.hasOwn(device.capabilities, id) ? device.capabilities[id] : undefined;
    return cap?.type === 'number' && cap.options.length === 0 ? [cap] : [];
  });
}

/** "Cijfers achter de komma" of the numbers of one device: reported from the element that draws it, as `set-places` (`SetPlaces`). */
export function placesSection(host: HTMLElement, deviceId: string, caps: readonly Capability[], t: Translate): TemplateResult | typeof nothing {
  if (caps.length === 0) return nothing;
  const options = [{ id: AUTOMATIC, label: t('places.automatic') }, ...Array.from({ length: LIMITS.mostPlaces + 1 }, (_, n) => ({ id: String(n), label: String(n) }))];
  const row = (cap: Capability): TemplateResult => {
    const written = joinValue(formatValue(cap, 'tile', t));
    return html`<div class="row stack places"><span class="label">${cap.title}<small>${written}</small></span>
      <mh-choice-group fit label=${t('tile.join', { a: t('places.title'), b: cap.title })} .options=${options} .value=${live(cap.places === undefined ? AUTOMATIC : String(cap.places))}
        @change=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          const { value } = e.detail;
          const detail: SetPlaces = { ref: { deviceId, capabilityId: cap.id }, places: value === AUTOMATIC ? null : Number(value) };
          host.dispatchEvent(new CustomEvent<SetPlaces>('set-places', { detail, bubbles: true, composed: true }));
        }}></mh-choice-group></div>`;
  };
  return html`<section><h3>${t('places.title')}</h3><div class="rows">${caps.map(row)}</div><p class="help">${t('places.help')}</p></section>`;
}
