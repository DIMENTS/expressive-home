import { openPageDisk, type PageDisk } from '../../storage/page-disk';
import type { WidgetFrom } from '../widget-library';
import type { RawWidget, Work } from './work';

// What is being made in the workbench, kept in this browser in a database of its own: it belongs to who sits here and not to a
// house, so a page that forgets its house leaves it. Only a hand throws something of it away.

export const DRAFTS_DB = 'expressive-home-drafts';
export const MAX_DRAFTS = 30;
const PREFIX = 'draft:';

/** One widget in the making, as it is kept; `changed` is when that was. */
export interface WidgetDraft { version: 1; key: string; raw: RawWidget; broken?: string; from: WidgetFrom; ask?: true; changed: number }

export interface Drafts {
  /** False: nothing outlives the page here. */
  readonly lasting: boolean;
  /** The newest first. */
  list(): Promise<WidgetDraft[]>;
  /** Keeps it in the place of what there was of the same work; false when it is gone once the page is, or when there are too many. */
  keep(work: Work): Promise<boolean>;
  remove(key: string): Promise<void>;
  /** Asks the browser, once, not to clear it by itself; false when it does not say so. */
  persist(): Promise<boolean>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** What was kept, when it is something this page can go on with. */
function draftOf([at, kept]: [string, unknown]): WidgetDraft[] {
  if (!isRecord(kept) || kept['version'] !== 1 || at !== `${PREFIX}${String(kept['key'])}`) return [];
  const { raw, broken, from, ask, changed } = kept;
  const right = isRecord(raw) && [raw['html'], raw['css'], raw['js']].every((part) => typeof part === 'string') && (broken === undefined || typeof broken === 'string')
    && (from === 'house' || from === 'other') && (ask === undefined || ask === true) && typeof changed === 'number' && Number.isFinite(changed);
  return right ? [kept as unknown as WidgetDraft] : [];
}

/** The work of a draft, as it was when it was kept. */
export const workOf = ({ key, raw, broken, from, ask }: WidgetDraft): Work => ({ key, raw, broken: broken ?? null, from, ...(ask ? { ask } : {}) });

export async function openDrafts(disk: PageDisk = openPageDisk(DRAFTS_DB)): Promise<Drafts> {
  const read = async (): Promise<WidgetDraft[]> => (await disk.all(PREFIX)).flatMap(draftOf);
  /** What is known to be there: only for something new all of it has to be counted. */
  const known = new Set<string>();
  let asked: Promise<boolean> | null = null;
  /** One change after the other, so that the last one stays. */
  let turn: Promise<unknown> = Promise.resolve();

  async function put({ key, raw, broken, from, ask }: Work, changed: number): Promise<boolean> {
    if (!known.has(key)) {
      const all = await read();
      if (all.length >= MAX_DRAFTS && !all.some((one) => one.key === key)) return false;
    }
    const draft: WidgetDraft = { version: 1, key, raw, ...(broken === null ? {} : { broken }), from, ...(ask ? { ask } : {}), changed };
    await disk.change(`${PREFIX}${key}`, () => draft);
    known.add(key);
    return disk.lasting();
  }

  // whether anything lasts here is only known once the database was opened
  await read().catch(() => []);
  return {
    get lasting() { return disk.lasting(); },
    list: async () => (await read().catch(() => [])).sort((a, b) => b.changed - a.changed),
    keep(work) {
      const now = Date.now();
      const done = turn.then(() => put(work, now)).catch(() => false);
      turn = done;
      return done;
    },
    remove(key) {
      const done = turn.then(() => disk.change(`${PREFIX}${key}`, () => undefined)).then(() => { known.delete(key); }, () => {});
      turn = done;
      return done;
    },
    persist: () => (asked ??= disk.persist()),
  };
}
