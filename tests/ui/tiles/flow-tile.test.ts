// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { NOTHING_FREE, type FreePlaces } from '../../../src/theme/css/free-places';
import { starterText } from '../../../src/templates/starters';
import { shapeRoom, wideRoom, type ShapeName } from '../../../src/theme/shapes';
import { sanitizeCss } from '../../../src/theme/css/sanitize';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import { FLOW_FEEDBACK_MS, flowTileStyles, type MhFlowTile } from '../../../src/ui/tiles/flow-tile';
import type { BoxContext, DashboardStatus, StyleContext, UiContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { inside, record, settle } from '../../helpers/mount';
import { createTranslate } from '../../../src/i18n/index';
import { structure } from '../../helpers/structure';
import { inFace } from '../../helpers/template-texts';
import { templatesOf } from '../../helpers/templates-context';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

const spec = { kind: 'flow', id: 'f1:flow', flowId: 'f1', flowKind: 'flow', size: 'single' } as const;

async function setup(result: boolean, status: Partial<DashboardStatus> = {}, flowId = 'f1', startable = true) {
  const fake = fakeContext([], status, [{ id: flowId, name: 'Alles uit', kind: 'flow', startable }]);
  fake.actions.startFlow.mockResolvedValue(result);
  const tile = createTile({ ...spec, flowId }, fake.ctx, 'comfortable') as MhFlowTile;
  document.body.append(tile);
  await tile.updateComplete;
  return { ...fake, tile };
}

const iconName = (tile: MhFlowTile) => inside(tile, 'mh-icon').getAttribute('name');

test('a flow tile carries the name of its flow', async () => {
  const { tile } = await setup(true);
  expect(inside(tile, 'button').textContent).toContain('Alles uit');
  expect(tile.flowName).toBe('Alles uit');
});

test('a flow tile starts the flow and shows that it worked', async () => {
  expect(FLOW_FEEDBACK_MS).toBe(1400);
  const { tile, actions } = await setup(true);
  inside(tile, 'button').click();
  await vi.waitFor(() => expect(actions.startFlow).toHaveBeenCalledWith('f1', 'flow'));
  await settle(tile);
  await settle(tile);
  expect(iconName(tile)).toBe('check_circle');
  vi.advanceTimersByTime(FLOW_FEEDBACK_MS);
  await settle(tile);
  expect(iconName(tile)).toBe('play_arrow');
});

test('a flow tile shows that it failed', async () => {
  const { tile } = await setup(false);
  inside(tile, 'button').click();
  await Promise.resolve();
  await settle(tile);
  await settle(tile);
  expect(iconName(tile)).toBe('error');
  vi.advanceTimersByTime(FLOW_FEEDBACK_MS);
  await settle(tile);
  expect(iconName(tile)).toBe('play_arrow');
});

test('a flow tile is disabled without the right to start flows', async () => {
  const { tile, actions } = await setup(true, { canStartFlows: false });
  const button = inside<HTMLButtonElement>(tile, 'button');
  expect(button.disabled).toBe(true);
  button.click();
  tile.click();
  expect(actions.startFlow).not.toHaveBeenCalled();
});

test('a second tap while a flow is starting does nothing', async () => {
  const { tile, actions } = await setup(true);
  let finish: (ok: boolean) => void = () => {};
  actions.startFlow.mockImplementation(() => new Promise<boolean>((resolve) => { finish = resolve; }));
  inside(tile, 'button').click();
  inside(tile, 'button').click();
  expect(actions.startFlow).toHaveBeenCalledTimes(1);
  finish(true);
  await settle(tile);
  inside(tile, 'button').click();
  expect(actions.startFlow).toHaveBeenCalledTimes(2);
});

test('a button starts its flow without the right to start flows', async () => {
  const { tile, actions } = await setup(true, { canStartFlows: false }, 'button:film');
  expect(inside<HTMLButtonElement>(tile, 'button').disabled).toBe(false);
  inside(tile, 'button').click();
  expect(actions.startFlow).toHaveBeenCalledWith('button:film', 'flow');
});

test('a button whose flows are all off is disabled, until one is on again', async () => {
  const { tile, actions, store, flush } = await setup(true, {}, 'button:film', false);
  const button = () => inside<HTMLButtonElement>(tile, 'button');
  expect(button().disabled).toBe(true);
  button().click();
  expect(actions.startFlow).not.toHaveBeenCalled();
  store.apply({ type: 'structure', zones: {}, flows: [{ id: 'button:film', name: 'Film', kind: 'flow', startable: true }] });
  flush();
  await settle(tile);
  expect([button().disabled, tile.flowName]).toEqual([false, 'Film']);
  // gone: pressing it says so
  store.apply({ type: 'structure', zones: {}, flows: [] });
  flush();
  await settle(tile);
  expect([button().disabled, tile.flowName]).toEqual([false, 'Flow verdwenen']);
});

test('own CSS can name a flow button from version 2 on; before that, and without own CSS, it has no name', async () => {
  const { tile, ctx } = await setup(true);
  const name = () => inside(tile, 'button').getAttribute('part');
  expect(name()).toBeNull();
  for (const [version, part] of [[0, null], [1, null], [2, 'flow'], [3, 'flow'], [1, null]] as const) {
    tile.ctx = { ...ctx, box: { ...PLAIN_BOX, version } };
    await settle(tile);
    expect([version, name()]).toEqual([version, part]);
  }
  tile.ctx = { ...ctx, box: { ...PLAIN_BOX, version: 2 } };
  tile.editing = true;
  await settle(tile);
  expect(name()).toBe('flow');
});

// ----- its own icon -----

/** A file of the house behind this name, as an icon. */
const withIcon = (ctx: UiContext, name: string): UiContext => ({
  ...ctx, files: { version: () => 1, find: (ref: string, kind: string) => (ref === name && kind === 'icon' ? { info: { other: false }, address: () => `blob:${name}` } : null) },
}) as unknown as UiContext;
const iconOf = (tile: MhFlowTile) => { const icon = inside<HTMLElement & { file: unknown }>(tile, 'mh-icon'); return [icon.getAttribute('name'), icon.file ?? null]; };

test('the icon that was chosen for a flow button stands on it, also while it is arranged; the tick and the error mark after a start are of the dashboard', async () => {
  const { tile, ctx } = await setup(true);
  expect(iconOf(tile)).toEqual(['play_arrow', null]);
  tile.spec = { ...spec, iconFile: { file: 'asset:film', colours: true } };
  tile.ctx = withIcon(ctx, 'asset:film');
  await settle(tile);
  const own = ['play_arrow', { address: 'blob:asset:film', colours: true }];
  expect(iconOf(tile)).toEqual(own);
  tile.editing = true;
  await settle(tile);
  expect(iconOf(tile)).toEqual(own);
  tile.editing = false;
  await settle(tile);
  inside(tile, 'button').click();
  for (let i = 0; i < 3; i += 1) await settle(tile);
  expect(iconOf(tile)).toEqual(['check_circle', null]);
});

// ----- an inside that own CSS draws -----

const freeing = (tile: FreePlaces['tile'], extra: Partial<BoxContext> = {}): BoxContext => ({ ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile }, ...extra });
const NO_STYLE: StyleContext = { iconFiles: {}, shape: null, ownLetters: false };
const cutTo = (name: ShapeName): StyleContext => ({ ...NO_STYLE, shape: { name, room: shapeRoom(name), mask: null } });
const parts = (element: Element): string[] => (element.getAttribute('part') ?? '').split(' ').filter(Boolean);
const isFree = (tile: Element): boolean => tile.shadowRoot!.querySelector('.inside') !== null;

