// Measures what the hub answers for the moods, Logic, users and notifications of the new widgets: how many, which
// fields, which kinds, which marks a text has, and which news comes. Never a name, a text, a value or an id; a field
// name or a state of a device is told only when it is one plain word. Only for measuring, on the inspection page and
// in the settings of the app.

import { failure, inTime } from './weather-energy-probe';

export type WidgetManager = 'sessions' | 'moods' | 'logic' | 'users' | 'presence' | 'notifications';

/** What the hub can be asked here, read only. */
export interface RawWidgetManagers {
  call(manager: WidgetManager, operation: string, args?: Record<string, unknown>): Promise<unknown>;
  /** Hears the names of what a manager of the hub sends; returns how to stop. */
  listen(uri: string, onEvent: (event: string) => void): Promise<() => void>;
}

/** A field name or a state of a device that can be told: one plain word. */
const WORD = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;
/** The name of a right. */
const SCOPE = /^homey(?:\.[a-z]+)*$/;
/** A name of news, like `variable.update`: two plain words, so never one that holds an id. */
const NEWS = /^[a-z_]{1,20}\.[a-z_]{1,20}$/;
/** Marks a text may hold, told by how many texts hold them. */
const MARKS: readonly (readonly [string, RegExp])[] = [
  ['**', /\*\*/], ['*', /(?<!\*)\*(?!\*)/], ['__', /__/], ['`', /`/], ['[', /\[/], ['<', /</], ['#', /#/], ['regeleinde', /\n/],
];
const LIMIT_ID = 100;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** The entries of a list the hub gives as an array or as a record by id; null when it is neither. */
const entries = (value: unknown): Record<string, unknown>[] | null => (Array.isArray(value) ? value : isRecord(value) ? Object.values(value) : null)?.filter(isRecord) ?? null;

const kindOf = (value: unknown): string => {
  if (value === null) return 'leeg';
  if (value === undefined) return 'ontbreekt';
  if (typeof value === 'boolean') return 'ja/nee';
  if (typeof value === 'number') return 'getal';
  if (typeof value === 'string') return 'tekst';
  if (Array.isArray(value)) return 'lijst';
  return isRecord(value) ? '{…}' : 'anders';
};
/** An answer as its fields and their kinds, one level deep. */
const shapeOf = (value: unknown): string => (isRecord(value)
  ? `{${Object.keys(value).filter((key) => WORD.test(key)).sort().map((key) => `${key} ${kindOf(value[key])}`).join('; ')}}`
  : kindOf(value));
/** The field names of all entries together, as plain words. */
const fieldsOf = (list: readonly Record<string, unknown>[]): string => [...new Set(list.flatMap((entry) => Object.keys(entry)))].filter((key) => WORD.test(key)).sort().join(' ') || 'geen';
/** Counts as "word n, word n", in the order given, or sorted; only words seen. */
const counted = (counts: Map<string, number>, order?: readonly string[]): string => {
  const keys = order ? order.filter((key) => counts.has(key)) : [...counts.keys()].sort();
  return keys.map((key) => `${key} ${counts.get(key)}`).join(', ') || 'niets';
};
const add = (counts: Map<string, number>, key: string): void => { counts.set(key, (counts.get(key) ?? 0) + 1); };
const truth = (value: unknown): string => (value === true ? 'waar' : value === false ? 'onwaar' : value === null ? 'leeg' : value === undefined ? 'ontbreekt' : 'anders');
const TRUTHS = ['waar', 'onwaar', 'leeg', 'ontbreekt', 'anders'] as const;
/** Whether times, in the order given, fall, rise or neither; without two of them, unknown. */
const orderOf = (times: readonly number[]): string => {
  const known = times.filter((time) => Number.isFinite(time));
  if (known.length < 2) return 'onbekend';
  const pairs = known.slice(1).map((time, i) => time - known[i]!);
  if (pairs.every((step) => step <= 0)) return 'nieuwste eerst';
  if (pairs.every((step) => step >= 0)) return 'oudste eerst';
  return 'door elkaar';
};
const range = (numbers: readonly number[]): string => (numbers.length === 0 ? 'geen' : `${Math.min(...numbers)} tot ${Math.max(...numbers)}`);

/** The measurement, as text to paste; `listenMs`: how long to listen for news of the four managers, all at once. */
export async function probeNewWidgets(raw: RawWidgetManagers, listenMs: number): Promise<string> {
  const lines: string[] = ['--- nieuwe widgets ---'];
  const ask = async (label: string, manager: WidgetManager, operation: string, args?: Record<string, unknown>): Promise<{ ok: true; value: unknown } | { ok: false }> => {
    try {
      return { ok: true, value: await inTime(raw.call(manager, operation, args)) };
    } catch (error) {
      lines.push(`${label}: ${failure(error)}`);
      return { ok: false };
    }
  };

  const session = await ask('rechten', 'sessions', 'getSessionMe');
  if (session.ok) {
    const told = isRecord(session.value) ? session.value : {};
    const scopes = Array.isArray(told['intersectedScopes']) ? told['intersectedScopes'] : Array.isArray(told['scopes']) ? told['scopes'] : [];
    lines.push(`rechten: ${scopes.filter((scope): scope is string => typeof scope === 'string' && SCOPE.test(scope)).sort().join(' ') || 'geen'}`);
  }

  // moods: how many, their fields, how many devices each, which states they set
  const moods = await ask('moods', 'moods', 'getMoods');
  if (moods.ok) {
    const list = entries(moods.value);
    if (list === null) lines.push('moods: geen lijst');
    else {
      lines.push(`moods: ${list.length}`);
      lines.push(`mood velden: ${fieldsOf(list)}`);
      const states = new Map<string, number>();
      const holders = new Map<string, number>();
      const holds = new Map<string, number>();
      let others = 0;
      const devices = list.map((mood) => {
        add(holders, Array.isArray(mood['devices']) ? 'lijst' : isRecord(mood['devices']) ? 'record' : kindOf(mood['devices']));
        const all = entries(mood['devices']) ?? [];
        for (const device of all) {
          add(holds, kindOf(device['state']));
          for (const state of Object.keys(isRecord(device['state']) ? device['state'] : {})) {
            if (WORD.test(state)) add(states, state);
            else others += 1;
          }
        }
        return all.length;
      });
      lines.push(`apparaten per mood: ${range(devices)}`);
      lines.push(`apparaten van een mood als: ${counted(holders)}`);
      lines.push(`standen van een apparaat als: ${counted(holds)}`);
      lines.push(`standen in moods: ${counted(states)}${others > 0 ? `, andere ${others}` : ''}`);
    }
  }

  // Logic: per kind; numbers whole or not
  const variables = await ask('variabelen', 'logic', 'getVariables');
  if (variables.ok) {
    const list = entries(variables.value);
    if (list === null) lines.push('variabelen: geen lijst');
    else {
      const kinds = new Map<string, number>();
      let whole = 0;
      let parts = 0;
      for (const variable of list) {
        const type = variable['type'];
        add(kinds, type === 'boolean' ? 'ja/nee' : type === 'number' ? 'getal' : type === 'string' ? 'tekst' : 'anders');
        if (type === 'number' && typeof variable['value'] === 'number') {
          if (Number.isInteger(variable['value'])) whole += 1;
          else parts += 1;
        }
      }
      lines.push(`variabelen: ${list.length} (${counted(kinds, ['ja/nee', 'getal', 'tekst', 'anders'])})`);
      lines.push(`getallen: ${whole} heel, ${parts} met decimalen`);
      lines.push(`variabele velden: ${fieldsOf(list)}`);
    }
  }

  // users: whether present and asleep are filled in, as shapes
  const users = await ask('gebruikers', 'users', 'getUsers');
  if (users.ok) {
    const list = entries(users.value);
    if (list === null) lines.push('gebruikers: geen lijst');
    else {
      const enabled = list.filter((user) => user['enabled'] !== false);
      lines.push(`gebruikers: ${list.length} (ingeschakeld ${enabled.length})`);
      for (const field of ['present', 'asleep'] as const) {
        const seen = new Map<string, number>();
        for (const user of list) add(seen, truth(user[field]));
        lines.push(`${field}: ${counted(seen, TRUTHS)}`);
      }
      const roles = new Map<string, number>();
      for (const user of list) add(roles, typeof user['role'] === 'string' && /^[a-z]{1,20}$/.test(user['role']) ? user['role'] : 'anders');
      lines.push(`rollen: ${counted(roles)}`);
      lines.push(`gebruiker velden: ${fieldsOf(list)}`);
      // without present on the user itself: the presence of each enabled user, as a shape
      const unknown = enabled.filter((user) => typeof user['present'] !== 'boolean' && typeof user['id'] === 'string');
      if (unknown.length > 0) {
        for (const [label, operation] of [['aanwezig per gebruiker', 'getPresent'], ['slaapt per gebruiker', 'getAsleep']] as const) {
          const shapes = new Set<string>();
          for (const user of unknown) {
            const answer = await ask(label, 'presence', operation, { id: user['id'] as string });
            if (answer.ok) shapes.add(shapeOf(answer.value));
          }
          if (shapes.size > 0) lines.push(`${label}: ${[...shapes].sort().join(' | ')}`);
        }
      }
    }
  }
  const me = await ask('ik', 'users', 'getUserMe');
  if (me.ok && isRecord(me.value)) lines.push(`ik: present ${truth(me.value['present'])}, asleep ${truth(me.value['asleep'])}`);

  // notifications: how many, how long, which marks, in which order, from how many
  const senders = new Set<string>();
  const notifications = await ask('meldingen', 'notifications', 'getNotifications');
  if (notifications.ok) {
    const list = entries(notifications.value);
    if (list === null) lines.push('meldingen: geen lijst');
    else {
      lines.push(`meldingen: ${list.length}`);
      lines.push(`melding velden: ${fieldsOf(list)}`);
      const texts = list.map((item) => item['excerpt']).filter((text): text is string => typeof text === 'string');
      lines.push(`lengte tekst: ${range(texts.map((text) => [...text].length))}`);
      const marks = new Map<string, number>();
      for (const text of texts) for (const [mark, found] of MARKS) if (found.test(text)) add(marks, mark);
      lines.push(`tekens: ${counted(marks, MARKS.map(([mark]) => mark))}`);
      lines.push(`volgorde meldingen: ${orderOf(list.map((item) => (typeof item['dateCreated'] === 'string' ? Date.parse(item['dateCreated']) : Number.NaN)))}`);
      for (const item of list) if (typeof item['ownerUri'] === 'string') senders.add(item['ownerUri']);
      lines.push(`afzenders in meldingen: ${senders.size}`);
    }
  }
  const owners = await ask('afzenders', 'notifications', 'getOwners');
  if (owners.ok) {
    const list = entries(owners.value);
    if (list === null) lines.push('afzenders: geen lijst');
    else {
      const long = list.filter((owner) => typeof owner['id'] === 'string' && owner['id'].length > LIMIT_ID).length;
      lines.push(`afzenders: ${list.length} (langer dan ${LIMIT_ID} tekens: ${long})`);
      // the filter "from whom" relies on the sender of a notification being in this list
      if (senders.size > 0) {
        const known = new Set(list.map((owner) => owner['id']));
        lines.push(`afzenders gevonden: ${[...senders].filter((uri) => known.has(uri)).length} van ${senders.size}`);
      }
    }
  }

  // news of the four managers, all at once: only names, and how often
  const listened = await Promise.all((['moods', 'logic', 'users', 'notifications'] as const).map(async (manager) => {
    const heard = new Map<string, number>();
    try {
      const listening = raw.listen(`homey:manager:${manager}`, (event) => { if (NEWS.test(event)) add(heard, event); });
      // given up on, a listener that still comes is stopped at once
      const stop = await inTime(listening).catch((error: unknown) => {
        listening.then((late) => { late(); }, () => {});
        throw error;
      });
      await new Promise((done) => { setTimeout(done, listenMs); });
      stop();
      return `nieuws ${manager} in ${Math.round(listenMs / 1000)} s: ${counted(heard)}`;
    } catch (error) {
      return `nieuws ${manager}: ${failure(error)}`;
    }
  }));
  lines.push(...listened);
  return lines.join('\n');
}
