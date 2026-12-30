// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { UiContext } from '../../../src/ui/app/context';
import '../../../src/ui/tiles/index';
import type { MhOwnWidget, OwnTrial } from '../../../src/ui/tiles/own-widget';
import { createTile } from '../../../src/ui/tiles/registry';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import type { ProofLine } from '../../../src/widgets/host';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// The tile of an own widget that is tried out: who made it hears what it does, and it is light or dark of its own.

type Message = Record<string, unknown>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
});
afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-mode');
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const read = (): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'card', name: 'Card', html: '<p>Hi</p>', css: '', js: '', permissions: [], settings: [] });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};

async function setup(proof: OwnTrial | null) {
  const card = read();
  const ctx: UiContext = { ...fakeContext([]).ctx, widgets: { boards: () => [], openBoard: () => {}, own: () => [card] } };
  const spec: WidgetTileSpec = { kind: 'widget', id: 'trial', size: 'single', widget: 'own:card', settings: {} };
  const tile = createTile(spec, ctx, 'comfortable') as MhWidgetTile;
  tile.proof = proof;
  document.body.append(tile);
  await tile.updateComplete;
  const own = inside<MhOwnWidget>(tile, 'mh-own-widget');
  await own.updateComplete;
  const frame = inside<HTMLIFrameElement>(own, 'iframe');
  const sent: Message[] = [];
  const page = { postMessage: (message: Message) => { sent.push(structuredClone(message)); } };
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: page });
  const say = (message: Message): void => { window.dispatchEvent(new MessageEvent('message', { data: { eh: 'widget', ...message }, source: page as unknown as Window })); };
  const of = (type: string): Message[] => sent.filter((message) => message['type'] === type);
  const settle = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(0); await tile.updateComplete; await own.updateComplete; };
  say({ type: 'hello' });
  frame.dispatchEvent(new Event('load'));
  await settle();
  return { tile, own, frame, say, of, settle, shown: () => own.shadowRoot!.querySelector('iframe') };
}
function trial(over: Partial<OwnTrial> = {}) {
  const lines: ProofLine[] = [];
  const said: unknown[] = [];
  const proof: OwnTrial = { mode: 'light', fault: (fault) => said.push(fault), pointed: (piece) => said.push(piece), log: (line) => lines.push(line), state: (state) => said.push(state), ...over };
  return { proof, lines, said };
}
const modeOf = (message: Message | undefined): unknown => (message?.['theme'] as { mode?: unknown } | undefined)?.mode;

test('in a trial the frame says more, and who tries it hears that and how it goes', async () => {
  const { proof, lines, said } = trial();
  const s = await setup(proof);
  s.say({ type: 'ready' });
  await s.settle();
  s.say({ type: 'fault', kind: 'run', message: 'x is not defined', line: 3, column: 1 });
  expect(lines).toEqual([expect.objectContaining({ kind: 'ready' })]);
  expect(said).toEqual(['loading', 'ready', expect.objectContaining({ kind: 'run', message: 'x is not defined', line: 3 })]);

  s.own.point({ x: 4, y: 6 });
  expect(s.of('point')).toEqual([expect.objectContaining({ x: 4, y: 6 })]);
  s.say({ type: 'pointed', tag: 'p', id: '', classes: [], parents: [], rect: { x: 0, y: 0, width: 5, height: 5 }, at: [0], rules: [] });
  expect(said.at(-1)).toEqual(expect.objectContaining({ tag: 'p' }));
});

test('it is light or dark by the trial, and another of the two goes to the frame that is there', async () => {
  document.documentElement.dataset['mode'] = 'light';
  const { proof } = trial({ mode: 'dark' });
  const s = await setup(proof);
  expect(modeOf(s.of('load')[0])).toBe('dark');
  s.tile.proof = { ...proof, mode: 'light' };
  await s.settle();
  expect(modeOf(s.of('theme').at(-1))).toBe('light');
  expect(s.shown()).toBe(s.frame);
});

test('a tile of a dashboard says nothing more, and nothing can be pointed at in it', async () => {
  document.documentElement.dataset['mode'] = 'dark';
  const s = await setup(null);
  s.say({ type: 'ready' });
  await s.settle();
  s.own.point({ x: 4, y: 6 });
  expect([modeOf(s.of('load')[0]), s.of('point'), s.tile.proof, s.own.proof]).toEqual(['dark', [], null, null]);
});