async function drawn({ box = freeing(['flow']), status = {}, result = true, props = {}, style, startable = true, id = 'f1', density = 'comfortable' }: {
  box?: BoxContext; status?: Partial<DashboardStatus>; result?: boolean; props?: Partial<MhFlowTile>; style?: StyleContext; startable?: boolean; id?: string; density?: MhFlowTile['density'];
} = {}) {
  const made = await setup(result, status, id, startable);
  Object.assign(made.tile, { ctx: { ...made.ctx, box, ...(style ? { style } : {}) }, density, ...props });
  await settle(made.tile);
  return made;
}
const pill = (tile: Element): Element | null => tile.shadowRoot!.querySelector('.layer .pill');

test('own CSS for the inside of a flow button frees it, and no rule of before does', () => {
  const free = (css: string) => sanitizeCss(css, { list: 'wide', keyframes: 'k', version: 2 }).free.tile;
  expect(free('::part(tile-inside kind-flow) { background: #123456; }')).toEqual(['flow']);
  expect(free('::part(flow) { background: #123456; } ::part(slider) { background: #123456; }')).toEqual([]);
});

test('a flow button is drawn freely where own CSS draws its kind, and every other one is what it always was', async () => {
  const { tile } = await drawn({ box: freeing([]) });
  const plain = structure(tile);
  for (const [box, free] of [[freeing(['light']), false], [freeing(['flow']), true], [freeing('all'), true], [freeing([]), false]] as const) {
    tile.ctx = { ...tile.ctx, box };
    await settle(tile);
    expect([box.free.tile, isFree(tile)]).toEqual([box.free.tile, free]);
    if (!free) expect(structure(tile)).toBe(plain);
  }
});

