// @vitest-environment happy-dom
import { LitElement, html } from 'lit';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { DeviceTileSpec } from '../../../src/dashboard/types';
import type { UiContext } from '../../../src/ui/app/context';
import { tileView } from '../../../src/ui/model/tile-view';
import { WrittenText } from '../../../src/ui/panels/written-text';
import type { OwnFacts } from '../../../src/ui/parts/filled-text';
import { cap, device } from '../../helpers/build';
import { inside, mount, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

const SPEC: DeviceTileSpec = { kind: 'multi', id: 't', size: 'single', deviceId: 'yard', capabilityIds: ['measure_temperature', 'measure_humidity'] };

/** A window with the text of a tile on a floor plan. */
class Sample extends LitElement {
  static override properties = { ctx: { attribute: false } };
  declare ctx: UiContext;
  readonly own = (): OwnFacts => { const now = this.ctx.store.getDevice('yard'); return { spec: SPEC, device: now, view: tileView(SPEC, now, this.ctx.t) }; };
  readonly written = new WrittenText(this, { ctx: () => this.ctx, place: 'plan', own: this.own });
  override render() {
    return html`${this.written.renderField({ label: 'Eigen tekst' }, new Date(2026, 10, 24, 19, 8))}`;
  }
}
customElements.define('test-written-text', Sample);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

test('a text of one device is written with what that device has', async () => {
  const { ctx } = fakeContext([
    device({ id: 'yard', name: 'Buitensensor', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', value: 11.4 }), cap('measure_humidity', { title: 'Vochtigheid', units: '%', value: 60 })] }),
    device({ id: 'other', name: 'Ander', caps: [cap('measure_power', { units: 'W', value: 5 })] }),
  ]);
  const element = await mount<Sample>('test-written-text', { ctx });
  const field = inside<HTMLElementTagNameMap['mh-value-text-field']>(element, 'mh-value-text-field');
  expect(element.written.use).toEqual({ value: { text: '', slots: {} }, place: 'plan', own: element.own });

  /** Writes a text in the field, and gives what that field knows then. */
  const write = async (text: string) => {
    field.dispatchEvent(new CustomEvent('input', { detail: { text } }));
    await settle(element);
    await field.updateComplete;
    return field.scope!;
  };
  const scope = await write('{value}, vocht {measure_humidity}');
  expect(scope.names().map(({ name }) => name)).toEqual(expect.arrayContaining(['value', 'state', 'measure_temperature', 'measure_humidity', 'time']));
  expect(scope.names().map(({ name }) => name).filter((name) => name === 'net' || name.startsWith('other') || name === 'measure_power')).toEqual([]);
  expect(scope.noDevices).toBe(true);
  expect(element.written.whole).toEqual({ text: '{value}, vocht {measure_humidity}' });
  expect(element.written.kept).toEqual({ plain: null, value: { text: '{value}, vocht {measure_humidity}' } });
  // over its length nothing is stored
  await write('x'.repeat(121));
  expect(element.written.kept).toBeNull();
});
