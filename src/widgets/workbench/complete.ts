import type { WidgetPermission } from '../permissions';
import { readCode, type CodeKind } from './read-code';

// What a widget can ask of `Homey`, and what can be offered where somebody is typing.

export type ApiGroup = 'start' | 'settings' | 'look' | 'size' | 'tile' | 'devices' | 'control' | 'flows' | 'zones' | 'history' | 'weather' | 'energy' | 'boards' | 'assets' | 'store';
/** What an entry does, as the word of its text. */
export type ApiAbout = 'ready' | 'language' | 'text' | 'instance' | 'settings' | 'settingsNews' | 'deviceIds' | 'device' | 'deviceNews' | 'devicesNews' | 'setValue' | 'openDevice'
  | 'flow' | 'openBoard' | 'zones' | 'zone' | 'history' | 'weather' | 'weatherNews' | 'energy' | 'energyNews' | 'asset' | 'theme' | 'themeNews' | 'setHeight' | 'size' | 'sizeNews'
  | 'insets' | 'insetsNews' | 'visibility' | 'tile' | 'tileNews' | 'storeGet' | 'storeKeys' | 'storeSet' | 'storeUpdate' | 'storeRemove' | 'storeBatch' | 'storeNews';
/** `name`: what stands after `Homey.`, or of an event the word for `Homey.on`. `wants`: the permission it is of no use without. */
export interface ApiEntry { name: string; call: string; group: ApiGroup; event?: true; wants?: WidgetPermission; about: ApiAbout }

const call = (group: ApiGroup, name: string, values: string, about: ApiAbout, wants?: WidgetPermission): ApiEntry =>
  ({ name, call: `Homey.${name}(${values})`, group, about, ...(wants ? { wants } : {}) });
const news = (group: ApiGroup, name: string, about: ApiAbout, wants?: WidgetPermission): ApiEntry =>
  ({ name, call: `Homey.on('${name}', fn)`, group, event: true, about, ...(wants ? { wants } : {}) });

/** Everything a widget can use, in the order it is offered in. */
export const HOMEY_API: readonly ApiEntry[] = [
  call('start', 'ready', '', 'ready'),
  call('start', 'language', '', 'language'),
  call('start', '__', 'key', 'text'),
  call('start', 'getWidgetInstanceId', '', 'instance'),
  call('settings', 'getSettings', '', 'settings'),
  news('settings', 'settings.set', 'settingsNews'),
  call('devices', 'getDeviceIds', 'setting', 'deviceIds', 'devices'),
  call('devices', 'devices.get', 'id', 'device', 'devices'),
  news('devices', 'device', 'deviceNews', 'devices'),
  news('devices', 'devices', 'devicesNews', 'devices'),
  call('control', 'devices.setCapabilityValue', 'id, capability, value', 'setValue', 'control'),
  call('devices', 'openDevice', 'id', 'openDevice', 'devices'),
  call('flows', 'flows.start', 'id', 'flow', 'flows'),
  call('boards', 'openBoard', 'id', 'openBoard', 'boards'),
  call('zones', 'zones.list', '', 'zones', 'zones'),
  call('zones', 'zones.get', 'id', 'zone', 'zones'),
  call('history', 'history.get', 'device, capability, period', 'history', 'history'),
  call('weather', 'weather.get', '', 'weather', 'weather'),
  news('weather', 'weather', 'weatherNews', 'weather'),
  call('energy', 'energy.get', 'period', 'energy', 'energy'),
  news('energy', 'energy', 'energyNews', 'energy'),
  call('assets', 'assets.get', 'setting', 'asset', 'assets'),
  call('look', 'theme', '', 'theme'),
  news('look', 'theme', 'themeNews'),
  call('size', 'size', '', 'size'),
  news('size', 'size', 'sizeNews'),
  call('size', 'setHeight', 'px', 'setHeight'),
  call('size', 'insets', '', 'insets'),
  news('size', 'insets', 'insetsNews'),
  news('size', 'visibility', 'visibility'),
  call('tile', 'tile.get', '', 'tile'),
  news('tile', 'tile', 'tileNews'),
  call('store', 'store.set', 'key, value', 'storeSet', 'storage'),
  call('store', 'store.update', 'key, revision, value', 'storeUpdate', 'storage'),
  call('store', 'store.get', 'key', 'storeGet', 'storage'),
  call('store', 'store.keys', 'prefix', 'storeKeys', 'storage'),
  call('store', 'store.remove', 'key', 'storeRemove', 'storage'),
  call('store', 'store.batch', 'changes', 'storeBatch', 'storage'),
  news('store', 'store', 'storeNews', 'storage'),
];

/** `insert` comes in the place of what stands between `from` and the caret. */
export interface Suggestion { insert: string; label: string; group: ApiGroup | 'token'; about: ApiAbout | { token: string } }
type Offer = { from: number; list: Suggestion[] } | null;