test('a free flow button: what own CSS draws lies under the one real button, that has its name', async () => {
  for (const density of ['comfortable', 'compact', 'phone'] as const) {
    const { tile, actions } = await drawn({ density });
    const box = inside(tile, '.tile');
    expect([...box.children].map((own) => own.classList[own.classList.length - 1])).toEqual(['inside', 'keep', 'touch', 'layer']);
    // it is the button it was for own CSS, in the colours that has for it
    expect(parts(box)).toEqual(['flow']);
    const [own, keep, layer] = ['.inside', '.keep', '.layer'].map((which) => inside(tile, which)) as [HTMLElement, HTMLElement, HTMLElement];
    expect(own.className).toBe('outer inside');
    expect([own, keep, layer].map((element) => element.getAttribute('aria-hidden'))).toEqual(['true', 'true', 'true']);
    const named = [own, ...own.querySelectorAll('[part]')].map(parts);
    expect(named.map(([name]) => name)).toEqual(['tile-inside', 'tile-backdrop', 'tile-head', 'tile-icon', 'tile-text', 'tile-name']);
    for (const [name, ...rest] of named) expect([name, rest]).toEqual([name, ['off', 'free', 'kind-flow']]);
    expect(own.textContent).toContain('Alles uit');
    // the plain one is there unseen, for its size, and nothing in it has a name
    expect([keep.textContent!.trim(), keep.querySelectorAll('[part]').length]).toEqual(['Alles uit', 0]);
    const buttons = tile.shadowRoot!.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect([buttons[0]!.getAttribute('aria-label'), buttons[0]!.childElementCount, buttons[0]!.disabled, parts(buttons[0]!)]).toEqual(['Alles uit', 0, false, []]);
    buttons[0]!.click();
    expect(actions.startFlow).toHaveBeenCalledTimes(1);
    document.body.replaceChildren();
  }
});

test('nothing own CSS draws catches a tap, and its button lies over all of it', () => {
  const css = flowTileStyles.cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).toMatch(/\.free > \.face\.touch \{[^}]*position: absolute; inset: 0; z-index: var\(--layer-box-hit\)/);
  expect(css).toMatch(/\.free > \.layer \{[^}]*z-index: var\(--layer-box-top\)[^}]*pointer-events: none/);
  // and where the boxes are asked for, that of a flow button is shown as well
  expect(css).toMatch(/:host\(\[boxes\]\) \.free[^{]*\{ outline: var\(--box-outline-width\) dashed/);
});

