import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import type { LookupFunction } from 'node:net';
import { expect, test } from 'vitest';
import { calendarUrl, fetchCalendar, FETCH_MAX_BYTES, isPublicAddress, type CalendarResponse, type FetchResult, type RequestFn } from '../../src/home-server/calendar-fetch';

// Fetching a calendar link: only https on the internet, small, quick, and never a word of the link in what comes back.

const LINK = 'https://calendar.example.com/calendar/ical/secret-token-123/basic.ics';

interface Route { status: number; headers?: Record<string, string>; body?: string | Iterable<Uint8Array> | (() => AsyncIterable<Uint8Array>); hang?: boolean }
interface Sent { url: string; headers: Record<string, string>; agent: unknown; destroyed: () => boolean }

/** A pretend internet: names, addresses and answers, connected the way Node connects (the name is looked up while connecting). */
function net(routes: Record<string, Route>, names: Record<string, string[]> = { 'calendar.example.com': ['93.184.216.34'], 'other.example.org': ['2606:4700::6810:84e5'] }) {
  const sent: Sent[] = [];
  const looked: string[] = [];
  const responses: Readable[] = [];
  const lookup: LookupFunction = (hostname, options, callback) => {
    looked.push(hostname);
    const found = names[hostname];
    if (!found) {
      callback(Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' }), options.all ? [] : '', 4);
      return;
    }
    const family = (address: string): number => (address.includes(':') ? 6 : 4);
    if (options.all) callback(null, found.map((address) => ({ address, family: family(address) })));
    else callback(null, found[0]!, family(found[0]!));
  };
  const request: RequestFn = (url, options, respond) => {
    const req = Object.assign(new EventEmitter(), { destroyed: false, end: () => {}, destroy: () => { req.destroyed = true; } });
    sent.push({ url: url.href, headers: options.headers, agent: options.agent, destroyed: () => req.destroyed });
    req.end = () => {
      // Node looks the name up while connecting, with the lookup it was given
      options.lookup(url.hostname, { all: true }, (error) => {
        if (error) { req.emit('error', error); return; }
        const route = routes[url.href];
        if (!route) { req.emit('error', Object.assign(new Error(`connect ECONNREFUSED ${url.href}`), { code: 'ECONNREFUSED' })); return; }
        if (route.hang) return;
        const body = route.body === undefined ? [] : typeof route.body === 'string' ? [Buffer.from(route.body)] : typeof route.body === 'function' ? route.body() : route.body;
        const response = Object.assign(Readable.from(body), { statusCode: route.status, headers: Object.fromEntries(Object.entries(route.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])) });
        responses.push(response);
        respond(response as unknown as CalendarResponse);
      });
    };
    return req;
  };
  return { sent, looked, responses, request, lookup };
}

const CALENDAR = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n';
const problemOf = (result: FetchResult): string | null => (result.kind === 'problem' ? result.problem : null);

test.each([
  [LINK, LINK],
  [`  ${LINK}\n`, LINK],
  ['webcal://p01-caldav.example.com/published/2/abc', 'https://p01-caldav.example.com/published/2/abc'],
  ['WEBCAL://Example.com/a.ics', 'https://example.com/a.ics'],
  ['https://example.com:8443/a.ics#part', 'https://example.com:8443/a.ics'],
])('a link of a calendar: %s', (link, url) => {
  expect(calendarUrl(link)?.href).toBe(url);
});

test.each(['http://example.com/a.ics', 'ftp://example.com/a.ics', 'file:///etc/passwd', 'javascript:alert(1)', 'example.com/a.ics', '', 'https://', 'https://user:pass@example.com/a.ics', `https://example.com/${'a'.repeat(2100)}`, 'webcal:///nohost'])('no link of a calendar: %j', async (link) => {
  expect(calendarUrl(link)).toBeNull();
  const pretend = net({});
  expect(await fetchCalendar(link, {}, { request: pretend.request, lookup: pretend.lookup })).toEqual({ kind: 'problem', problem: 'bad-link' });
  expect(pretend.sent).toEqual([]);
});

