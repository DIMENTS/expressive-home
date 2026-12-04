import { expect, test } from 'vitest';
import { AWAY_LIVE, createAwayLive } from '../../src/widgets/away-live';
import { LIVE_TIMES, type LiveListener } from '../../src/widgets/app-live';

// The live news of apps for their widgets on a page away from home: it is asked for now and then through the door while a
// widget listens and the page is seen; what the widgets listen to is told only when it changed; a gap of an app, a cursor
// the door no longer knows, or a long silence makes the widgets of that app begin anew, spread over a few seconds.

const RELAY = 'app:com.example.relay/switches';
const LAMP = 'app:com.example.lamp/w';

function setup(answer: (body: Record<string, unknown>) => unknown = () => ({ cursor: 'c1', news: [], gaps: [] })) {
  let now = 0;
  let seen = true;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let id = 0;
  const asked: Record<string, unknown>[] = [];
  const onSeen = new Set<() => void>();
  let reply = answer;
  const live = createAwayLive({
    page: 'tab00001',
    ask: async (body) => {
      asked.push(body);
      const value = reply(body);
      if (value instanceof Error) throw value;
      return value;
    },
    visible: () => seen,
    onVisible: (fn) => { onSeen.add(fn); return () => onSeen.delete(fn); },
    setTimeout: (fn, ms) => { timers.push({ at: now + ms, fn, id: (id += 1) }); return id; },
    clearTimeout: (handle) => { const at = timers.findIndex((t) => t.id === handle); if (at >= 0) timers.splice(at, 1); },
    now: () => now,
    random: () => 0.5,
  });
  const tick = async (ms: number): Promise<void> => {
    const end = now + ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      now = Math.max(now, due.at);
      due.fn();
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    }
    now = end;
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  };
  const widget = (names: string[] = ['changed']) => {
    const heard: [string, unknown][] = [];
    let restarts = 0;
    const listener: LiveListener = { names: () => names, news: (event, data) => heard.push([event, data]), restart: () => { restarts += 1; } };
    return { listener, heard, restarts: () => restarts, names };
  };
  return {
    live, asked, tick, widget,
    answer: (fn: typeof answer) => { reply = fn; },
    hide: () => { seen = false; },
    show: () => { seen = true; for (const fn of [...onSeen]) fn(); },
  };
}

test('nothing is asked while no widget listens', async () => {
  const s = setup();
  s.live.listen(RELAY, s.widget([]).listener);
  await s.tick(AWAY_LIVE.pollMs * 3);
  expect(s.asked).toEqual([]);
});

test('a widget that listens: told once what it listens to, then asked every few seconds with the cursor', async () => {
  let n = 0;
  const s = setup(() => ({ cursor: `c${(n += 1)}`, news: [], gaps: [] }));
  const one = s.widget();
  s.live.listen(RELAY, one.listener).changed();
  await s.tick(LIVE_TIMES.sendMs);
  expect(s.asked).toEqual([{ page: 'tab00001', wants: [{ ref: RELAY, events: ['changed'] }] }]);
  await s.tick(AWAY_LIVE.pollMs);
  expect(s.asked[1]).toEqual({ page: 'tab00001', since: 'c1' });
  await s.tick(AWAY_LIVE.pollMs);
  expect(s.asked[2]).toEqual({ page: 'tab00001', since: 'c2' });
});

test('news goes to the widgets of its app that listen to its name', async () => {
  const s = setup();
  const relay = s.widget(['changed']);
  const other = s.widget(['other']);
  const lamp = s.widget(['changed']);
  s.live.listen(RELAY, relay.listener);
  s.live.listen(RELAY, other.listener);
  s.live.listen(LAMP, lamp.listener).changed();
  s.answer(() => ({ cursor: 'c2', news: [{ app: 'com.example.relay', event: 'changed', data: { on: true } }, { app: 'bad' }], gaps: [] }));
  await s.tick(LIVE_TIMES.sendMs);
  expect(relay.heard).toEqual([['changed', { on: true }]]);
  expect(other.heard).toEqual([]);
  expect(lamp.heard).toEqual([]);
});

