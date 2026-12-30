import type { DeviceTileSpec } from '../../src/dashboard/types';
import type { Device } from '../../src/homey/types';
import { t } from '../../src/i18n';
import { createTemplateEditor, type TemplateEditor } from '../../src/templates/edit';
import { createTemplateScope } from '../../src/templates/scope';
import type { UiContext } from '../../src/ui/app/context';
import { tileView } from '../../src/ui/model/tile-view';
import type { ValueScope } from '../../src/value-text/scope';
import type { Slots } from '../../src/value-text/types';
import { cap, device } from './build';
import { tileOf, type TileKind } from './every-tile';
import { fakeContext } from './ui-context';

/** A device a template can ask for. */
export const OUTSIDE = device({ id: 'garden', name: 'Tuinhuis', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', value: 7.5, units: '°C' })] });

/** What the editor of a template gives to its views. */
export interface Editing { editor: TemplateEditor; ctx: UiContext; scope: ValueScope; device: { spec: DeviceTileSpec; device: Device } }

/** A template that is being written, shown on a tile of this kind. */
export function editing(text: string, { kind = 'light', slots = {}, translate = t }: { kind?: TileKind; slots?: Slots; translate?: typeof t } = {}): Editing {
  const { device: own, spec } = tileOf(kind);
  if (!own) throw new Error('no device');
  const on = { spec: spec as DeviceTileSpec, device: own };
  const devices = [own, OUTSIDE];
  const scope = createTemplateScope({
    ...on, view: tileView(on.spec, own, translate), slots, now: new Date('2026-06-01T12:00:00'), t: translate, snapshot: null, net: null, getDevice: (id) => devices.find((one) => one.id === id),
  });
  return { editor: createTemplateEditor({ id: 'tpl-0123456789abcdef', text }), ctx: { ...fakeContext(devices).ctx, t: translate }, scope, device: on };
}
