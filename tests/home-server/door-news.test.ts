import { expect, test } from 'vitest';
import { createDoorNews, DOOR_NEWS, type DoorNewsAnswer } from '../../src/home-server/door-news';
import type { Want } from '../../src/home-server/app-live';

// The news of apps for a page away from home: the page asks for it now and then, so what came in the meantime waits for
// it, per tab, within limits; what does not fit or waits too long becomes a gap, and that app's widgets begin anew.

const RELAY = 'app:com.example.relay/switches';
const LAMP = 'app:com.example.lamp/w';
const wants = (...refs: string[]): Want[] => refs.map((ref) => ({ ref, events: ['changed'] }));

function setup() {
  let now = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const told: [string, Want[]][] = [];
  const dropped: string[] = [];
  let listener: ((streams: string[], event: 'app-event' | 'app-gap', text: string, app: string) => void) | null = null;
  const news = createDoorNews({
    boot: 'b1',
    live: {
      want: (stream, list) => { told.push([stream, list]); },
      drop: (stream) => { dropped.push(stream); },
      subscribe: (fn) => { listener = fn; return () => { listener = null; }; },
    },
    now: () => now,
    setTimeout: (fn, ms) => { const timer = { at: now + ms, fn }; timers.push(timer); return timer; },
    clearTimeout: (handle) => { const at = timers.indexOf(handle as never); if (at !== -1) timers.splice(at, 1); },
  });
  const later = (ms: number): void => {
    now += ms;
    for (const timer of timers.splice(0).sort((a, b) => a.at - b.at)) if (timer.at <= now) timer.fn(); else timers.push(timer);
  };
  const say = (streams: string[], app: string, event: string, data: unknown): void => listener?.(streams, 'app-event', JSON.stringify({ app, event, data }), app);
  const gap = (streams: string[], app: string): void => listener?.(streams, 'app-gap', JSON.stringify({ app }), app);
  return { news, told, dropped, later, say, gap, listening: () => listener !== null };
}

test('a tab tells what it listens to; the hub is told only when that changes', () => {
  const s = setup();
  const first = s.news.ask('dev1', 'page0001', wants(RELAY), undefined);
  expect(first).toEqual({ cursor: expect.any(String), news: [], gaps: [] });
  expect(s.told).toEqual([['door:dev1:page0001', wants(RELAY)]]);
  s.news.ask('dev1', 'page0001', null, first.cursor);
  s.news.ask('dev1', 'page0001', wants(RELAY), first.cursor);
  expect(s.told).toHaveLength(1);
  s.news.ask('dev1', 'page0001', wants(RELAY, LAMP), first.cursor);
  expect(s.told).toEqual([['door:dev1:page0001', wants(RELAY)], ['door:dev1:page0001', wants(RELAY, LAMP)]]);
});

test('news waits for the tab it is for until the tab says it has it', () => {
  const s = setup();
  const one = s.news.ask('dev1', 'pageAAAA', wants(RELAY), undefined);
  const two = s.news.ask('dev1', 'pageBBBB', wants(LAMP), undefined);
  s.say(['door:dev1:pageAAAA'], 'com.example.relay', 'changed', { on: true });
  s.say(['door:dev1:pageBBBB', 'some-home-stream'], 'com.example.lamp', 'changed', 1);
  const a = s.news.ask('dev1', 'pageAAAA', null, one.cursor);
  expect(a.news).toEqual([{ app: 'com.example.relay', event: 'changed', data: { on: true } }]);
  // the answer did not arrive: asked again with the same cursor, it comes again
  expect(s.news.ask('dev1', 'pageAAAA', null, one.cursor).news).toEqual(a.news);
  expect(s.news.ask('dev1', 'pageAAAA', null, a.cursor).news).toEqual([]);
  expect(s.news.ask('dev1', 'pageBBBB', null, two.cursor).news).toEqual([{ app: 'com.example.lamp', event: 'changed', data: 1 }]);
});

