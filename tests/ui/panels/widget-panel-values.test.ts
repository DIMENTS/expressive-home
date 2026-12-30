// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import { t } from '../../../src/i18n';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import type { TileLayout } from '../../../src/layout/types';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhSheet } from '../../../src/ui/parts/sheet';
import { MhWidgetPanel } from '../../../src/ui/panels/widget-panel';
import { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import type { MhValueTextField } from '../../../src/ui/panels/value-text-field';
import type { ValueText } from '../../../src/value-text/types';
import { builtInSettings } from '../../../src/widgets/settings';
import { widgetSpecOf } from '../../../src/widgets/widget-ref';
import { deep, deepAll } from '../../helpers/deep';
import { key, mount, record } from '../../helpers/mount';
import { buttonIn, pickDevice, textHouse, words } from '../../helpers/text-house';

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 10, 24, 19, 8), toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

type Settings = WidgetTileSpec['settings'];
const tile = (settings: Settings = {}, values?: ValueText, id = 't-1', widget = 'note'): TileLayout =>
  ({ id, spec: { kind: 'widget', id, size: 'single', widget, settings, ...(values ? { values } : {}) }, size: 'single', label: null, icon: null, source: 'device' });

/** The panel, with a page around it that stores what it says, unless `stores` is false. */
async function panel(start: TileLayout, { stores = true, props = {} as Partial<MhWidgetPanel> } = {}) {
  const house = textHouse();
  const { widget } = start.spec as WidgetTileSpec;
  const element = await mount<MhWidgetPanel>('mh-widget-panel', { t, ctx: house.ctx, tile: start, settings: builtInSettings(widget, t), sectionName: 'Woonkamer', snapshot: house.store.getSnapshot(), ...props });
  const drawn = async (): Promise<void> => { for (let i = 0; i < 12; i += 1) { await element.updateComplete; await Promise.resolve(); } };
  const said: { spec: WidgetTileSpec; typing: boolean | undefined }[] = [];
  element.addEventListener('set-tile', (e) => {
    const { patch, typing } = (e as CustomEvent<{ patch: { spec: WidgetTileSpec }; typing?: boolean }>).detail;
    said.push({ spec: patch.spec, typing });
    if (stores) element.tile = { ...element.tile!, ...patch };
  });
  const closes = record(element, 'close');
  element.open = true;
  await drawn();
  const field = () => element.shadowRoot!.querySelector<MhValueTextField>('mh-value-text-field');
  const area = () => deep(field()!, 'textarea') as HTMLTextAreaElement;
  return {
    ...house, element, said, closes, field, area, drawn,
    sheet: () => deep(element, 'mh-sheet') as MhSheet,
    texts: () => said.map(({ spec: { settings, values } }) => [settings['text'], values]),
    type: async (text: string) => {
      area().focus();
      area().value = text;
      area().setSelectionRange(text.length, text.length);
      area().dispatchEvent(new Event('input', { bubbles: true }));
      await drawn();
    },
    push: async (name: string) => { buttonIn(element, name).click(); await drawn(); },
    pick: async (deviceId: string, capabilityId?: string) => { await pickDevice(element, deviceId, capabilityId); await drawn(); },
    apply: async (next: TileLayout) => { element.tile = next; await drawn(); },
    slots: () => deepAll(element, '[data-slot] .text').map(words),
  };
}

