import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { FULLY_FRAME_FILE, fullyFramePage, fullyFrameScript } from '../../tools/fully-frame.mjs';

// A page for the inspection page only: framed as the widget of an app is, it says whether the kiosk app gave it its object.

test('the page allows its one script by the hash of exactly that script, and nothing else', () => {
  const page = fullyFramePage();
  const script = /<script>([\s\S]*)<\/script>/.exec(page)![1]!;
  expect(script).toBe(fullyFrameScript());
  const hash = createHash('sha256').update(script, 'utf8').digest('base64');
  const policy = /content="([^"]*)"/.exec(page)![1]!;
  expect(policy).toContain(`script-src 'sha256-${hash}'`);
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("connect-src 'none'");
  expect(policy).toContain("frame-src 'none'");
  expect(policy).not.toContain('unsafe');
  expect(policy).not.toContain("'self'");
  expect(page.match(/<script/g)).toHaveLength(1);
});

test('the script says only the kind of the two names, and what it is', () => {
  const said: unknown[] = [];
  const parent = { postMessage: (message: unknown, target: string) => said.push([message, target]) };
  new Function('window', 'parent', fullyFrameScript())({ fully: { bind() {} } }, parent);
  new Function('window', 'parent', fullyFrameScript())({}, parent);
  expect(said).toEqual([
    [{ eh: 'fully-probe', fully: 'object', kiosk: 'undefined' }, '*'],
    [{ eh: 'fully-probe', fully: 'undefined', kiosk: 'undefined' }, '*'],
  ]);
});

test('it is served under its own name', () => {
  expect(FULLY_FRAME_FILE).toBe('fully-frame.html');
});