test.each([
  ['93.184.216.34', true], ['8.8.8.8', true], ['100.63.255.255', true], ['100.128.0.1', true], ['172.15.0.1', true], ['172.32.0.1', true], ['2606:4700::6810:84e5', true], ['2001:db8::1', true],
  ['127.0.0.1', false], ['127.255.0.9', false], ['10.1.2.3', false], ['172.16.0.1', false], ['172.31.255.255', false], ['192.168.1.20', false], ['169.254.169.254', false],
  ['100.64.0.1', false], ['100.127.255.254', false], ['0.0.0.0', false], ['0.1.2.3', false], ['224.0.0.1', false], ['255.255.255.255', false],
  ['::1', false], ['::', false], ['fc00::1', false], ['fd12:3456::1', false], ['fe80::1', false], ['fe80::1%eth0', false], ['febf::1', false],
  ['::ffff:192.168.1.1', false], ['::ffff:c0a8:101', false], ['::ffff:127.0.0.1', false], ['::ffff:8.8.8.8', true], ['0:0:0:0:0:ffff:a00:1', false], ['64:ff9b::10.0.0.1', false],
  ['not an address', false], ['', false],
])('the address %s is on the internet: %s', (address, ok) => {
  expect(isPublicAddress(address)).toBe(ok);
});

test('a calendar is fetched over https, alone (no shared connection), with what is known of the last time', async () => {
  const pretend = net({ [LINK]: { status: 200, headers: { ETag: '"v2"', 'Last-Modified': 'Tue, 01 Dec 2026 10:00:00 GMT', 'Content-Type': 'text/calendar' }, body: `﻿${CALENDAR}` } });
  const result = await fetchCalendar(LINK, { etag: '"v1"', lastModified: 'Mon, 30 Nov 2026 10:00:00 GMT' }, { request: pretend.request, lookup: pretend.lookup });
  expect(result).toEqual({ kind: 'text', text: CALENDAR, etag: '"v2"', lastModified: 'Tue, 01 Dec 2026 10:00:00 GMT' });
  expect(pretend.sent).toHaveLength(1);
  expect(pretend.sent[0]).toMatchObject({ url: LINK, agent: false, headers: { 'if-none-match': '"v1"', 'if-modified-since': 'Mon, 30 Nov 2026 10:00:00 GMT' } });
  expect(pretend.looked).toEqual(['calendar.example.com']);
});

test('without anything known, nothing of it is sent; a webcal link goes over https', async () => {
  const pretend = net({ 'https://calendar.example.com/a.ics': { status: 200, body: CALENDAR } });
  expect(await fetchCalendar('webcal://calendar.example.com/a.ics', {}, { request: pretend.request, lookup: pretend.lookup })).toEqual({ kind: 'text', text: CALENDAR, etag: null, lastModified: null });
  expect(Object.keys(pretend.sent[0]!.headers).sort()).toEqual(['accept', 'user-agent']);
});

test('a header that is not plain text is not sent along', async () => {
  const pretend = net({ [LINK]: { status: 200, body: CALENDAR } });
  await fetchCalendar(LINK, { etag: '"a"\r\nX-Evil: 1' }, { request: pretend.request, lookup: pretend.lookup });
  expect(pretend.sent[0]!.headers['if-none-match']).toBeUndefined();
});

test('a calendar that did not change says so', async () => {
  const pretend = net({ [LINK]: { status: 304 } });
  expect(await fetchCalendar(LINK, { etag: '"v1"' }, { request: pretend.request, lookup: pretend.lookup })).toEqual({ kind: 'not-modified' });
});

test.each([[404, 'not-found'], [410, 'not-found'], [401, 'not-found'], [403, 'not-found'], [500, 'unreachable'], [503, 'unreachable'], [204, 'unreachable'], [304, 'unreachable']])('an answer %i is %s', async (status, problem) => {
  const pretend = net({ [LINK]: { status } });
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup }))).toBe(problem);
});