test('what does not fit, or waits too long, becomes a gap of its app', () => {
  const s = setup();
  const start = s.news.ask('dev1', 'page0001', wants(RELAY, LAMP), undefined);
  const big = 'x'.repeat(30 * 1024);
  for (let i = 0; i < 10; i += 1) s.say(['door:dev1:page0001'], 'com.example.relay', 'changed', big);
  s.say(['door:dev1:page0001'], 'com.example.lamp', 'changed', 'small');
  const answer = s.news.ask('dev1', 'page0001', null, start.cursor);
  expect(answer.gaps).toEqual(['com.example.relay']);
  expect(JSON.stringify(answer).length).toBeLessThanOrEqual(DOOR_NEWS.bytes + 1024);
  expect(answer.news.at(-1)).toEqual({ app: 'com.example.lamp', event: 'changed', data: 'small' });
  s.say(['door:dev1:page0001'], 'com.example.lamp', 'changed', 'late');
  s.later(DOOR_NEWS.keepMs + 1);
  const after = s.news.ask('dev1', 'page0001', null, answer.cursor);
  expect(after).toMatchObject({ news: [], gaps: ['com.example.lamp'] });
  expect(s.news.ask('dev1', 'page0001', null, after.cursor)).toMatchObject({ news: [], gaps: [] });
});

test('a gap the hub tells is passed on, once per app', () => {
  const s = setup();
  const start = s.news.ask('dev1', 'page0001', wants(RELAY), undefined);
  s.gap(['door:dev1:page0001'], 'com.example.relay');
  s.gap(['door:dev1:page0001'], 'com.example.relay');
  expect(s.news.ask('dev1', 'page0001', null, start.cursor).gaps).toEqual(['com.example.relay']);
});

test('a cursor of another start of the app, of a stream that was let go, or from the future: everything anew', () => {
  const s = setup();
  const start = s.news.ask('dev1', 'page0001', wants(RELAY), undefined);
  for (const cursor of ['other.1.0', start.cursor.replace(/\d+$/, '99'), 'onzin', 12]) {
    expect(s.news.ask('dev1', 'page0001', null, cursor)).toMatchObject({ reset: true, news: [], gaps: [] });
  }
  s.later(DOOR_NEWS.idleMs + 1);
  const fresh = s.news.ask('dev1', 'page0001', null, start.cursor);
  expect(fresh.reset).toBe(true);
  expect(s.news.ask('dev1', 'page0001', wants(RELAY), fresh.cursor)).toEqual({ cursor: expect.any(String), news: [], gaps: [] });
});

test('a tab that stops asking is let go after a minute; all tabs of a device that is unpaired at once', () => {
  const s = setup();
  s.news.ask('dev1', 'page0001', wants(RELAY), undefined);
  s.news.ask('dev2', 'page0002', wants(RELAY), undefined);
  s.later(DOOR_NEWS.idleMs - 1000);
  s.news.ask('dev2', 'page0002', null, undefined);
  s.later(1001);
  expect(s.dropped).toEqual(['door:dev1:page0001']);
  s.news.dropDevice('dev2');
  expect(s.dropped).toEqual(['door:dev1:page0001', 'door:dev2:page0002']);
  s.later(DOOR_NEWS.idleMs * 2);
  expect(s.dropped).toHaveLength(2);
});

test('at most four tabs per device: a fifth lets go of the one asked longest ago', () => {
  const s = setup();
  for (const page of ['page0001', 'page0002', 'page0003', 'page0004']) { s.news.ask('dev1', page, wants(RELAY), undefined); s.later(10); }
  s.news.ask('dev1', 'page0001', null, undefined);
  s.news.ask('dev1', 'page0005', wants(RELAY), undefined);
  expect(s.dropped).toEqual(['door:dev1:page0002']);
  s.news.ask('dev2', 'page0006', wants(RELAY), undefined);
  expect(s.dropped).toHaveLength(1);
});

test('stopping lets go of everything and hears no more', () => {
  const s = setup();
  s.news.ask('dev1', 'page0001', wants(RELAY), undefined);
  s.news.stop();
  expect(s.dropped).toEqual(['door:dev1:page0001']);
  expect(s.listening()).toBe(false);
});

test('an answer is plain data', () => {
  const s = setup();
  const answer: DoorNewsAnswer = s.news.ask('dev1', 'page0001', wants(RELAY), undefined);
  expect(JSON.parse(JSON.stringify(answer))).toEqual(answer);
});
