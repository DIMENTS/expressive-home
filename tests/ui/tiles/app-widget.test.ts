// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import '../../../src/ui/tiles/app-widget';
import { mount } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { document.body.replaceChildren(); });

test('a widget of an app starts anew when its settings change, so another layout shows at once', async () => {
  const fake = fakeContext([]);
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, appApi: async () => null };
  const spec = { kind: 'widget', id: 't-1', size: 'single', widget: 'app:com.example/channels', settings: { layout: 'panel' } } as const;
  const element = await mount<HTMLElement & { spec: unknown; updateComplete: Promise<unknown> }>('mh-app-widget', { spec, ctx: fake.ctx });
  const first = element.shadowRoot!.querySelector('iframe');
  expect(first).not.toBeNull();
  element.spec = { ...spec, settings: { layout: 'camper' } };
  await element.updateComplete;
  await element.updateComplete;
  const second = element.shadowRoot!.querySelector('iframe');
  expect(second).not.toBeNull();
  expect(second).not.toBe(first);
  element.spec = { ...spec, settings: { layout: 'camper' } };
  await element.updateComplete;
  expect(element.shadowRoot!.querySelector('iframe')).toBe(second);
});

test('a widget of an app hears the news it listens to, tells what it listens to, and starts anew when asked', async () => {
  const { encodeCrossframe, decodeCrossframe } = await import('../../../src/widgets/crossframe');
  const fake = fakeContext([]);
  const handles: { ref: string; listener: { names(): string[]; news(event: string, data: unknown): void; restart(): void }; changed: number; stopped: boolean }[] = [];
  fake.ctx.widgets = {
    boards: () => [], openBoard: () => {}, appApi: async () => null, appRow: async () => undefined,
    live: (ref, listener) => {
      const handle = { ref, listener, changed: 0, stopped: false };
      handles.push(handle);
      return { changed: () => { handle.changed += 1; }, stop: () => { handle.stopped = true; } };
    },
  };
  const spec = { kind: 'widget', id: 't-2', size: 'single', widget: 'app:com.example/channels', settings: {} } as const;
  const element = await mount<HTMLElement & { spec: unknown; updateComplete: Promise<unknown> }>('mh-app-widget', { spec, ctx: fake.ctx });
  const frame = element.shadowRoot!.querySelector('iframe')!;
  const posted: unknown[] = [];
  Object.defineProperty(frame, 'contentWindow', { value: { postMessage: (text: string) => posted.push(decodeCrossframe(text)) } });
  expect(handles).toHaveLength(1);
  expect(handles[0]!.ref).toBe('app:com.example/channels');
  window.dispatchEvent(new MessageEvent('message', { data: encodeCrossframe({ type: 'tx', event: 'registerRealtimeListener', data: 'state', callbackId: 4 }), source: frame.contentWindow as Window }));
  await new Promise((done) => setTimeout(done, 0));
  expect(handles[0]!.listener.names()).toEqual(['state']);
  expect(handles[0]!.changed).toBe(1);
  handles[0]!.listener.news('state', { on: true });
  expect(posted.at(-1)).toEqual({ type: 'cb', callbackId: 4, args: [{ on: true }] });
  handles[0]!.listener.restart();
  await element.updateComplete;
  expect(handles[0]!.stopped).toBe(true);
  expect(handles).toHaveLength(2);
  expect(element.shadowRoot!.querySelector('iframe')).not.toBe(frame);
  element.remove();
  expect(handles[1]!.stopped).toBe(true);
});

test('a widget of an app on a page the app on the hub did not serve says at once that it is only shown at home', async () => {
  const fake = fakeContext([]);
  // github.io: the dashboards are there, a way to the widgets of apps is not
  fake.ctx.widgets = { boards: () => [], openBoard: () => {} };
  const spec = { kind: 'widget', id: 't-3', size: 'single', label: 'Qiachip', widget: 'app:com.qiachip/switches', settings: {} } as const;
  const element = await mount<HTMLElement>('mh-app-widget', { spec, ctx: fake.ctx });
  const root = element.shadowRoot!;
  expect(root.querySelector('iframe')).toBeNull();
  const shown = root.querySelector('.stuck')!;
  // with its name: otherwise nobody can tell which widget it is
  expect(shown.textContent!.trim()).toBe('Qiachip: alleen thuis te zien');
  expect(root.querySelector('mh-icon')!.getAttribute('name')).toBe('info');
});