test('a calendar that says it is too big is not read', async () => {
  const pretend = net({ [LINK]: { status: 200, headers: { 'Content-Length': String(FETCH_MAX_BYTES + 1) }, body: CALENDAR } });
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup }))).toBe('too-big');
  expect(pretend.responses[0]!.destroyed).toBe(true);
});

test('a calendar that turns out too big is read no further', async () => {
  let given = 0;
  async function* endless(): AsyncIterable<Uint8Array> {
    for (;;) {
      given += 1;
      yield new Uint8Array(1024 * 1024);
    }
  }
  const pretend = net({ [LINK]: { status: 200, body: endless } });
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup }))).toBe('too-big');
  expect(given).toBeLessThanOrEqual(7);
  expect(pretend.responses[0]!.destroyed).toBe(true);
});

test('exactly 5 MB is still read', async () => {
  const pretend = net({ [LINK]: { status: 200, body: [new Uint8Array(FETCH_MAX_BYTES - CALENDAR.length).fill(32), Buffer.from(CALENDAR)] } });
  const result = await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup });
  expect(result.kind === 'text' && result.text.length).toBe(FETCH_MAX_BYTES);
});

test('a calendar that does not answer in time is given up, and the connection closed', async () => {
  const pretend = net({ [LINK]: { status: 200, hang: true } });
  const started = Date.now();
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup, timeoutMs: 50 }))).toBe('timeout');
  expect(Date.now() - started).toBeLessThan(1000);
  expect(pretend.sent[0]!.destroyed()).toBe(true);
});

test('an answer that keeps coming slowly is given up at the same time', async () => {
  async function* slow(): AsyncIterable<Uint8Array> {
    for (;;) {
      await new Promise((done) => setTimeout(done, 10));
      yield Buffer.from('X');
    }
  }
  const pretend = net({ [LINK]: { status: 200, body: slow } });
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup, timeoutMs: 80 }))).toBe('timeout');
  expect(pretend.responses[0]!.destroyed).toBe(true);
});

test('up to three redirects are followed, to https only, and each new address is checked while connecting', async () => {
  const pretend = net({
    [LINK]: { status: 301, headers: { Location: 'https://other.example.org/one' } },
    'https://other.example.org/one': { status: 302, headers: { Location: '/two' } },
    'https://other.example.org/two': { status: 307, headers: { Location: 'https://calendar.example.com/three.ics' } },
    'https://calendar.example.com/three.ics': { status: 200, body: CALENDAR },
  });
  expect(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup })).toMatchObject({ kind: 'text', text: CALENDAR });
  expect(pretend.sent.map((one) => one.url)).toEqual([LINK, 'https://other.example.org/one', 'https://other.example.org/two', 'https://calendar.example.com/three.ics']);
  expect(pretend.looked).toEqual(['calendar.example.com', 'other.example.org', 'other.example.org', 'calendar.example.com']);
});

test('a fourth redirect is one too many', async () => {
  const pretend = net({
    [LINK]: { status: 301, headers: { Location: 'https://calendar.example.com/1' } },
    'https://calendar.example.com/1': { status: 301, headers: { Location: 'https://calendar.example.com/2' } },
    'https://calendar.example.com/2': { status: 301, headers: { Location: 'https://calendar.example.com/3' } },
    'https://calendar.example.com/3': { status: 301, headers: { Location: 'https://calendar.example.com/4' } },
    'https://calendar.example.com/4': { status: 200, body: CALENDAR },
  });
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup }))).toBe('unreachable');
  expect(pretend.sent).toHaveLength(4);
});

test.each(['http://calendar.example.com/a.ics', 'webcal://calendar.example.com/a.ics', 'ftp://calendar.example.com/a.ics', 'https://user:pw@calendar.example.com/a.ics'])('a redirect to anything but https is refused: %s', async (location) => {
  const pretend = net({ [LINK]: { status: 302, headers: { Location: location } } });
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup }))).toBe('not-allowed');
  expect(pretend.sent).toHaveLength(1);
});

test('a redirect without a place to go is unreachable', async () => {
  const pretend = net({ [LINK]: { status: 302 } });
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup }))).toBe('unreachable');
});