test('what came of a start the dashboard says itself, over what own CSS draws, whatever became of the icon', async () => {
  for (const [result, icon, words] of [[true, 'check_circle', 'Gestart'], [false, 'error', 'Niet gestart']] as const) {
    const { tile } = await drawn({ result });
    const before = inside(tile, '.inside').innerHTML;
    expect(pill(tile)).toBeNull();
    inside(tile, 'button').click();
    for (let i = 0; i < 3; i += 1) await settle(tile);
    expect([pill(tile)!.querySelector('mh-icon')!.getAttribute('name'), pill(tile)!.textContent!.trim()]).toEqual([icon, words]);
    expect(inside(tile, '.layer').contains(pill(tile))).toBe(true);
    // own CSS can have taken the icon away: nothing of this is only there
    expect(inside(tile, '.inside').innerHTML).toBe(before);
    vi.advanceTimersByTime(FLOW_FEEDBACK_MS);
    await settle(tile);
    expect(pill(tile)).toBeNull();
    document.body.replaceChildren();
  }
  // in letters of the app, whatever own CSS or the theme has
  expect(flowTileStyles.cssText).toMatch(/\.layer \{[^}]*font-family: var\(--font-family-safe\)/);
});

test('a free flow button that may not start, or is off, is disabled under a veil', async () => {
  for (const given of [{ status: { canStartFlows: false } }, { id: 'button:film', startable: false }]) {
    const { tile, actions } = await drawn(given);
    const button = inside<HTMLButtonElement>(tile, 'button');
    expect(button.disabled).toBe(true);
    button.click();
    inside(tile, '.tile').click();
    expect(actions.startFlow).not.toHaveBeenCalled();
    expect([tile.state, parts(inside(tile, '.inside'))]).toEqual(['unavailable', ['tile-inside', 'unavailable', 'free', 'kind-flow']]);
    document.body.replaceChildren();
  }
  expect(flowTileStyles.cssText).toMatch(/:host\(\[state="unavailable"\]\) \.tile\.free > \.face\.touch \{ background: var\(--box-veil-bg\)/);
});

test('the veil over a flow button is there from its first drawing on, and comes and goes with the flows of a button', async () => {
  const fake = fakeContext([], {}, [{ id: 'button:film', name: 'Film', kind: 'flow', startable: false }]);
  for (const templates of [undefined, templatesOf(() => undefined, { tpl: STRAK }, { kinds: { any: 'tpl' } })]) {
    fake.store.apply({ type: 'structure', zones: {}, flows: [{ id: 'button:film', name: 'Film', kind: 'flow', startable: false }] });
    const tile = createTile({ ...spec, flowId: 'button:film' }, { ...fake.ctx, box: freeing(templates ? [] : ['flow']), ...(templates ? { templates } : {}) }, 'comfortable') as MhFlowTile;
    const drawings = vi.spyOn(tile as unknown as { render(): unknown }, 'render');
    const says = async (): Promise<unknown[]> => {
      await tile.updateComplete;
      return [drawings.mock.calls.length, isFree(tile), tile.state, tile.getAttribute('state'), inside<HTMLButtonElement>(tile, 'button').disabled];
    };
    document.body.append(tile);
    expect(await says()).toEqual([1, true, 'unavailable', 'unavailable', true]);
    for (const [at, startable] of [true, false, true].entries()) {
      fake.store.apply({ type: 'structure', zones: {}, flows: [{ id: 'button:film', name: 'Film', kind: 'flow', startable }] });
      fake.flush();
      expect(await says()).toEqual([at + 2, true, ...(startable ? ['neutral', 'neutral'] : ['unavailable', 'unavailable']), !startable]);
    }
    tile.remove();
  }
});

test('while it is arranged a free flow button opens its menu, and one that is hidden now is the plain one', async () => {
  const { tile, actions, ctx } = await drawn({ props: { editing: true } });
  const menus = record(tile, 'tile-menu');
  expect([isFree(tile), inside(tile, 'button').getAttribute('aria-label')]).toEqual([true, 'Alles uit, menu openen']);
  inside(tile, 'button').click();
  expect([menus, actions.startFlow.mock.calls.length]).toEqual([[{ tileId: spec.id }], 0]);
  tile.ctx = { ...tile.ctx, smart: Object.assign(Object.create(ctx.smart!) as NonNullable<UiContext['smart']>, { tile: () => ({ hidden: true, level: null, levels: {} }) }) };
  await settle(tile);
  expect([tile.concealed, isFree(tile)]).toEqual([true, false]);
});

test('a flow button goes back to the plain one where its inside was measured to go wrong, for that size alone, and keeps the focus', async () => {
  const { tile } = await drawn();
  const key = (tile as unknown as { insideKey: string }).insideKey;
  expect(key).toBe('text comfortable flow half');
  inside(tile, 'button').focus();
  tile.ctx = { ...tile.ctx, box: freeing(['flow'], { fell: new Set([key]) }) };
  await settle(tile);
  expect([isFree(tile), tile.shadowRoot!.activeElement?.localName]).toEqual([false, 'button']);
  tile.spec = { ...spec, cols: 1 };
  await settle(tile);
  expect([isFree(tile), tile.shadowRoot!.activeElement?.localName]).toEqual([true, 'button']);
});

test('a flow button looks for the focus only when it is drawn in another way and the page has it in there', async () => {
  const { tile, ctx } = await drawn({ box: freeing([]) });
  const asked = vi.spyOn(tile.shadowRoot!, 'activeElement', 'get');
  tile.requestUpdate();
  await settle(tile);
  for (const editing of [true, false]) {
    tile.editing = editing;
    await settle(tile);
  }
  expect(asked).not.toHaveBeenCalled();
  for (const change of [{ ctx: { ...ctx, box: freeing(['flow']) } }, { ctx: { ...ctx, box: freeing([]) } }, { editing: true }, { editing: false }] as Partial<MhFlowTile>[]) {
    asked.mockRestore();
    inside(tile, 'button').focus();
    Object.assign(tile, change);
    await settle(tile);
    expect(tile.shadowRoot!.activeElement?.localName).toBe('button');
  }
});

test('a free flow button tells once what comes of its name: right, out of the button, or not to be read where the theme came from elsewhere', async () => {
  let name = [18, 20];
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, top, width, height] = this.classList.contains('name') ? [54, name[0]!, 90, name[1]!] : [0, 0, 212, 56];
    return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(212);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(56);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const found = async (css: Record<string, string> = {}, more: Parameters<typeof drawn>[0] = {}): Promise<unknown[]> => {
    const report = vi.fn();
    const { tile } = await drawn({ box: freeing(['flow'], { report, house: false }), ...more });
    for (const [property, value] of Object.entries(css)) inside(tile, '.inside .name').style.setProperty(property, value);
    for (const run of frames.splice(0)) run(0);
    tile.remove();
    return report.mock.calls.map(([key, kind, was]) => [key === (tile as unknown as { insideKey: string }).insideKey, kind, was]);
  };
  expect(await found({ color: 'rgb(0, 0, 0)', 'background-color': 'rgb(240, 240, 240)' })).toEqual([[true, 'flow', 'ok']]);
  // letters that are too high for it
  name = [-8, 72];
  expect(await found()).toEqual([[true, 'flow', 'outside']]);
  name = [18, 20];
  const dark = { color: 'rgb(10, 10, 10)', 'background-color': 'rgb(12, 12, 12)' };
  expect(await found(dark)).toEqual([[true, 'flow', 'unreadable']]);
  // under the veil it is not there to be read, and what is arranged is not measured
  expect(await found(dark, { status: { canStartFlows: false } })).toEqual([[true, 'flow', 'ok']]);
  expect(await found(dark, { props: { editing: true } })).toEqual([]);
});