const MOST = 50;
/** Where a word begins: at the start, past a sign, and at a capital. */
const WORD_START = /(?<![^.'-])[^.'-]|(?<![A-Z])[A-Z]/g;

/** What fits the letters that were typed: first what begins with them, then what has them at the start of another word; the more often the better. */
function fitting<T>(all: readonly T[], typed: string, nameOf: (one: T) => string): T[] {
  if (typed === '') return [...all];
  const letters = typed.toLowerCase();
  return all.map((one) => {
    const name = nameOf(one);
    const times = [...name.matchAll(WORD_START)].filter(({ index }) => name.slice(index).toLowerCase().startsWith(letters)).length;
    return { one, times, begins: Number(name.toLowerCase().startsWith(letters)) };
  }).filter(({ times }) => times > 0).sort((a, b) => b.begins - a.begins || b.times - a.times).map(({ one }) => one);
}

const offer = (from: number, list: Suggestion[]): Offer => (list.length > 0 ? { from, list: list.slice(0, MOST) } : null);

/** The colour of the last piece of a code: whether its end is in a text, in a note or in the code itself. */
const inkAtEnd = (code: string, kind: CodeKind) => readCode(code, kind).lines.at(-1)!.at(-1);

/** The CSS that a piece of HTML ends in: of a style attribute or of a style element. */
function styleAtEnd(html: string): string | null {
  const runs = readCode(html, 'html').lines.flat();
  const inText = runs.at(-1)?.ink === 'text';
  let css = '';
  while (runs.length > 0 && runs.at(-1)!.ink === (inText ? 'text' : 'plain')) css = runs.pop()!.text + css;
  if (inText) {
    const before = runs.filter(({ ink }) => ink !== 'plain').slice(-2);
    return before[0]?.ink === 'word' && before[0].text.toLowerCase() === 'style' && before[1]?.text === '=' ? css.replace(/^["']/, '') : null;
  }
  const tag = runs.map(({ ink }) => ink).lastIndexOf('name');
  return tag > 0 && runs[tag]!.text.toLowerCase() === 'style' && runs[tag - 1]!.text.endsWith('<') ? css : null;
}

/** Whether a value of the theme can stand at the end of a code: in CSS, in a style in the HTML, and in any text of the script. */
function takesToken(code: string, kind: CodeKind): boolean {
  if (kind === 'js') return inkAtEnd(code, kind)?.ink === 'text';
  const css = kind === 'css' ? code : kind === 'html' ? styleAtEnd(code) : null;
  if (css === null) return false;
  const ink = inkAtEnd(css, 'css')?.ink;
  return ink !== 'text' && ink !== 'comment';
}

function tokensFor(before: string, kind: CodeKind, tokens: readonly string[]): Offer {
  const typed = /(?<![\w-])var\(\s*--([\w-]*)$/i.exec(before)?.[1];
  if (typed === undefined || !takesToken(before, kind)) return null;
  const ofTile = (token: string): boolean => token.startsWith('--tile-');
  const all = [...tokens.filter(ofTile), ...tokens.filter((token) => !ofTile(token))];
  return offer(before.length - typed.length - 2, fitting(all, typed, (token) => token.slice(2)).map((token) => ({ insert: token, label: token, group: 'token', about: { token } })));
}

/** A call as it is typed: whole when it takes no values, else up to the first. `opened`: its bracket is there already. */
function typedCall(entry: ApiEntry, opened: boolean): string {
  if (opened) return entry.event ? 'on' : entry.name;
  if (entry.event) return `on('${entry.name}', `;
  return entry.call.endsWith('()') ? `${entry.name}()` : `${entry.name}(`;
}

function callsFor(before: string, next: string): Offer {
  const show = (entry: ApiEntry, insert: string): Suggestion => ({ insert, label: entry.call, group: entry.group, about: entry.about });
  const event = /(?<![\w$])Homey\??\.on\(\s*(["'`])([\w.]*)$/.exec(before);
  if (event) {
    const typed = event[2]!;
    // the text has to begin here, and not further back with all of this in it
    if (inkAtEnd(before, 'js')?.text !== event[1]! + typed) return null;
    return offer(before.length - typed.length, fitting(HOMEY_API.filter((entry) => entry.event), typed, ({ name }) => name).map((entry) => show(entry, entry.name)));
  }
  const typed = /(?<![\w$])Homey\??\.([\w$.]*)$/.exec(before)?.[1];
  if (typed === undefined) return null;
  const ink = inkAtEnd(before, 'js')?.ink;
  if (ink === 'text' || ink === 'comment') return null;
  return offer(before.length - typed.length, fitting(HOMEY_API, typed, (entry) => (entry.event ? `on'${entry.name}` : entry.name)).map((entry) => show(entry, typedCall(entry, next === '('))));
}

/** What can be offered at the caret: what `Homey` has, or the values of the theme; null when there is nothing. */
export function suggest(code: string, caret: number, kind: CodeKind, tokens: readonly string[]): { from: number; list: Suggestion[] } | null {
  const before = code.slice(0, caret);
  return tokensFor(before, kind, tokens) ?? (kind === 'js' ? callsFor(before, code.charAt(caret)) : null);
}

/** How many letters have to be put in, left out or changed to make one word of another. */
function lettersBetween(one: string, other: string): number {
  let row = Array.from({ length: other.length + 1 }, (_, n) => n);
  for (const [i, letter] of [...one].entries()) {
    const next = [i + 1];
    for (let j = 0; j < other.length; j += 1) next.push(Math.min(next[j]! + 1, row[j + 1]! + 1, row[j]! + (letter === other[j] ? 0 : 1)));
    row = next;
  }
  return row[other.length]!;
}

const NAMES = [...HOMEY_API.filter(({ event }) => !event).map(({ name }) => name), 'on'];

/** The name of `Homey` that somebody meant with one that is not there: at most two letters off, and less than half of what is there. */
export function nearest(name: string): string | null {
  const found = NAMES.map((one) => ({ one, off: Math.abs(one.length - name.length) > 2 ? 3 : lettersBetween(name, one) })).filter(({ off }) => off <= 2 && off * 2 < name.length);
  return found.sort((a, b) => a.off - b.off)[0]?.one ?? null;
}