test('paired from outside: the page of the widget straight from the cloud of the hub, sandboxed, without a referrer', async () => {
  const fake = fakeContext([]);
  const asked: [string, string][] = [];
  fake.ctx.widgets = {
    boards: () => [], openBoard: () => {}, appApi: async () => null,
    appPage: (ref, id) => { asked.push([ref, id]); return 'https://5f2a00000000000000000c81.connect.athom.com/app/com.qiachip/widgets/switches/index.html?widgetInstanceId=t-4'; },
    onAppPage: () => () => {},
  };
  const spec = { kind: 'widget', id: 't-4', size: 'single', label: 'Qiachip', widget: 'app:com.qiachip/switches', settings: {} } as const;
  const element = await mount<HTMLElement>('mh-app-widget', { spec, ctx: fake.ctx });
  const frame = element.shadowRoot!.querySelector('iframe')!;
  expect(asked).toEqual([['app:com.qiachip/switches', 't-4']]);
  expect(frame.getAttribute('src')).toBe('https://5f2a00000000000000000c81.connect.athom.com/app/com.qiachip/widgets/switches/index.html?widgetInstanceId=t-4');
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
  expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
});

test('paired from outside with an app of before: it says to update the app; it waits while that is not known, and begins when it changes', async () => {
  const fake = fakeContext([]);
  let page: string | 'update' | 'wait' = 'wait';
  const listeners = new Set<() => void>();
  fake.ctx.widgets = {
    boards: () => [], openBoard: () => {}, appApi: async () => null,
    appPage: () => page,
    onAppPage: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
  const spec = { kind: 'widget', id: 't-5', size: 'single', label: 'Qiachip', widget: 'app:com.qiachip/switches', settings: {} } as const;
  const element = await mount<HTMLElement & { updateComplete: Promise<unknown> }>('mh-app-widget', { spec, ctx: fake.ctx });
  const root = element.shadowRoot!;
  expect(root.querySelector('iframe')).toBeNull();
  expect(root.querySelector('.stuck')).toBeNull();
  page = 'update';
  for (const fn of [...listeners]) fn();
  await element.updateComplete;
  expect(root.querySelector('.stuck')!.textContent!.trim()).toBe('Qiachip: werk het appje op je Homey bij');
  expect(root.querySelector('mh-icon')!.getAttribute('name')).toBe('info');
  page = 'https://5f2a00000000000000000c81.connect.athom.com/app/com.qiachip/widgets/switches/index.html?widgetInstanceId=t-5';
  for (const fn of [...listeners]) fn();
  await element.updateComplete;
  expect(root.querySelector('iframe')!.getAttribute('src')).toBe(page);
  expect(listeners.size).toBe(1);
  element.remove();
  expect(listeners.size).toBe(0);
});

test('off the page a widget of an app does not begin: not one that left before it was drawn, nor one that gets other settings there', async () => {
  const fake = fakeContext([]);
  let live = 0;
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, appApi: async () => null, live: () => { live += 1; return { changed: () => {}, stop: () => { live -= 1; } }; } };
  const spec = { kind: 'widget', id: 't-3', size: 'single', widget: 'app:com.example/channels', settings: { layout: 'panel' } } as const;
  const element = Object.assign(document.createElement('mh-app-widget'), { spec, ctx: fake.ctx }) as unknown as HTMLElement & { spec: unknown; updateComplete: Promise<unknown> };
  const frames = (): number => element.shadowRoot!.querySelectorAll('iframe').length;
  document.body.append(element);
  element.remove();
  await element.updateComplete;
  expect([live, frames()]).toEqual([0, 0]);
  document.body.append(element);
  await element.updateComplete;
  expect([live, frames()]).toEqual([1, 1]);
  element.remove();
  element.spec = { ...spec, settings: { layout: 'camper' } };
  await element.updateComplete;
  expect([live, frames()]).toEqual([0, 0]);
  document.body.append(element);
  await element.updateComplete;
  expect([live, frames()]).toEqual([1, 1]);
});
