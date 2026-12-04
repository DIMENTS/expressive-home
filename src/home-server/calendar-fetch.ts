import { lookup as dnsLookup } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import { isIP, isIPv4, isIPv6, type LookupFunction } from 'node:net';

// Fetching a calendar link on the hub: only https on the internet, never the own network (checked on the address a
// name points at, while connecting, at every redirect), small and quick. What goes wrong is told in fixed words only:
// the link is secret and never ends up in an answer or a log.

export const FETCH_TIMEOUT_MS = 20_000;
export const FETCH_MAX_BYTES = 5 * 1024 * 1024;
export const REDIRECTS_MAX = 3;
const LINK_MAX = 2048;
const HEADER_MAX = 200;

export type FetchProblem = 'unreachable' | 'not-found' | 'too-big' | 'not-allowed' | 'timeout' | 'bad-link';
/** What the server said of the last version, to ask whether it changed. */
export interface Validators { etag?: string | null; lastModified?: string | null }
export type FetchResult =
  | { kind: 'text'; text: string; etag: string | null; lastModified: string | null }
  | { kind: 'not-modified' }
  | { kind: 'problem'; problem: FetchProblem };

/** The part of an answer of Node's https that is used. */
export interface CalendarResponse {
  statusCode?: number;
  headers: Record<string, string | string[] | undefined>;
  on(event: 'data', listener: (chunk: Uint8Array | string) => void): unknown;
  on(event: 'end' | 'aborted', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  destroy(): unknown;
}
/** The part of a request of Node's https that is used. */
export interface CalendarRequest {
  on(event: 'error', listener: (error: Error) => void): unknown;
  end(): unknown;
  destroy(): unknown;
}
export interface CalendarRequestOptions { method: 'GET'; headers: Record<string, string>; lookup: LookupFunction; agent: false }
export type RequestFn = (url: URL, options: CalendarRequestOptions, callback: (response: CalendarResponse) => void) => CalendarRequest;

export interface FetchDeps {
  /** Node's https.request. */
  request?: RequestFn;
  /** Node's dns.lookup; what it finds is checked before a connection is made. */
  lookup?: LookupFunction;
  timeoutMs?: number;
}

/** The address of a calendar link, webcal as https; null for anything else. */
export function calendarUrl(link: string): URL | null {
  const text = link.trim();
  if (text.length > LINK_MAX) return null;
  let url: URL;
  try {
    url = new URL(text);
    if (url.protocol === 'webcal:') {
      if (url.host === '' || url.username !== '' || url.password !== '') return null;
      url = new URL(`https://${url.host}${url.pathname}${url.search}`);
    }
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname === '' || url.username !== '' || url.password !== '') return null;
  url.hash = '';
  return url;
}

function publicIPv4(address: string): boolean {
  const [a = 0, b = 0] = address.split('.').map(Number);
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
  );
}

/** The 16 bytes of an IPv6 address, which may end in IPv4. */
function bytesOfIPv6(address: string): number[] | null {
  let text = address;
  const tail: number[] = [];
  const dotted = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (dotted) {
    if (!isIPv4(dotted[1]!)) return null;
    tail.push(...dotted[1]!.split('.').map(Number));
    text = `${text.slice(0, -dotted[1]!.length)}0:0`;
  }
  const [head = '', rest] = text.split('::');
  const groups = (part: string | undefined): string[] => (part ? part.split(':') : []);
  const front = groups(head);
  const back = groups(rest);
  const missing = 8 - front.length - back.length;
  if (rest === undefined ? missing !== 0 : missing < 0) return null;
  const all = [...front, ...Array<string>(rest === undefined ? 0 : missing).fill('0'), ...back];
  const bytes = all.flatMap((group) => {
    const value = Number.parseInt(group, 16);
    return [value >> 8, value & 0xff];
  });
  if (tail.length) bytes.splice(12, 4, ...tail);
  return bytes.length === 16 && bytes.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255) ? bytes : null;
}

/** Whether an address is on the internet: not the hub itself, not the own network, not link-local, not shared. */
export function isPublicAddress(address: string): boolean {
  const plain = address.replace(/%.*$/, '');
  if (isIPv4(plain)) return publicIPv4(plain);
  if (!isIPv6(plain)) return false;
  const bytes = bytesOfIPv6(plain);
  if (!bytes) return false;
  const zeros = (from: number, to: number): boolean => bytes.slice(from, to).every((byte) => byte === 0);
  const ipv4 = (): string => bytes.slice(12).join('.');
  // unspecified, the hub itself, and IPv4 inside IPv6 (compatible, mapped, and the translation prefix 64:ff9b::/96)
  if (zeros(0, 12)) return bytes[15]! > 1 || !zeros(12, 15) ? publicIPv4(ipv4()) : false;
  if (zeros(0, 10) && bytes[10] === 0xff && bytes[11] === 0xff) return publicIPv4(ipv4());
  if (bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b && zeros(4, 12)) return publicIPv4(ipv4());
  const first = bytes[0]!;
  const second = bytes[1]!;
  // unique local fc00::/7, link-local fe80::/10, the old site-local fec0::/10, multicast ff00::/8
  return (first & 0xfe) !== 0xfc && !(first === 0xfe && (second & 0x80) === 0x80) && first !== 0xff;
}

