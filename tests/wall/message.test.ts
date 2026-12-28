import { afterEach, expect, test, vi } from 'vitest';
import { MESSAGE_FOR, MESSAGE_LENGTH, cleanMessage, messageLeft, receiveMessage, wallMessage } from '../../src/wall/message';

afterEach(() => { vi.unstubAllGlobals(); });

// What the app on the hub sends to the page of a wall tablet, taken strictly: anything else is not done.

test('four kinds, each with its own id', () => {
  expect(wallMessage({ id: 'a1', do: 'wake' })).toEqual({ id: 'a1', do: 'wake' });
  expect(wallMessage({ id: 'a1', do: 'show', board: 'overview' })).toEqual({ id: 'a1', do: 'show', board: 'overview' });
  for (const length of MESSAGE_FOR) expect(wallMessage({ id: 'a1', do: 'message', text: 'De deur', for: length })).toEqual({ id: 'a1', do: 'message', text: 'De deur', for: length });
  // what more comes along is left out
  expect(wallMessage({ id: 'a1', do: 'wake', board: 'overview', extra: true })).toEqual({ id: 'a1', do: 'wake' });
  // the wake at the end of a trial of the screen off says so; nothing else is that
  expect(wallMessage({ id: 'a1', do: 'wake', try: true })).toEqual({ id: 'a1', do: 'wake', try: true });
  for (const mark of [false, 'true', 1, null]) expect(wallMessage({ id: 'a1', do: 'wake', try: mark })).toEqual({ id: 'a1', do: 'wake' });
  expect(wallMessage({ id: 'a1', do: 'show', board: 'overview', try: true })).toEqual({ id: 'a1', do: 'show', board: 'overview' });
  // a camera, for as long as a message
  for (const length of MESSAGE_FOR) expect(wallMessage({ id: 'a1', do: 'camera', deviceId: 'cam-1', for: length })).toEqual({ id: 'a1', do: 'camera', deviceId: 'cam-1', for: length });
  expect(wallMessage({ id: 'a1', do: 'camera', deviceId: 'cam-1', for: 30, imageId: 'front', title: 'Aangebeld' })).toEqual({ id: 'a1', do: 'camera', deviceId: 'cam-1', for: 30 });
  // a message is made fit to show as it comes, whoever sent it
  expect(wallMessage({ id: 'a1', do: 'message', text: ' De\u202E deur\r\n', for: 10 })).toEqual({ id: 'a1', do: 'message', text: 'De deur', for: 10 });
});

test('anything else is nothing', () => {
  for (const raw of [
    null, 'wake', {}, { do: 'wake' }, { id: '', do: 'wake' }, { id: 7, do: 'wake' }, { id: 'x'.repeat(65), do: 'wake' },
    { id: 'a1', do: 'sleep' }, { id: 'a1', do: 'show' }, { id: 'a1', do: 'show', board: 7 }, { id: 'a1', do: 'show', board: '' },
    { id: 'a1', do: 'show', board: 'x'.repeat(201) }, { id: 'a1', do: 'message', text: 'Hoi' }, { id: 'a1', do: 'message', text: 'Hoi', for: 20 },
    { id: 'a1', do: 'message', text: 7, for: 10 }, { id: 'a1', do: 'message', text: 'x'.repeat(5000), for: 10 },
    // nothing to show is no message
    { id: 'a1', do: 'message', text: '', for: 10 }, { id: 'a1', do: 'message', text: ' \u2066\n ', for: 10 },
    { id: 'a1', do: 'camera', for: 10 }, { id: 'a1', do: 'camera', deviceId: '', for: 10 }, { id: 'a1', do: 'camera', deviceId: 7, for: 10 },
    { id: 'a1', do: 'camera', deviceId: 'x'.repeat(201), for: 10 }, { id: 'a1', do: 'camera', deviceId: 'cam-1' }, { id: 'a1', do: 'camera', deviceId: 'cam-1', for: 20 },
  ]) expect(wallMessage(raw)).toBeNull();
});