test.each([
  ['a name that points at the own network', { 'calendar.example.com': ['192.168.1.20'] }],
  ['a name that points at the hub itself', { 'calendar.example.com': ['127.0.0.1'] }],
  ['a name with one address on the internet and one at home', { 'calendar.example.com': ['93.184.216.34', '10.0.0.8'] }],
  ['a name that points at IPv6 at home', { 'calendar.example.com': ['fd00::5'] }],
  ['a name that points at IPv4 at home inside IPv6', { 'calendar.example.com': ['::ffff:192.168.1.20'] }],
])('the own network is refused while connecting: %s', async (_what, names) => {
  const pretend = net({ [LINK]: { status: 200, body: CALENDAR } }, names);
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup }))).toBe('not-allowed');
});

test('the own network is refused after a redirect too', async () => {
  const pretend = net({ [LINK]: { status: 302, headers: { Location: 'https://router.example.net/admin' } }, 'https://router.example.net/admin': { status: 200, body: CALENDAR } }, { 'calendar.example.com': ['93.184.216.34'], 'router.example.net': ['192.168.1.1'] });
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup }))).toBe('not-allowed');
  expect(pretend.looked).toEqual(['calendar.example.com', 'router.example.net']);
});

test.each(['https://192.168.1.10/a.ics', 'https://10.0.0.1/a.ics', 'https://[::1]/a.ics', 'https://[fe80::1]/a.ics', 'https://100.64.1.1/a.ics', 'https://[::ffff:7f00:1]/a.ics', 'https://0x7f000001/a.ics'])('an address at home written in the link is refused without asking: %s', async (link) => {
  const pretend = net({});
  expect(problemOf(await fetchCalendar(link, {}, { request: pretend.request, lookup: pretend.lookup }))).toBe('not-allowed');
  expect(pretend.sent).toEqual([]);
});

test('a redirect to an address at home written out is refused', async () => {
  const pretend = net({ [LINK]: { status: 302, headers: { Location: 'https://169.254.169.254/latest' } } });
  expect(problemOf(await fetchCalendar(LINK, {}, { request: pretend.request, lookup: pretend.lookup }))).toBe('not-allowed');
  expect(pretend.sent).toHaveLength(1);
});

test('the real lookup is wrapped too when none is given', async () => {
  const given: { lookup?: LookupFunction } = {};
  const request: RequestFn = (_url, options) => {
    given.lookup = options.lookup;
    const req = Object.assign(new EventEmitter(), { end: () => { req.emit('error', new Error('stop')); }, destroy: () => {} });
    return req;
  };
  await fetchCalendar(LINK, {}, { request });
  const answer = await new Promise<unknown>((done) => given.lookup!('localhost', { all: true }, (error) => done(error && (error as NodeJS.ErrnoException).code)));
  expect(answer).toBe('ENOTALLOWED');
});

test('a name that does not exist, or a broken connection, is unreachable, in fixed words without the link', async () => {
  const gone = net({}, {});
  const results = [await fetchCalendar(LINK, {}, { request: gone.request, lookup: gone.lookup })];
  const refused = net({});
  results.push(await fetchCalendar(LINK, {}, { request: refused.request, lookup: refused.lookup }));
  const throwing: RequestFn = () => { throw new Error(`Invalid URL ${LINK}`); };
  results.push(await fetchCalendar(LINK, {}, { request: throwing }));
  const failing = net({ [LINK]: { status: 200, body: async function* () { yield Buffer.from('BEGIN'); throw new Error(`socket hang up ${LINK}`); } } });
  results.push(await fetchCalendar(LINK, {}, { request: failing.request, lookup: failing.lookup }));
  expect(results.map(problemOf)).toEqual(['unreachable', 'unreachable', 'unreachable', 'unreachable']);
  const text = JSON.stringify(results);
  for (const part of ['calendar.example.com', 'secret-token-123', 'basic.ics']) expect(text).not.toContain(part);
});

test('with Node itself: a name of the hub is refused while connecting', async () => {
  expect(await fetchCalendar('https://localhost:9/calendar.ics')).toEqual({ kind: 'problem', problem: 'not-allowed' });
});