const NOT_ALLOWED = 'ENOTALLOWED';
const notAllowed = (): NodeJS.ErrnoException => Object.assign(new Error('Address not allowed'), { code: NOT_ALLOWED });

/** A lookup that refuses a name when any address it points at is not on the internet. */
function guarded(lookup: LookupFunction): LookupFunction {
  return (hostname, options, callback) => {
    lookup(hostname, options, (error, address, family) => {
      if (error) {
        callback(error, address, family);
        return;
      }
      const addresses = Array.isArray(address) ? address.map((one) => one.address) : [address];
      if (addresses.length === 0 || !addresses.every(isPublicAddress)) {
        callback(notAllowed(), Array.isArray(address) ? [] : '', family);
        return;
      }
      callback(null, address, family);
    });
  };
}

const defaultLookup: LookupFunction = (hostname, options, callback) => dnsLookup(hostname, options, callback);
const defaultRequest: RequestFn = (url, options, callback) => httpsRequest(url, options, callback) as CalendarRequest;

/** A header value fit to send again: plain printable text, not long. */
const plainHeader = (value: unknown): string | null => (typeof value === 'string' && value.length <= HEADER_MAX && /^[\x20-\x7e]+$/.test(value) ? value : null);
const headerOf = (response: CalendarResponse, name: string): string | null => {
  const value = response.headers[name];
  return plainHeader(Array.isArray(value) ? value[0] : value);
};

/** A host written as an address in a link: checked here, as Node does not look it up. */
function refusedLiteral(url: URL): boolean {
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  return isIP(host) !== 0 && !isPublicAddress(host);
}

/**
 * Fetches a calendar link: https (webcal as https) only, at most 20 seconds, 5 MB and three redirects to https, never to
 * the own network. Never throws, and nothing it gives back holds the link.
 */
export function fetchCalendar(link: string, known: Validators = {}, deps: FetchDeps = {}): Promise<FetchResult> {
  const start = calendarUrl(link);
  if (!start) return Promise.resolve({ kind: 'problem', problem: 'bad-link' });
  const request = deps.request ?? defaultRequest;
  const lookup = guarded(deps.lookup ?? defaultLookup);
  const headers: Record<string, string> = { 'user-agent': 'Expressive Home', accept: 'text/calendar, */*;q=0.5' };
  const etag = plainHeader(known.etag);
  const lastModified = plainHeader(known.lastModified);
  if (etag) headers['if-none-match'] = etag;
  if (lastModified) headers['if-modified-since'] = lastModified;

  return new Promise<FetchResult>((resolve) => {
    let done = false;
    let open: CalendarRequest | null = null;
    let reading: CalendarResponse | null = null;
    const finish = (result: FetchResult): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reading?.destroy();
      open?.destroy();
      resolve(result);
    };
    const fail = (problem: FetchProblem): void => finish({ kind: 'problem', problem });
    const timer = setTimeout(() => fail('timeout'), deps.timeoutMs ?? FETCH_TIMEOUT_MS);

    const answer = (url: URL, hops: number, response: CalendarResponse): void => {
      if (done) {
        response.destroy();
        return;
      }
      reading = response;
      const status = response.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        response.destroy();
        const location = headerOf(response, 'location');
        let next: URL | null = null;
        try {
          next = location === null ? null : new URL(location, url);
        } catch {
          // not an address
        }
        if (!next || hops >= REDIRECTS_MAX) return fail('unreachable');
        if (next.protocol !== 'https:' || next.username !== '' || next.password !== '') return fail('not-allowed');
        next.hash = '';
        return go(next, hops + 1);
      }
      if (status === 304 && (etag || lastModified)) return finish({ kind: 'not-modified' });
      if (status === 404 || status === 410 || status === 401 || status === 403) return fail('not-found');
      if (status !== 200) return fail('unreachable');
      if (Number(headerOf(response, 'content-length') ?? 0) > FETCH_MAX_BYTES) return fail('too-big');
      const chunks: Uint8Array[] = [];
      let size = 0;
      response.on('data', (chunk: Uint8Array | string) => {
        const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        size += bytes.length;
        if (size > FETCH_MAX_BYTES) return fail('too-big');
        chunks.push(bytes);
      });
      response.on('error', () => fail('unreachable'));
      response.on('aborted', () => fail('unreachable'));
      response.on('end', () => {
        const text = new TextDecoder('utf-8').decode(Buffer.concat(chunks));
        finish({ kind: 'text', text, etag: headerOf(response, 'etag'), lastModified: headerOf(response, 'last-modified') });
      });
    };

    const go = (url: URL, hops: number): void => {
      if (refusedLiteral(url)) return fail('not-allowed');
      open?.destroy();
      try {
        // no shared connection: every connection is made, and checked, by this lookup
        const made = request(url, { method: 'GET', headers, lookup, agent: false }, (response) => answer(url, hops, response));
        open = made;
        made.on('error', (error) => fail((error as NodeJS.ErrnoException).code === NOT_ALLOWED ? 'not-allowed' : 'unreachable'));
        made.end();
      } catch {
        fail('unreachable');
      }
    };

    go(start, 0);
  });
}