test('a shape of the theme cuts a flow button too, and hands it the room in that for one line', async () => {
  const roomOf = (tile: HTMLElement): Record<string, string> => Object.fromEntries(Array.from({ length: tile.style.length }, (_, at) => tile.style.item(at)).filter((name) => name.startsWith('--_')).map((name) => [name, tile.style.getPropertyValue(name)]));
  const { tile, ctx } = await drawn({ box: freeing('all', { version: 0 }), style: cutTo('cookie-12') });
  expect(inside(tile, '.tile').matches('.free.shaped:not(.masked)')).toBe(true);
  const [left, top, right, bottom] = wideRoom('cookie-12', 46);
  expect(roomOf(tile)).toMatchObject({ '--_from-left': `${left}%`, '--_from-top': `${top}%`, '--_from-right': `${right}%`, '--_from-bottom': `${bottom}%` });
  // the round ends of a pill are as wide as it is high
  tile.ctx = { ...tile.ctx, style: cutTo('pill') };
  await settle(tile);
  expect(roomOf(tile)['--_from-left']).toMatch(/^min\([\d.]+%, calc\(var\(--flow-height\) \* 0\.\d+\)\)$/);
  tile.ctx = { ...tile.ctx, style: { ...NO_STYLE, shape: { room: [10, 20, 30, 40], mask: 'data:image/svg+xml,%3Csvg/%3E' } } };
  await settle(tile);
  expect([inside(tile, '.tile').matches('.free.shaped.masked'), roomOf(tile)['--_from-left']]).toEqual([true, '10%']);
  tile.ctx = { ...ctx, box: freeing([]), style: NO_STYLE };
  await settle(tile);
  expect([isFree(tile), roomOf(tile)]).toEqual([false, {}]);
});

