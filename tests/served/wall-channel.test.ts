import { expect, test } from 'vitest';
import { RequestError, type LinkEvents } from '../../src/served/link';
import { createWallChannel, WALL_CARDS, type WallPage } from '../../src/served/wall-channel';
import type { WallAction } from '../../src/wall/message';

// The page of a wall tablet says to the app on the hub what it is, per stream, and says that what came was done.

const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };

function setup(page: WallPage = { rest: true, visible: true, fully: false }) {
  const listeners: { [K in keyof LinkEvents]?: ((value: LinkEvents[K]) => void)[] } = {};
  const sent: unknown[] = [];
  const pending: { done(): void; fail(error: unknown): void }[] = [];
  let hold = false;
  const link = {
    on<K extends 'open' | 'wall' | 'lost'>(type: K, listener: (value: LinkEvents[K]) => void) {
      ((listeners[type] ??= []) as ((value: LinkEvents[K]) => void)[]).push(listener);
      return () => {};
    },
    request: (_method: 'POST', path: string, body: unknown) => {
      sent.push([path, body]);
      if (!hold) return Promise.resolve({});
      return new Promise<unknown>((done, fail) => { pending.push({ done: () => done({}), fail }); });
    },
  };
  const now = { ...page };
  const channel = createWallChannel({ link, page: () => now });
  const emit = <K extends keyof LinkEvents>(type: K, value: LinkEvents[K]) => { for (const listener of (listeners[type] ?? []) as ((value: LinkEvents[K]) => void)[]) listener(value); };
  const open = (stream?: string) => emit('open', { revision: 1, role: 'use', looks: null, ...(stream ? { stream } : {}) });
  return { channel, sent, now, emit, open, pending, holdRequests: () => { hold = true; } };
}

test('every new stream hears what the page is; a change is told once, the same thing not again', async () => {
  const s = setup();
  // a hub of before gives no number: nothing to tell
  s.open();
  s.channel.changed();
  expect(s.sent).toEqual([]);
  s.open('a');
  await settle();
  expect(s.sent).toEqual([['api/wall', { stream: 'a', rest: true, visible: true, fully: false, cards: WALL_CARDS }]]);
  expect(WALL_CARDS).toBe(2);
  s.channel.changed();
  // the same stream greets again after a while: the hub still knows
  s.open('a');
  await settle();
  expect(s.sent).toHaveLength(1);
  s.now.visible = false;
  s.channel.changed();
  await settle();
  expect(s.sent.at(-1)).toEqual(['api/wall', { stream: 'a', rest: true, visible: false, fully: false, cards: 2 }]);
  s.open('b');
  await settle();
  expect(s.sent.at(-1)).toEqual(['api/wall', { stream: 'b', rest: true, visible: false, fully: false, cards: 2 }]);
  expect(s.sent).toHaveLength(3);
});

test('one telling at a time, so that the last word is the one the hub keeps; what failed is told at the next change', async () => {
  const s = setup();
  s.holdRequests();
  s.open('a');
  s.now.visible = false;
  s.channel.changed();
  s.now.visible = true;
  s.channel.changed();
  expect(s.sent).toHaveLength(1);
  s.pending.shift()!.done();
  await settle();
  // what it is now; it was in sight at the first telling too, but the hub may have heard otherwise in between
  expect(s.sent).toHaveLength(1);
  s.now.fully = true;
  s.channel.changed();
  await settle();
  expect(s.sent.at(-1)).toEqual(['api/wall', { stream: 'a', rest: true, visible: true, fully: true, cards: 2 }]);
  s.pending.shift()!.fail(new RequestError(404, 'unknown-stream'));
  await settle();
  s.channel.changed();
  await settle();
  expect(s.sent).toHaveLength(3);
  expect(s.sent.at(-1)).toEqual(['api/wall', { stream: 'a', rest: true, visible: true, fully: true, cards: 2 }]);
});

test('only a wall tablet in sight does what comes, and says so; what it does not do, it does not say', async () => {
  const s = setup();
  s.open('a');
  await settle();
  s.sent.splice(0);
  const done: WallAction[] = [];
  // nobody listens yet: nothing done, nothing said
  s.emit('wall', { id: 'm0', do: 'wake' });
  await settle();
  expect(s.sent).toEqual([]);
  s.channel.onAction((action) => {
    done.push(action);
    return action.do !== 'show';
  });
  s.emit('wall', { id: 'm1', do: 'wake' });
  await settle();
  expect(done).toEqual([{ do: 'wake' }]);
  expect(s.sent).toEqual([['api/wall', { ack: 'm1' }]]);
  // refused by the page itself
  s.emit('wall', { id: 'm2', do: 'show', board: 'nowhere' });
  await settle();
  expect(s.sent).toHaveLength(1);
  // a tab in the background, or a phone, leaves it be
  s.now.visible = false;
  s.emit('wall', { id: 'm3', do: 'wake' });
  s.now.visible = true;
  s.now.rest = false;
  s.emit('wall', { id: 'm4', do: 'message', text: 'Hoi', for: 10 });
  await settle();
  expect(done).toHaveLength(2);
  expect(s.sent).toHaveLength(1);
});

test('a trial of the screen off asks the hub for its wake over this stream, and says afterwards whether the stream lived all the while', async () => {
  const s = setup();
  // without a stream there is nothing to wake it over
  expect(await s.channel.tryOff(90)).toBeNull();
  s.open('s1');
  await settle();
  const trial = (await s.channel.tryOff(90))!;
  expect(s.sent.at(-1)).toEqual(['api/wall', { stream: 's1', try: 90 }]);
  expect(trial.lived()).toBe(true);
  // the hub says hello again over the same stream: it lives
  s.open('s1');
  expect(trial.lived()).toBe(true);
  s.emit('lost', null);
  expect(trial.lived()).toBe(false);
  // another stream: the wake went to the one before
  s.open('s2');
  const other = (await s.channel.tryOff(90))!;
  expect(other.lived()).toBe(true);
  s.open('s3');
  expect(other.lived()).toBe(false);
  // the app did not take it
  s.holdRequests();
  const refused = s.channel.tryOff(90);
  await settle();
  s.pending.at(-1)!.fail(new RequestError(400, 'bad-try'));
  expect(await refused).toBeNull();
});
