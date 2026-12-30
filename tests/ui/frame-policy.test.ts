// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { cloudUrl } from '../../src/homey/routes';
import { narrowFrames } from '../../src/ui/frame-policy';
import { HOMEY_ID } from '../helpers/fake-hub';
import '../helpers/quick-style';

// The policy that a page adds for its frames: its own pages, and of the clouds of hubs only that of the hub it is paired with.

const page = (): Document => document.implementation.createHTMLDocument();
const policies = (doc: Document): (string | null)[] => [...doc.head.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].map((meta) => meta.getAttribute('content'));

describe('narrowFrames', () => {
  test('without a hub of its own a page frames only its own pages', () => {
    const doc = page();
    narrowFrames(doc, null);
    expect(policies(doc)).toEqual(["frame-src 'self'"]);
  });

  test('with one it also frames the pages of the apps on that hub, through its cloud', () => {
    const doc = page();
    narrowFrames(doc, cloudUrl(HOMEY_ID));
    expect(policies(doc)).toEqual([`frame-src 'self' https://${HOMEY_ID}.connect.athom.com/app/`]);
  });

  test('it is added once: a browser never lets a policy go, and a second one would only take more away', () => {
    const doc = page();
    const own = doc.createElement('meta');
    own.setAttribute('http-equiv', 'Content-Security-Policy');
    own.setAttribute('content', "default-src 'self'");
    doc.head.append(own);
    narrowFrames(doc, cloudUrl(HOMEY_ID));
    narrowFrames(doc, cloudUrl(HOMEY_ID));
    narrowFrames(doc, null);
    expect(policies(doc)).toEqual(["default-src 'self'", `frame-src 'self' https://${HOMEY_ID}.connect.athom.com/app/`]);
  });

  test.each([
    'https://example.com', `https://${HOMEY_ID}.example.com`, `http://${HOMEY_ID}.connect.athom.com`, 'https://*.connect.athom.com', 'https://.connect.athom.com',
    `https://${HOMEY_ID}.connect.athom.com.example.com`, `https://${HOMEY_ID}.connect.athom.com/elsewhere`, `https://example.com/${HOMEY_ID}.connect.athom.com`,
    `https://${HOMEY_ID.slice(1)}.connect.athom.com`, `https://${HOMEY_ID}.connect.athom.com; script-src *`, `https://${HOMEY_ID}.connect.athom.com\nhttps://example.com`, '*', '',
  ])('an address that is not that of the cloud of a hub is not taken: %j', (own) => {
    const doc = page();
    narrowFrames(doc, own);
    expect(policies(doc)).toEqual(["frame-src 'self'"]);
  });
});

describe('the page of a browser', () => {
  beforeAll(async () => { await import('../../src/ui/app/app'); }, 60_000);
  afterEach(() => { document.head.replaceChildren(); window.localStorage.clear(); vi.unstubAllGlobals(); });

  const open = async (kept: Record<string, unknown> = {}): Promise<(string | null)[]> => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 500 }));
    for (const [key, value] of Object.entries(kept)) window.localStorage.setItem(key, JSON.stringify(value));
    const { browserEnvironment } = await import('../../src/ui/app/app');
    browserEnvironment();
    return policies(document);
  };
  const key = { 'dashboard.config': { version: 3, connection: { homeyId: HOMEY_ID, localAddress: null, apiKey: 'k' } } };
  const pairing = (homeyId: string) => ({ 'dashboard.away': { homeyId, token: 'a'.repeat(43) } });

  test('it frames only its own pages, also with a key: the widgets of apps are shown only when it is paired', async () => {
    expect(await open()).toEqual(["frame-src 'self'"]);
    document.head.replaceChildren();
    expect(await open(key)).toEqual(["frame-src 'self'"]);
    document.head.replaceChildren();
    expect(await open({ ...key, ...pairing('f'.repeat(24)) })).toEqual(["frame-src 'self'"]);
  });

  test('paired with the app on its hub it frames the pages of the apps there', async () => {
    expect(await open({ ...key, ...pairing(HOMEY_ID) })).toEqual([`frame-src 'self' https://${HOMEY_ID}.connect.athom.com/app/`]);
  });

  test('a page that the app on the hub serves is left as it is: its own policy allows no frames of elsewhere', async () => {
    vi.stubGlobal('__SERVED_BY_HOMEY__', true);
    expect(await open({ ...key, ...pairing(HOMEY_ID) })).toEqual([]);
  });
});