describe('the text of a note', () => {
  test('is the field that fills in; its title and every other widget keep the field they have', async () => {
    const p = await panel(tile({ title: 'Lijst', text: 'Melk\nBrood' }));
    const field = p.field()!;
    expect([field.label, field.text, field.paragraphs, field.direct, field.place, field.plainMax]).toEqual(['Tekst', 'Melk\nBrood', true, true, 'note', 500]);
    expect(deepAll(p.element, 'mh-text-field').map((one) => one.getAttribute('label'))).toEqual(['Titel']);
    expect(deepAll(p.element, 'mh-value-slots')).toEqual([]);

    const own = [{ id: 'text', type: 'textarea' as const, title: 'Tekst' }, { id: 'name', type: 'text' as const, title: 'Naam' }];
    const other = await panel(tile({ text: 'x' }, undefined, 't-2', 'own:meter'), { props: { settings: own } });
    expect([other.field(), deepAll(other.element, 'mh-text-field').length]).toEqual([null, 2]);
  });

  test('says how many lines of it are shown, as large as its tile is: here, and on a phone or among compact tiles', async () => {
    const both = (lines: number): string => `Op het dashboard hooguit ${lines} regels, op een telefoon en bij compacte tegels 2; de voorlezer hoort de hele tekst.`;
    const all = (lines: number): string => `Op het dashboard hooguit ${lines} regels; de voorlezer hoort de hele tekst.`;
    const p = await panel(tile({ text: 'Melk' }));
    expect(p.field()!.help).toBe(both(6));
    for (const [size, help] of [[{ size: 'wide' }, both(4)], [{ cols: 3 }, both(4)], [{ cols: 1 }, both(6)], [{ rows: 2 }, all(8)], [{ cols: 2, rows: 3 }, all(14)]] as const) {
      await p.apply({ ...tile({ text: 'Melk' }), ...size });
      expect([size, p.field()!.help]).toEqual([size, help]);
    }
    // what a tile shows of it is the same numbers
    const shown = ([MhWidgetTile.styles].flat(9) as { cssText: string }[]).map((own) => own.cssText).join('').match(/\.note \.text \{[^}]*-webkit-line-clamp: [^;]+/g)!.map((rule) => rule.split('-webkit-line-clamp: ')[1]);
    const lines = (name: string): string => (rustigExpressive.components as Record<string, string>)[`widget-note-${name}`]!;
    expect([shown, [lines('lines'), lines('wide-lines'), lines('tall-lines'), lines('extra-lines')]]).toEqual([
      ['var(--widget-note-lines)', 'var(--widget-note-wide-lines)', '2', 'var(--widget-note-tall-lines)', 'var(--widget-note-extra-lines)', 'unset'], ['6', '4', '8', '14'],
    ]);
    // filling a whole board it has no such end
    expect((await panel(tile({ text: 'Melk' }), { props: { inPanel: true } })).field()!.help).toBe('');
  });

  test('is a plain field where there is no house to fill it in from', async () => {
    const p = await panel(tile({ text: 'Melk {x}' }), { props: { ctx: null } });
    expect([p.field(), deepAll(p.element, 'mh-text-field').map((one) => (one as HTMLElement & { value: string }).value)]).toEqual([null, ['', 'Melk {x}']]);
    deepAll(p.element, 'mh-text-field')[1]!.dispatchEvent(new CustomEvent('input', { detail: { value: 'Melk {x' }, bubbles: true, composed: true }));
    await p.drawn();
    expect(p.said).toEqual([{ spec: tile({ text: 'Melk {x' }).spec, typing: true }]);
    // and once there is one it begins with what is stored
    p.element.ctx = p.ctx;
    await p.drawn();
    expect(p.field()!.text).toBe('Melk {{x');
  });

  test('without values is stored as it always was', async () => {
    const p = await panel(tile({ title: 'Lijst' }));
    await p.type('Melk\n');
    await p.type('Rek {{links}}');
    await p.type('');
    expect(p.said.map(({ spec, typing }) => [spec, typing])).toEqual(['Melk\n', 'Rek {links}', ''].map((text) => [tile({ title: 'Lijst', text }).spec, true]));
  });

  test('with values keeps what is typed as its plain text too', async () => {
    const p = await panel(tile({ title: 'Lijst', text: 'Buiten' }));
    await p.type('Het is {time}');
    expect(p.said).toEqual([{ spec: tile({ title: 'Lijst', text: 'Het is {time}' }, { text: 'Het is {time}' }).spec, typing: true }]);
    await p.type('Het is laat');
    expect(p.said.at(-1)).toEqual({ spec: tile({ title: 'Lijst', text: 'Het is laat' }).spec, typing: true });
    expect(p.said.at(-1)!.spec).not.toHaveProperty('values');
  });

  test('that cannot be stored leaves what was there, and the field says so', async () => {
    const p = await panel(tile({ text: 'Buiten' }));
    await p.type('{if day}Dag');
    await p.type('x'.repeat(501));
    vi.advanceTimersByTime(2000);
    await p.drawn();
    expect(p.said).toEqual([]);
    expect(words(p.field()!.shadowRoot!.querySelector('#problem'))).toContain('501');
    // another setting leaves it as it is being written
    deepAll(p.element, 'mh-text-field')[0]!.dispatchEvent(new CustomEvent('input', { detail: { value: 'Lijst' }, bubbles: true, composed: true }));
    await p.drawn();
    expect([p.said.length, p.field()!.text.length]).toEqual([1, 501]);
  });

  test('without values has all of its room for what is on the page: a brace that is written twice there counts once', async () => {
    const stored = `${'{'.repeat(12)}${'x'.repeat(478)}`;
    const p = await panel(tile({ text: stored }));
    const problem = () => words(p.field()!.shadowRoot!.querySelector('#problem'));
    expect([p.field()!.text.length, problem()]).toEqual([502, '']);
    await p.type(p.field()!.text.slice(0, -1));
    expect(p.texts()).toEqual([[stored.slice(0, -1), undefined]]);
    await p.type(`${'{{'.repeat(12)}${'x'.repeat(488)}`);
    expect(p.texts().at(-1)).toEqual([`${'{'.repeat(12)}${'x'.repeat(488)}`, undefined]);
    await p.type(`${'{{'.repeat(12)}${'x'.repeat(489)}`);
    vi.advanceTimersByTime(2000);
    await p.drawn();
    expect([p.said.length, problem()]).toEqual([2, expect.stringContaining('Hooguit 500 tekens; dit zijn er 501.')]);
  });

  test('is never stored longer than what comes back of it: its blank lines count too', async () => {
    const p = await panel(tile({ text: 'Melk' }));
    await p.type(`\n\n${'x'.repeat(498)}`);
    await p.type(`\n\n${'x'.repeat(499)}`);
    expect(p.texts()).toEqual([[`\n\n${'x'.repeat(498)}`, undefined]]);
    expect(p.said.map(({ spec }) => widgetSpecOf({ ...spec }, spec.id, spec.size)!.settings)).toEqual(p.said.map(({ spec }) => spec.settings));
  });

  test('stays with its values when another setting changes', async () => {
    const values: ValueText = { text: '{buiten}', slots: { buiten: { deviceId: 'out' } } };
    const p = await panel(tile({ text: '{buiten}' }, values));
    deepAll(p.element, 'mh-text-field')[0]!.dispatchEvent(new CustomEvent('input', { detail: { value: 'Weer' }, bubbles: true, composed: true }));
    expect(p.said).toEqual([{ spec: tile({ text: '{buiten}', title: 'Weer' }, values).spec, typing: true }]);
  });

  test('follows a step back and another note', async () => {
    const p = await panel(tile({ text: 'Een' }), { stores: false });
    await p.type('Een twee');
    await p.apply(tile({ text: 'Een twee' }));
    await p.apply(tile({ text: 'Een' }));
    expect(p.field()!.text).toBe('Een');
    await p.type('{if day}');
    await p.apply(tile({ text: 'Een' }, undefined, 't-9'));
    expect(p.field()!.text).toBe('Een');
  });
});