test('what the widgets listen to is told again only when it changed, or when the door lost it', async () => {
  const names = ['changed'];
  const s = setup();
  const one = s.widget(names);
  const handle = s.live.listen(RELAY, one.listener);
  handle.changed();
  await s.tick(LIVE_TIMES.sendMs);
  handle.changed();
  await s.tick(AWAY_LIVE.pollMs);
  expect(s.asked.filter((body) => 'wants' in body)).toHaveLength(1);
  names.push('removed');
  handle.changed();
  await s.tick(LIVE_TIMES.sendMs);
  expect(s.asked.at(-1)).toEqual({ page: 'tab00001', since: 'c1', wants: [{ ref: RELAY, events: ['changed', 'removed'] }] });
  s.answer(() => ({ cursor: 'c9', news: [], gaps: [], reset: true }));
  await s.tick(AWAY_LIVE.pollMs);
  s.answer(() => ({ cursor: 'c10', news: [], gaps: [] }));
  await s.tick(AWAY_LIVE.pollMs);
  expect(s.asked.at(-1)).toEqual({ page: 'tab00001', since: 'c9', wants: [{ ref: RELAY, events: ['changed', 'removed'] }] });
});

test('a gap of an app, or a cursor the door lost, makes its widgets begin anew, spread over a few seconds', async () => {
  const s = setup();
  const relay = s.widget();
  const lamp = s.widget();
  s.live.listen(RELAY, relay.listener).changed();
  s.live.listen(LAMP, lamp.listener);
  let n = 0;
  s.answer(() => ({ cursor: 'c2', news: [], gaps: (n += 1) === 1 ? ['com.example.relay', 'com.example.relay'] : [] }));
  await s.tick(LIVE_TIMES.sendMs);
  expect(relay.restarts()).toBe(0);
  await s.tick(LIVE_TIMES.spreadMs);
  expect([relay.restarts(), lamp.restarts()]).toEqual([1, 0]);
  s.answer(() => ({ cursor: 'c3', news: [], gaps: [], reset: true }));
  await s.tick(AWAY_LIVE.pollMs + LIVE_TIMES.spreadMs);
  expect([relay.restarts(), lamp.restarts()]).toEqual([2, 1]);
});

test('out of sight nothing is asked; seen again after a long while, it asks at once and the widgets begin anew', async () => {
  const s = setup();
  const one = s.widget();
  s.live.listen(RELAY, one.listener).changed();
  await s.tick(LIVE_TIMES.sendMs);
  s.hide();
  await s.tick(AWAY_LIVE.pollMs);
  const before = s.asked.length;
  await s.tick(LIVE_TIMES.restartAfterMs * 2);
  expect(s.asked.length).toBe(before);
  s.show();
  await s.tick(0);
  expect(s.asked.length).toBe(before + 1);
  await s.tick(LIVE_TIMES.spreadMs);
  expect(one.restarts()).toBe(1);
});

test('without an answer it tries again, later each time; the last widget that stops tells the door it listens to nothing', async () => {
  const s = setup(() => new TypeError('Failed to fetch'));
  const one = s.widget();
  const handle = s.live.listen(RELAY, one.listener);
  handle.changed();
  await s.tick(LIVE_TIMES.sendMs);
  await s.tick(LIVE_TIMES.retryMs[0]);
  await s.tick(LIVE_TIMES.retryMs[1]);
  expect(s.asked).toHaveLength(3);
  // what was not told is told with the next question
  expect(s.asked.every((body) => 'wants' in body)).toBe(true);
  s.answer(() => ({ cursor: 'c1', news: [], gaps: [] }));
  await s.tick(LIVE_TIMES.retryMs[2]);
  handle.stop();
  await s.tick(LIVE_TIMES.sendMs);
  expect(s.asked.at(-1)).toEqual({ page: 'tab00001', since: 'c1', wants: [] });
  const told = s.asked.length;
  await s.tick(AWAY_LIVE.pollMs * 3);
  expect(s.asked.length).toBe(told);
});