test('own CSS of before a flow button had names comes to nothing of one that a shape of the theme frees', async () => {
  for (const version of [0, 1]) {
    const { tile } = await drawn({ box: freeing('all', { version }), style: cutTo('cookie-12') });
    expect([version, inside(tile, '.tile').matches('.free.shaped'), tile.shadowRoot!.querySelectorAll('[part]').length]).toEqual([version, true, 0]);
  }
  const { tile } = await drawn({ box: freeing('all'), style: cutTo('cookie-12') });
  expect([...tile.shadowRoot!.querySelectorAll('[part]')].map((own) => parts(own)[0])).toEqual(['flow', 'tile-inside', 'tile-backdrop', 'tile-head', 'tile-icon', 'tile-text', 'tile-name']);
});

// ----- a template -----

/** The template that has no icon and no word of its own, for whatever kind of tile. */
const STRAK = starterText('tpl-start-plain', createTranslate('nl'))!;
async function withTemplate(text: string, more: Parameters<typeof drawn>[0] = {}, given: Parameters<typeof templatesOf>[2] = {}) {
  const made = await drawn({ box: freeing([]), ...more });
  const { tile } = made;
  tile.ctx = { ...tile.ctx, templates: templatesOf(() => undefined, { tpl: text }, { kinds: { any: 'tpl' }, ...given }) };
  await settle(tile);
  await tile.shadowRoot!.querySelector('mh-template-face')?.updateComplete;
  return made;
}
const templateOf = (tile: Element) => tile.shadowRoot!.querySelector('mh-template-face');
const wordsIn = (node: Node): string[] => (node.nodeType === Node.TEXT_NODE ? [node.textContent!.trim()].filter(Boolean) : [...node.childNodes].flatMap(wordsIn));
const saysOn = (tile: Element): string => { const face = templateOf(tile); return face ? wordsIn(face.shadowRoot!).join(' ') : ''; };

test('without a template that was chosen for it a flow button is what it always was', async () => {
  const plain = structure((await drawn({ box: freeing([]) })).tile);
  for (const given of [{ kinds: {} }, { kinds: { light: 'tpl' } }, { safe: true }]) {
    const { tile } = await withTemplate(STRAK, {}, given);
    expect([templateOf(tile), structure(tile)]).toEqual([null, plain]);
  }
});

