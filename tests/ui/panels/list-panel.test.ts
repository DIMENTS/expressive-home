// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/list-panel';
import type { MhListPanel } from '../../../src/ui/panels/list-panel';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import '../../../src/ui/parts/float-menu';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhMenu } from '../../../src/ui/parts/menu';
import type { MhSheet } from '../../../src/ui/parts/sheet';
import type { MhListFace } from '../../../src/ui/tiles/list-face';
import { rowKey } from '../../../src/widgets/list';
import { fakeLists, fakeStore, fakeStores, listSpec, type Line } from '../../helpers/fake-stores';
import { inside, key, mount } from '../../helpers/mount';
import '../../helpers/shadow-focus';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function setup(lines: (string | Line)[], spec: WidgetTileSpec | null = listSpec(), done = false) {
  const store = fakeStore();
  store.lines(...lines);
  const fake = fakeContext([]);
  const lists = fakeLists();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, stores: fakeStores(store).client, lists: lists.access };
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const panel = document.createElement('mh-list-panel') as MhListPanel;
  // as the app does it: asked to close, it has nothing open any more
  const closes = vi.fn(() => { panel.spec = null; });
  panel.addEventListener('close', closes);
  Object.assign(panel, { ctx: fake.ctx, spec, done });
  document.body.append(panel);
  const face = () => panel.shadowRoot!.querySelector<MhListFace>('mh-list-face');
  const sheet = () => inside<MhSheet>(panel, 'mh-sheet');
  const settle = async () => { for (let i = 0; i < 4; i += 1) { await panel.updateComplete; await sheet().updateComplete; await face()?.updateComplete; } };
  await settle();
  const names = () => [...face()!.shadowRoot!.querySelectorAll('.open .text')].map((text) => text.textContent!.trim());
  return { panel, sheet, face, settle, names, store, lists, closes, opener };
}
const many = (count: number): string[] => Array.from({ length: count }, (_, index) => `Regel ${index + 1}`);

test('closed while no list asks for it, and then nothing listens', async () => {
  const s = await setup(many(3), null);
  expect([s.sheet().open, s.face(), s.store.listeners.size]).toEqual([false, null, 0]);
});

test('the whole list in a sheet under its own name: every line, without a limit', async () => {
  const s = await setup(many(40));
  expect([s.sheet().open, s.sheet().heading, s.sheet().icon]).toEqual([true, 'Boodschappen', 'checklist']);
  expect([s.face()!.whole, s.names().length, s.face()!.shadowRoot!.querySelectorAll('.more, .head .name').length]).toEqual([true, 40, 0]);
  // how many are open is said under the name of the sheet
  expect([s.sheet().subheading, s.face()!.shadowRoot!.querySelectorAll('.head').length]).toEqual(['40 open', 0]);
  // and it works as on the tile
  s.face()!.shadowRoot!.querySelector<HTMLElement>('.open .row')!.click();
  await s.settle();
  expect([s.names()[0], s.sheet().subheading]).toEqual(['Regel 2', '39 open']);
});

test('of an empty list nothing is counted, and another list is counted anew', async () => {
  const s = await setup([]);
  expect(s.sheet().subheading).toBe('');
  s.store.elsewhere([{ set: rowKey('zz'), value: { text: 'Melk', done: false, order: '5h' } }]);
  await s.settle();
  expect(s.sheet().subheading).toBe('1 open');
  s.panel.spec = null;
  await s.settle();
  expect(s.sheet().subheading).toBe('');
});

test('asked for what was ticked off, it opens with that unfolded, and folding it again stays so', async () => {
  const lines: Line[] = [{ text: 'Melk' }, { text: 'Kaas', done: true }];
  expect((await setup(lines)).face()!.shadowRoot!.querySelectorAll('.done .item').length).toBe(0);
  const s = await setup(lines, listSpec(), true);
  const unfolded = () => s.face()!.shadowRoot!.querySelectorAll('.done .item').length;
  expect(unfolded()).toBe(1);
  s.face()!.shadowRoot!.querySelector<HTMLElement>('.fold')!.click();
  s.panel.requestUpdate();
  await s.settle();
  expect(unfolded()).toBe(0);
});

test('Escape closes it, and gives the focus back to what opened it; nothing listens any more', async () => {
  const s = await setup(many(3));
  const page = vi.fn();
  document.body.addEventListener('close', page);
  s.face()!.shadowRoot!.querySelector<HTMLElement>('.open .row')!.focus();
  key(deepActiveElement()!, 'Escape');
  await s.settle();
  document.body.removeEventListener('close', page);
  expect([s.closes.mock.calls.length, s.sheet().open, s.face(), s.store.listeners.size]).toEqual([1, false, null, 0]);
  expect(deepActiveElement()).toBe(s.opener);
});

test('swept down on a phone it closes', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('width <'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  const s = await setup(many(3));
  const top = inside(s.sheet(), '.top');
  const at = (type: string, clientY: number) => top.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 100, clientY }));
  at('pointerdown', 100);
  for (const y of [140, 260, 480]) at('pointermove', y);
  at('pointerup', 480);
  await s.settle();
  expect(s.closes).toHaveBeenCalledTimes(1);
});

test('when the tile is gone, or the way back was taken, the app has nothing open: it closes, and what was typed in a line is kept', async () => {
  const s = await setup(['Melk', 'Brood']);
  const menu = await mount<HTMLElementTagNameMap['mh-float-menu']>('mh-float-menu');
  s.lists.access.menu.mockImplementation((anchor, label, groups) => menu.ask(anchor, label, groups));
  s.face()!.shadowRoot!.querySelectorAll<HTMLElement>('.item .dots')[1]!.click();
  await s.settle();
  await menu.updateComplete;
  const choices = () => menu.shadowRoot!.querySelector<MhMenu>('mh-menu')!.shadowRoot!.querySelectorAll<HTMLElement>('[role="menuitem"]');
  await menu.shadowRoot!.querySelector<MhMenu>('mh-menu')!.updateComplete;
  choices()[0]!.click();
  await s.settle();
  const field = inside<HTMLInputElement>(inside(s.face()!, 'mh-text-field'), 'input');
  field.value = 'Volkoren';
  field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  s.panel.spec = null;
  await s.settle();
  expect([s.sheet().open, s.face(), s.store.listeners.size]).toEqual([false, null, 0]);
  expect(s.store.kept()[rowKey('r2')]).toMatchObject({ text: 'Volkoren' });
});