test('a message is plain text of at most 200 real characters, with its line ends, without control or direction characters', () => {
  expect(MESSAGE_LENGTH).toBe(200);
  expect(cleanMessage('De wasmachine is klaar')).toBe('De wasmachine is klaar');
  // line ends stay, as one kind; more than one empty line in a row, and space around it all, do not
  expect(cleanMessage('  Eerste\r\nTweede\rDerde\u2028Vierde\n\n\n\nVijfde\n ')).toBe('Eerste\nTweede\nDerde\nVierde\n\nVijfde');
  // control characters and those that turn text around are left out; a tab is a space
  expect(cleanMessage('Ge\u0000vaar\u0007\u001b \u202Eetsilav\u202C\u202A\u2066x\u2069\u200E\u200F\u061C\u0085\u009b\u007f')).toBe('Gevaar etsilavx');
  expect(cleanMessage('Wacht\top mij')).toBe('Wacht op mij');
  // what joins a character stays: a family is one
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  expect(cleanMessage(family.repeat(200))).toBe(family.repeat(200));
  // longer: cut, with … as the last of the 200
  expect(cleanMessage(family.repeat(201))).toBe(`${family.repeat(199)}…`);
  expect(cleanMessage('e\u0301'.repeat(250))).toBe(`${'e\u0301'.repeat(199)}…`);
  expect(cleanMessage('x'.repeat(4000))).toHaveLength(200);
  // no space or line end before the …
  expect(cleanMessage(`${'x'.repeat(198)} yy`)).toBe(`${'x'.repeat(198)}…`);
  expect(cleanMessage(`${'x'.repeat(198)}\nyy`)).toBe(`${'x'.repeat(198)}…`);
  // nothing left: nothing
  expect(cleanMessage(' \u202E\n\t ')).toBe('');
});

test('without a way to tell real characters, a message is counted by code points and never cut in half', () => {
  vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
  expect(cleanMessage('\u{1F600}'.repeat(250))).toBe(`${'\u{1F600}'.repeat(199)}…`);
  expect(cleanMessage('x'.repeat(200))).toBe('x'.repeat(200));
});

test('a new message replaces the one before; the same one again only gives it more time', () => {
  const first = receiveMessage(null, { text: 'De deur', for: 30 }, 1000);
  expect(first).toEqual({ text: 'De deur', at: 1000, until: 31_000 });
  // the same, sooner over: it stays as long as it would
  expect(receiveMessage(first, { text: 'De deur', for: 10 }, 5000)).toEqual(first);
  // the same, longer: longer, and still from when it first came
  expect(receiveMessage(first, { text: 'De deur', for: 60 }, 5000)).toEqual({ text: 'De deur', at: 1000, until: 65_000 });
  // until somebody taps OK wins, either way round
  const ok = receiveMessage(first, { text: 'De deur', for: 'ok' }, 5000);
  expect(ok).toEqual({ text: 'De deur', at: 1000, until: null });
  expect(receiveMessage(ok, { text: 'De deur', for: 300 }, 9000)).toEqual(ok);
  // another one takes its place
  expect(receiveMessage(ok, { text: 'De was', for: 300 }, 9000)).toEqual({ text: 'De was', at: 9000, until: 309_000 });
  // one whose time is over is gone: the same again is new
  expect(receiveMessage(first, { text: 'De deur', for: 10 }, 31_000)).toEqual({ text: 'De deur', at: 31_000, until: 41_000 });
});

test('how long a message still stays, in whole seconds', () => {
  const shown = { text: 'De deur', at: 0, until: 90_000 };
  expect(messageLeft(shown, 0)).toBe(90);
  expect(messageLeft(shown, 89_001)).toBe(1);
  expect(messageLeft(shown, 90_000)).toBe(0);
  expect(messageLeft(shown, 100_000)).toBe(0);
  expect(messageLeft({ ...shown, until: null }, 1e12)).toBeNull();
});
