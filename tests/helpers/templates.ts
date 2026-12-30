import { vi } from 'vitest';
import { isTemplateId } from '../../src/templates/ids';
import { createTemplateRoom } from '../../src/templates/room';
import type { TemplateLibrary, TemplatesContext, TemplatesRefusal, TemplatesWhy } from '../../src/templates/source';
import type { HubLayout } from '../../src/layout/types';
import { TEMPLATE_LIMITS, type TemplateEntry, type TemplateKinds, type TemplateOp, type TemplatesDoc, type ThemeTemplates } from '../../src/templates/types';
import { board, flowTile, hubLayout, overview, ownSection, sensorTile, tileLayout } from './layout';

const WAITS_AT_HOME: readonly string[] = ['consent', 'revoke', 'resume'];
const PLAIN = '<template name="Strak" for="any"><face size="small"><name/></face></template>';

/**
 * The templates of a house in memory, at home and allowed to change them, with the rules of the real library: what comes
 * from somebody else waits for a yes, a yes is for one text, and a change is all or nothing. What an entry does not say is
 * that of a template of the house itself.
 */
export function fakeTemplates(entries: Partial<TemplateEntry>[] = [], themes: Readonly<Record<string, ThemeTemplates>> = {}) {
  const listeners = new Set<() => void>();
  let way: { where: ReturnType<TemplateLibrary['where']>; why: TemplatesWhy } = { where: 'house', why: null };
  let refusal: TemplatesRefusal | null = null;
  const written = new Map<string, string>();
  let gone: TemplateEntry[] = [];
  const lined = (entry: Partial<TemplateEntry>, at: number): TemplateEntry => ({ id: `tpl-${String(at + 1).padStart(16, '0')}`, text: PLAIN, from: 'house', rev: 1, ...entry });
  let doc: TemplatesDoc = { revision: entries.length > 0 ? 1 : 0, items: entries.map(lined), themes };
  const lay = (next: TemplatesDoc): void => {
    doc = next;
    for (const listener of [...listeners]) listener();
  };

  /** What one change makes of the library, or why it is refused. */
  function applied(on: TemplatesDoc, op: TemplateOp, thrown: TemplateEntry[]): TemplatesDoc | TemplatesRefusal {
    const away = way.where === 'away';
    const [what] = Object.keys(op);
    if (away && WAITS_AT_HOME.includes(what!)) return 'at-home';
    const rev = doc.revision + 1;
    const there = (id: string): TemplateEntry | undefined => on.items.find((entry) => entry.id === id);
    const put = (entry: TemplateEntry): TemplatesDoc => ({ ...on, items: there(entry.id) ? on.items.map((one) => (one.id === entry.id ? entry : one)) : [...on.items, entry] });
    const keep = ({ id, text, pasted }: { id: string; text: string; pasted?: true }): TemplatesDoc | TemplatesRefusal => {
      if (!isTemplateId(id) || !text.trimStart().startsWith('<template')) return 'bad';
      if (text.length > TEMPLATE_LIMITS.textBytes) return 'too-big';
      if (!there(id) && on.items.length >= TEMPLATE_LIMITS.templates) return 'full';
      if (there(id)?.text === text) return on;
      if (away) written.set(id, text);
      return put({ id, text, rev, ...(away || pasted ? { from: 'other', waiting: true } : { from: 'house' }) });
    };
    if ('save' in op) return keep(op.save);
    if ('restore' in op) {
      const old = [...gone, ...thrown].find((entry) => entry.id === op.restore.id && entry.text === op.restore.text);
      return old ? put(old) : keep(op.restore);
    }
    if ('remove' in op) {
      thrown.push(...on.items.filter((entry) => entry.id === op.remove));
      return { ...on, items: on.items.filter((entry) => entry.id !== op.remove) };
    }
    if ('consent' in op) {
      const entry = there(op.consent.id);
      if (entry?.rev !== op.consent.rev) return 'bad';
      const { waiting: _waits, ...rest } = entry;
      return put({ ...rest, consent: entry.rev });
    }
    if ('revoke' in op) {
      const entry = there(op.revoke);
      if (!entry) return 'bad';
      const { consent: _yes, ...rest } = entry;
      return put({ ...rest, waiting: true });
    }
    if ('resume' in op) {
      const { paused: _still, ...rest } = on;
      return rest;
    }
    if ('takeIn' in op || 'restorePackage' in op) throw new Error('This house takes no packages in: use the real library');
    const theme = 'kinds' in op ? op.kinds.theme : op.dropPackage;
    const { [theme]: own, ...others } = on.themes;
    if ('kinds' in op) {
      const kinds: TemplateKinds = op.kinds.kinds;
      const line = { kinds, items: own?.items ?? [], files: own?.files ?? [] };
      return { ...on, themes: Object.keys(kinds).length + line.items.length + line.files.length > 0 ? { ...others, [theme]: line } : others };
    }
    const elsewhere = new Set(Object.values(others).flatMap(({ items }) => items));
    const goes = (own?.items ?? []).filter((id) => !elsewhere.has(id));
    thrown.push(...on.items.filter((entry) => goes.includes(entry.id)));
    return { ...on, items: on.items.filter((entry) => !goes.includes(entry.id)), themes: others };
  }

  return {
    list: () => doc,
    why: () => way.why,
    where: () => way.where,
    writtenHere: (id: string, text: string): boolean => written.get(id) === text,
    /** A spy, so a test can see what was asked. */
    change: vi.fn(async (ops: readonly TemplateOp[]): Promise<{ ok: true } | { ok: false; error: TemplatesRefusal }> => {
      if (refusal) return { ok: false, error: refusal };
      const thrown: TemplateEntry[] = [];
      const before = new Map(written);
      let next = doc;
      for (const op of ops) {
        const result = applied(next, op, thrown);
        if (typeof result === 'string') {
          written.clear();
          for (const [id, text] of before) written.set(id, text);
          return { ok: false, error: result };
        }
        next = result;
      }
      gone = [...gone, ...thrown].slice(-TEMPLATE_LIMITS.undone);
      if (JSON.stringify(next) !== JSON.stringify(doc)) lay({ ...next, revision: doc.revision + 1 });
      return { ok: true };
    }),
    subscribe(run: () => void): () => void {
      listeners.add(run);
      return () => { listeners.delete(run); };
    },
    stop: vi.fn(),
    /** Another library, as if it was changed somewhere else; whoever listens hears of it. */
    put(next: Partial<TemplateEntry>[], of: Readonly<Record<string, ThemeTemplates>> = {}, paused = false): void {
      lay({ revision: doc.revision + 1, ...(paused ? { paused: true } : {}), items: next.map(lined), themes: of });
    },
    /** Another way to the templates, such as a phone away from home; whoever listens hears of it. */
    say(next: Partial<typeof way>): void { way = { ...way, ...next }; lay(doc); },
    /** What is changed from now on is refused, with this reason; null: no longer. */
    refuse(why: TemplatesRefusal | null): void { refusal = why; },
    /** How many listen now. */
    heard: (): number => listeners.size,
  } satisfies TemplateLibrary & Record<string, unknown>;
}

