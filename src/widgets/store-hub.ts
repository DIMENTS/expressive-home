import type { DoorLink } from '../served/door-link';
import { RequestError, type Link } from '../served/link';
import { STORES_ASKED } from '../sync/protocol';
import { StoreNo, type StoreAnswer, type StoreAsk, type StoreInfo, type StoreManage, type StoreNoWhy, type StoreOp, type StoreTransport } from './stores';

// The two ways from a page to what widgets keep on the hub: the requests of a page that the app served, at home, and the
// questions to the door of that app, from anywhere.

const HOME_MOST = 256 * 1024;
/** The door takes 16 kB with everything around the change. */
const DOOR_MOST = 15 * 1024;
/** How often a page away asks again while somebody looks at a list: the door tells nothing by itself. */
const DOOR_LOOK_MS = 5000;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const ERRORS: readonly unknown[] = ['none', 'gone', 'unreadable', 'missing'];

function whyOf(error: unknown): StoreNoWhy {
  if (!(error instanceof RequestError)) return 'lost';
  const { status, body } = error;
  if (status === 401) return 'unpaired';
  if (status === 403) return 'not-allowed';
  if (status === 413) return 'too-big';
  // the cloud, or something else on the way, gave up: the hub can have had the question
  if (status > 503 || (status >= 500 && (status !== 503 || (isRecord(body) && body['error'] === 'unreachable')))) return 'lost';
  return 'busy';
}
async function asked<T>(question: () => Promise<unknown>, read: (answer: Record<string, unknown>) => T | null): Promise<T> {
  let answer: unknown;
  try {
    answer = await question();
  } catch (error) {
    throw new StoreNo(whyOf(error));
  }
  const found = isRecord(answer) ? read(answer) : null;
  if (found === null) throw new StoreNo('lost');
  return found;
}

const isEntry = (value: unknown): boolean => isRecord(value) && value['value'] !== undefined && [value['rev'], value['made'], value['at']].every((one) => typeof one === 'number');
function isAnswer(value: unknown): value is StoreAnswer {
  if (!isRecord(value) || typeof value['id'] !== 'string') return false;
  if (value['error'] !== undefined) return ERRORS.includes(value['error']);
  const { mark, whole, entries, gone, may, now, results } = value;
  return typeof mark === 'string' && typeof whole === 'boolean' && isRecord(entries) && Object.values(entries).every(isEntry) && Array.isArray(gone)
    && typeof may === 'boolean' && typeof now === 'number' && (results === undefined || Array.isArray(results));
}

/** `ask`: one question, about no more stores than it may name. */
async function readAll(asks: readonly StoreAsk[], most: number, ask: (some: StoreAsk[]) => Promise<unknown>): Promise<StoreAnswer[]> {
  const answers: StoreAnswer[] = [];
  for (let at = 0; at < asks.length; at += most) {
    answers.push(...await asked(() => ask(asks.slice(at, at + most)), (answer) => (Array.isArray(answer['answers']) && answer['answers'].every(isAnswer) ? answer['answers'] : null)));
  }
  return answers;
}
const oneAnswer = (question: () => Promise<unknown>): Promise<StoreAnswer> => asked(question, ({ answer }) => (isAnswer(answer) ? answer : null));
const listOf = (question: () => Promise<unknown>): Promise<StoreInfo[]> => asked(question, ({ stores }) => (Array.isArray(stores) ? stores as StoreInfo[] : null));
const done = (question: () => Promise<unknown>): Promise<void> => asked(question, () => true).then(() => {});

type Heard = Pick<Link, 'on' | 'up'>;
const hears = (link: Heard): Pick<StoreTransport, 'up' | 'onUp'> & { onStore: StoreTransport['onNews'] } => ({
  up: () => link.up(),
  onUp(listener) {
    const stops = [link.on('open', () => listener(true)), link.on('lost', () => listener(false)), link.on('unpaired', () => listener(false))];
    return () => { for (const stop of stops) stop(); };
  },
  onStore: (listener) => link.on('store', ({ id }) => listener(id)),
});

/** `can`: whether the app on the hub has stores, null while that is not known; `onCan` hears that it may be otherwise. */
export function createHomeStores(link: Pick<Link, 'request' | 'on' | 'up'>, can: () => boolean | null, onCan: (listener: () => void) => () => void = () => () => {}): StoreTransport {
  const { up, onUp, onStore } = hears(link);
  return {
    where: 'home', most: HOME_MOST, lookMs: 0, can, up, onUp,
    onNews(listener) {
      const stops = [onStore(listener), onCan(() => listener(null))];
      return () => { for (const stop of stops) stop(); };
    },
    read: (asks) => readAll(asks, STORES_ASKED.home, (some) => link.request('GET', `api/stores?${new URLSearchParams({ of: JSON.stringify(some) }).toString()}`)),
    write: (ask: StoreAsk, ops: readonly StoreOp[]) => oneAnswer(() => link.request('POST', 'api/stores', { ...ask, ops })),
    list: () => listOf(() => link.request('GET', 'api/stores')),
    manage: (op: StoreManage) => done(() => link.request('POST', 'api/stores', { manage: op })),
  };
}

export function createDoorStores(link: Pick<DoorLink, 'call' | 'on' | 'up' | 'can' | 'onCan'>): StoreTransport {
  const { up, onUp, onStore } = hears(link);
  return {
    where: 'away', most: DOOR_MOST, lookMs: DOOR_LOOK_MS, up, onUp,
    can: () => link.can()?.includes('stores') ?? null,
    onNews(listener) {
      const stops = [onStore(listener), link.onCan(() => listener(null))];
      return () => { for (const stop of stops) stop(); };
    },
    read: (asks) => readAll(asks, STORES_ASKED.door, (some) => link.call('stores', { of: some })),
    write: (ask: StoreAsk, ops: readonly StoreOp[]) => oneAnswer(() => link.call('store-ops', { ...ask, ops })),
    list: () => listOf(() => link.call('stores', {})),
    // the door says no: only somebody at home may
    manage: (op: StoreManage) => done(() => link.call('store-ops', { manage: op })),
  };
}
