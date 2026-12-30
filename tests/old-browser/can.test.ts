import { expect, test } from 'vitest';
import { canShow, kindIn, versionIn, type Asked } from '../../src/old-browser/can';

const ALL: Asked = { supports: () => true, media: () => true, sheets: true };

test('a browser that knows all it needs shows the app, whatever it calls itself', () => {
  expect(canShow(ALL)).toBe(true);
});

test('a window without any width yet says nothing of the browser', () => {
  const media = (query: string): boolean => /^\(width >= 0px\)$/.test(query);
  expect(canShow({ ...ALL, media })).toBe(true);
});

test.each<[string, Partial<Asked>]>([
  ['no selector with something in it', { supports: (condition) => !condition.includes(':has') }],
  ['no box that is asked for its width', { supports: (condition) => !condition.includes('container-type') }],
  ['no condition with a sign', { media: () => false }],
  ['no styles as objects', { sheets: false }],
])('%s: too old', (_what, lacks) => expect(canShow({ ...ALL, ...lacks })).toBe(false));

test.each([
  ['Mozilla/5.0 (Linux; Android 8.1.0; px30_evb Build/OPM8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/61.0.3163.98 Safari/537.36', '61', 'android'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 15_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1', '15.6', 'apple'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/80.0.3987.0 Safari/537.36', '80', 'other'],
  ['Mozilla/5.0 (X11; Linux x86_64; rv:100.0) Gecko/20100101 Firefox/100.0', '100', 'other'],
  ['something else', null, 'other'],
])('%s', (agent, version, kind) => { expect(versionIn(agent)).toBe(version); expect(kindIn(agent)).toBe(kind); });