/** What tiles and panels get of a library, as the app gives it to them: the plain tile, unless `more` chooses. */
export function templatesContext(library: TemplateLibrary = fakeTemplates(), more: Partial<Omit<TemplatesContext, 'version'>> = {}): TemplatesContext {
  let version = 0;
  library.subscribe(() => { version += 1; });
  return { get version() { return version; }, choose: () => ({ prepared: null, why: 'none' }), sheet: () => null, room: createTemplateRoom(), ...more };
}

export const ROUND_DIAL = 'tpl-a1b2c3d4e5f60718';
export const BIG_NUMBER = 'tpl-0000000000000042';

/**
 * Tiles with a template of their own: with two devices for it, the plain tile whatever the theme says, a widget in its
 * place, a flow button with one the app has to start from, and one on a dashboard that shows one tile.
 */
export const withEveryTemplate = (): HubLayout => hubLayout([
  overview([
    ownSection('own:a', [
      sensorTile('t-1', 'd1', 'measure_temperature', {
        label: 'Woonkamer', icon: 'thermostat', tap: { do: 'rooms' }, template: { use: ROUND_DIAL, slots: { outside: { deviceId: 'out' }, power: { deviceId: 'meter', capabilityId: 'measure_power' } } },
      }),
      sensorTile('t-2', 'd2', 'measure_temperature', { template: { use: false } }),
      tileLayout({ kind: 'light', id: 't-3', deviceId: 'd3', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, { template: { use: 'widget:ring' } }),
      { ...flowTile('t-4', 'f1'), template: { use: 'tpl-start-round-button' } },
    ]),
    ownSection('own:b', [sensorTile('t-5', 'd5')]),
  ]),
  board('d-2', [ownSection('own:c', [sensorTile('t-6', 'd6', 'measure_temperature', { template: { use: BIG_NUMBER } })])], { name: 'Groot', arrangement: { kind: 'panel' } }),
], { names: { d1: 'Een', out: 'Buiten', meter: 'Meter', 'meter/measure_power': 'Vermogen' } });