describe('a device', () => {
  test('is chosen in the place of the settings, and comes where it was asked for', async () => {
    const p = await panel(tile({ title: 'Weer' }));
    await p.type('Buiten {');
    key(p.area(), 'ArrowUp');
    await p.drawn();
    key(p.area(), 'Enter');
    await p.drawn();
    expect([p.sheet().heading, p.sheet().subheading, p.sheet().back]).toEqual(['Kies een apparaat', 'Weer', true]);
    expect(p.field()!.closest('[hidden]')).not.toBeNull();
    await p.pick('out', 'measure_humidity');
    expect(p.texts()).toEqual([['Buiten {buitensensor}', { text: 'Buiten {buitensensor}', slots: { buitensensor: { deviceId: 'out', capabilityId: 'measure_humidity' } } }]]);
    expect([p.sheet().back, p.sheet().heading, p.slots(), deepActiveElement()]).toEqual([false, 'Weer', ['buitensensor: Buitensensor · Vochtigheid Tuin'], p.area()]);
  });

  test('is changed in its row, and going back does nothing', async () => {
    const p = await panel(tile({ text: '{x}' }, { text: '{x}', slots: { x: { deviceId: 'out' } } }));
    await p.push('x wijzigen');
    p.sheet().dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }));
    await p.drawn();
    expect([p.said, p.closes, p.sheet().back, (deepActiveElement()!.getRootNode() as ShadowRoot).host]).toEqual([[], [], false, buttonIn(p.element, 'x wijzigen')]);
    await p.push('x wijzigen');
    await p.pick('accu');
    expect(p.texts()).toEqual([['{x}', { text: '{x}', slots: { x: { deviceId: 'accu' } } }]]);
    // another tile does not go on with it
    await p.push('x wijzigen');
    await p.apply(tile({ text: 'Een' }, undefined, 't-9'));
    expect([p.sheet().back, deepAll(p.element, 'mh-slot-picker').length]).toEqual([false, 0]);
  });

  test('leaves the way to a condition as it was', async () => {
    const p = await panel(tile({ text: 'Een' }));
    deep(p.element, 'mh-show-rules').dispatchEvent(new CustomEvent('pick-rule', { detail: { index: null }, bubbles: true, composed: true }));
    await p.drawn();
    expect([p.sheet().back, deepAll(p.element, 'mh-rule-picker').length, deepAll(p.element, 'mh-slot-picker').length]).toEqual([true, 1, 0]);
    p.sheet().dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }));
    await p.drawn();
    expect([p.sheet().back, p.field()!.text]).toEqual([false, 'Een']);
  });

  test('is followed while its value is in the text', async () => {
    const p = await panel(tile({ text: '{x}' }, { text: '{x}', slots: { x: { deviceId: 'out' } } }));
    p.change('out', 'measure_temperature', 12.5);
    await p.drawn();
    expect(p.field()!.scope!.read('x')).toMatchObject({ cap: { value: 12.5 } });
  });
});

test('what is out of sight takes no room', () => {
  const css = MhWidgetPanel.styles.map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
  expect(css).toMatch(/\.fields\[hidden\]\s*\{\s*display:\s*none;?\s*\}/);
});
