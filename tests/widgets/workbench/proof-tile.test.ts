// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import type { UiContext } from '../../../src/ui/app/context';
import '../../../src/ui/tiles/widget-tile';
import { createProofContext, guessSettings, type ProofAsk } from '../../../src/widgets/workbench/proof';
import { STARTERS } from '../../../src/widgets/workbench/starters';
import { mount } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// The tile of a dashboard, with everything it needs from the house of a trial.

const stops: (() => void)[] = [];
afterEach(() => { document.body.replaceChildren(); window.sessionStorage.clear(); for (const stop of stops.splice(0)) stop(); });

const { widget } = STARTERS.find(({ id }) => id === 'list')!;
const refused = (): UiContext => new Proxy({}, { get: (_, key) => { throw new Error(`touched: ${String(key)}`); } }) as UiContext;

type Tile = HTMLElement & { ctx: UiContext; updateComplete: Promise<unknown> };
async function tried(ask: Partial<ProofAsk>) {
  const made = createProofContext({ house: 'example', from: 'house', real: refused(), page: {}, widget, language: 'en', ...ask });
  stops.push(made.stop);
  const { ctx, store } = made;
  const open = vi.spyOn(ctx.widgets!.stores!, 'open');
  const settings = guessSettings(widget, ctx.store.getSnapshot()!, {});
  const tile = await mount<Tile>('mh-widget-tile', { spec: { kind: 'widget', id: 'trial', size: 'wide', widget: `own:${widget.id}`, settings }, ctx });
  const inside = (): Tile => tile.shadowRoot!.querySelector<Tile>('mh-own-widget')!;
  await inside().updateComplete;
  return { tile, ctx, store, open, frame: () => inside().shadowRoot!.querySelector('iframe'), text: () => inside().shadowRoot!.textContent };
}

test.each(['example', 'mine'] as const)('a tile starts the widget with what it keeps in the trial, and goes on when it is drawn again (%s)', async (house) => {
  const { tile, ctx, store, open, frame } = await tried({ house, ...(house === 'mine' ? { real: { ...fakeContext([]).ctx, get actions(): never { throw new Error('touched'); } } } : {}) });
  const first = frame();
  expect(first?.getAttribute('sandbox')).toBe('allow-scripts');
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveReturnedWith(store);
  tile.ctx = { ...ctx };
  await tile.updateComplete;
  expect(frame()).toBe(first);
});

test('one from someone else gets no frame where those may not start, nor does any where own widgets are off', async () => {
  const held = await tried({ from: 'other', page: { held: () => true } });
  expect(held.frame()).toBeNull();
  const off = await tried({ page: { safe: () => true } });
  expect(off.frame()).toBeNull();
  expect(off.text()).toContain(createTranslate('en')('widget.safe'));
});