test('a template draws the name of a flow and nothing of a value or of what can be set, under the one real button', async () => {
  const { tile, actions } = await withTemplate(STRAK);
  const box = inside(tile, '.tile');
  expect([box.className, parts(box), saysOn(tile)]).toEqual(['tile flow free templated', ['flow'], 'Alles uit']);
  expect([...box.children].map((own) => own.classList[own.classList.length - 1])).toEqual(['inside', 'touch', 'layer']);
  expect(templateOf(tile)!.closest('.inside')!.getAttribute('aria-hidden')).toBe('true');
  const buttons = tile.shadowRoot!.querySelectorAll('button');
  expect([buttons.length, buttons[0]!.getAttribute('aria-label'), buttons[0]!.disabled, buttons[0]!.hasAttribute('aria-describedby')]).toEqual([1, 'Alles uit', false, false]);
  buttons[0]!.click();
  expect(actions.startFlow).toHaveBeenCalledTimes(1);
  const { tile: more } = await withTemplate(inFace('<name/><toggle/><buttons/><dial/><text>Tik maar</text>'));
  expect([saysOn(more), more.shadowRoot!.querySelectorAll('.laid, mh-dial, mh-slider, mh-switch').length]).toEqual(['Alles uit Tik maar', 0]);
  // what it says besides is told as well
  expect([inside(more, 'button').getAttribute('aria-describedby'), inside(more, '#said').textContent]).toEqual(['said', 'Tik maar']);
});

test('what came of a start stands over the template as well, which hears that the flow is busy', async () => {
  for (const [result, icon, words, says] of [[true, 'check_circle', 'Gestart', 'Alles uit Bezig'], [false, 'error', 'Niet gestart', 'Alles uit Starten']] as const) {
    const { tile } = await withTemplate(inFace('<name/><state/>'), { result });
    expect([pill(tile), saysOn(tile)]).toEqual([null, 'Alles uit Starten']);
    inside(tile, 'button').click();
    for (let i = 0; i < 3; i += 1) await settle(tile);
    expect([pill(tile)!.querySelector('mh-icon')!.getAttribute('name'), pill(tile)!.textContent!.trim(), saysOn(tile)]).toEqual([icon, words, says]);
    vi.advanceTimersByTime(FLOW_FEEDBACK_MS);
    await settle(tile);
    expect([pill(tile), saysOn(tile)]).toEqual([null, 'Alles uit Starten']);
    document.body.replaceChildren();
  }
});

test('a flow button with a template that may not start is disabled under the veil, opens its menu while it is arranged, and is the plain one while it is hidden', async () => {
  const off = await withTemplate(STRAK, { status: { canStartFlows: false } });
  expect([inside<HTMLButtonElement>(off.tile, 'button').disabled, off.tile.state, inside(off.tile, 'button').getAttribute('aria-label')]).toEqual([true, 'unavailable', 'Alles uit']);
  const { tile, actions } = await withTemplate(STRAK, { props: { editing: true } });
  const menus = record(tile, 'tile-menu');
  inside(tile, 'button').click();
  expect([menus, actions.startFlow.mock.calls.length, inside(tile, 'button').getAttribute('aria-label')]).toEqual([[{ tileId: spec.id }], 0, 'Alles uit, menu openen']);
  tile.ctx = { ...tile.ctx, smart: Object.assign(Object.create(tile.ctx.smart!) as NonNullable<UiContext['smart']>, { tile: () => ({ hidden: true, level: null, levels: {} }) }) };
  await settle(tile);
  expect([tile.concealed, templateOf(tile), tile.hasAttribute('templated')]).toEqual([true, null, false]);
});

test('a template goes before own CSS that draws the inside of a flow button, and gets no shape of the theme', async () => {
  const { tile } = await withTemplate(STRAK, { box: freeing('all'), style: cutTo('cookie-12') });
  expect([inside(tile, '.tile').className, tile.style.getPropertyValue('--_from-left'), tile.shadowRoot!.querySelector('.keep, [part~="tile-name"]')]).toEqual(['tile flow free templated', '', null]);
  expect((tile as unknown as { insideKey: string }).insideKey).toBe('text tpl@1 comfortable flow half');
  // and it is as high as a flow button at the least, not as a tile
  expect(flowTileStyles.cssText).toMatch(/:host\(\[templated\]\) \{ --_high: var\(--flow-height\)/);
});
