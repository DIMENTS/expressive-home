import type { TileCols, TileRows, TileSize, WidgetSettingValue } from '../dashboard/types';
import { TEMPLATE_KINDS, type TemplateKind } from '../templates/types';
import { deflate } from '../theme/deflate';
import { inflate } from '../theme/inflate';
import { WIDGET_PERMISSIONS, type WidgetPermission } from './permissions';
import type { SettingType } from './settings';

export const WIDGET_FILE_FORMAT = 'expressive-home-widget';
/** The most a widget file may be, in characters of its JSON: as it comes, and as the widget it becomes. */
export const WIDGET_FILE_LIMIT = 100_000;
export const MAX_SETTINGS = 12;
const MAX_VALUES = 30;
/** The most devices chosen one by one in one setting: as many as the length of its value has room for. */
export const MAX_DEVICES = 12;
const MAX_TEXTS = 200;
const NAME = 60;
const ABOUT = 200;

/** A text in the languages the maker gave; at least one. */
export type WidgetText = Partial<Record<'en' | 'nl', string>>;

/** The kinds of devices a widget can ask for: the groups of the dashboard that hold devices. */
export const WIDGET_KINDS = ['lights', 'switches', 'climate', 'covers', 'media', 'household', 'vehicles', 'water', 'cameras', 'security'] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];

/** The words of a widget file for what its user can choose from the files of the house; an image is a photo there. */
const FILE_KINDS = ['image', 'font', 'icon'] as const;
export type WidgetFileKind = (typeof FILE_KINDS)[number];

/** The sizes a widget can have: the least and the most columns and rows, and whether it can fill a panel or the whole screen. */
export interface WidgetSpan { cols: readonly [TileCols, TileCols]; rows: readonly [TileRows, TileRows]; panel: boolean; full: boolean }

export interface WidgetSettingFile {
  id: string;
  type: SettingType;
  title: WidgetText;
  default?: WidgetSettingValue;
  values?: { id: string; title: WidgetText }[];
  min?: number;
  /** Of a number the highest, of devices the most that can be chosen. */
  max?: number;
  device?: string;
  /** Of devices and of a kind: only this one. */
  kind?: WidgetKind;
  /** Of a kind: the setting that holds the room it can keep to. */
  zone?: string;
  file?: WidgetFileKind;
}

interface WidgetFileBase {
  format: typeof WIDGET_FILE_FORMAT;
  id: string;
  name: WidgetText;
  description: WidgetText;
  icon: string | null;
  widgetVersion: string;
  settings: WidgetSettingFile[];
  html: string;
  css: string;
  js: string;
  texts: Record<string, Record<string, string>>;
}

export interface WidgetFile1 extends WidgetFileBase { version: 1; sizes: TileSize[] }
/**
 * Says beforehand what the widget wants; what is not among its permissions it never gets. `draws`: it draws the tiles of these
 * kinds rather than being a tile itself. It then has no permissions and no settings: all it hears of is the device of its tile.
 */
export interface WidgetFile2 extends WidgetFileBase { version: 2; sizes: WidgetSpan; permissions: WidgetPermission[]; draws?: { kinds: TemplateKind[] } }

/** An own widget as it is kept and shared. */
export type WidgetFile = WidgetFile1 | WidgetFile2;

/** Whether this version can let a widget draw a tile. */
export const DRAWS_HERE: boolean = true;
const NONE: readonly TemplateKind[] = [];
/** The kinds of tile a widget draws; none for one that is a tile itself. */
export const drawsKinds = (widget: WidgetFile): readonly TemplateKind[] => (widget.version === 2 ? widget.draws?.kinds : undefined) ?? NONE;

/** The sizes a widget can have, whatever the version of its file. */
export function spanOf(widget: WidgetFile): WidgetSpan {
  if (widget.version === 2) return widget.sizes;
  return { cols: [widget.sizes.includes('single') ? 1 : 2, widget.sizes.includes('wide') ? 4 : 1], rows: [1, 3], panel: true, full: false };
}

/** The size a widget is placed in, as a tile keeps it: the first of version 1, the smallest of version 2. */
export function firstSize(widget: WidgetFile): { size: TileSize; cols?: TileCols; rows?: TileRows } {
  if (widget.version === 1) return { size: widget.sizes[0] ?? 'single' };
  const { cols: [cols], rows: [rows] } = widget.sizes;
  return { size: cols > 1 ? 'wide' : 'single', ...(cols > 2 ? { cols } : {}), ...(rows > 1 ? { rows } : {}) };
}

/**
 * What became of a file. `field`: with `bad-field` the first field that is wrong, in the order a file has them, such as
 * `settings[2].title`. It is there to be read and no part of the answer: what is copied, compared or sent leaves it out.
 */
export type ParsedWidget = { ok: true; widget: WidgetFile } | { ok: false; reason: 'not-a-widget' | 'too-new' | 'too-big' | 'bad-field' | 'damaged'; field?: string };

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const KEY = /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/;
const ICON = /^[a-z0-9_]{1,40}$/;
const VERSION = /^[0-9A-Za-z.+-]{1,20}$/;
const TYPES: readonly SettingType[] = ['text', 'textarea', 'number', 'checkbox', 'dropdown', 'device', 'capability', 'flow'];
/** What came with version 2: only the user chooses these, so a file cannot do it beforehand. */
const LATER_TYPES: readonly SettingType[] = ['devices', 'zone', 'class', 'board', 'asset', 'store'];
/** The kinds of settings a widget can have, by the version of its file. */
export const settingTypes = (version: 1 | 2): readonly SettingType[] => (version === 1 ? TYPES : [...TYPES, ...LATER_TYPES]);
/** The permission a setting is of no use without. */
export const ASKS: Partial<Record<SettingType, WidgetPermission>> = {
  device: 'devices', devices: 'devices', zone: 'devices', class: 'devices', capability: 'devices', flow: 'flows', board: 'boards', asset: 'assets', store: 'storage',
};

type Obj = Record<string, unknown>;
const isRecord = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);

class Bad extends Error {
  constructor(readonly field: string) { super(field); }
}
/** The one way out of a file that is wrong: with the field where it is. */
const bad = (field: string): never => { throw new Bad(field); };

/** A text in one or both languages; a plain string counts for both. `field`: only of a text there has to be. */
function textOf(raw: unknown, length: number, field?: string): WidgetText {
  const cut = (value: string): string => [...value.trim()].slice(0, length).join('');
  if (typeof raw === 'string') {
    const text = cut(raw);
    return text === '' ? (field === undefined ? {} : bad(field)) : { en: text };
  }
  const out: WidgetText = {};
  if (isRecord(raw)) {
    for (const language of ['en', 'nl'] as const) {
      const value = raw[language];
      if (typeof value === 'string' && cut(value) !== '') out[language] = cut(value);
    }
  }
  return field !== undefined && Object.keys(out).length === 0 ? bad(field) : out;
}

/** A text in the language asked for, else the other one. */
export const widgetText = (text: WidgetText, language: string): string => (language === 'nl' ? text.nl ?? text.en : text.en ?? text.nl) ?? '';

function plainValue(raw: unknown): WidgetSettingValue | undefined {
  if (raw === null || typeof raw === 'boolean' || typeof raw === 'string') return typeof raw === 'string' ? raw.slice(0, 500) : raw;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
}

/** One of a list of words; anything else makes the file wrong. */
const oneOf = <T extends string>(list: readonly T[], raw: unknown, field: string): T => (list.includes(raw as T) ? raw as T : bad(field));

/** A setting, with the settings before it by their id: one that belongs to another comes after it. */
function settingOf(raw: unknown, field: string, types: readonly SettingType[], before: Map<string, SettingType>): WidgetSettingFile {
  if (!isRecord(raw)) return bad(field);
  const id = raw['id'];
  // a widget has one store at most, always under the same name
  if (typeof id !== 'string' || !KEY.test(id) || before.has(id) || (raw['type'] === 'store' && id !== 'store')) return bad(`${field}.id`);
  const type = oneOf(types, raw['type'], `${field}.type`);
  const setting: WidgetSettingFile = { id, type, title: textOf(raw['title'], NAME, `${field}.title`) };
  const fallback = LATER_TYPES.includes(type) ? undefined : plainValue(raw['default']);
  if (fallback !== undefined) setting.default = fallback;
  if (type === 'number') {
    if (typeof raw['min'] === 'number' && Number.isFinite(raw['min'])) setting.min = raw['min'];
    if (typeof raw['max'] === 'number' && Number.isFinite(raw['max'])) setting.max = raw['max'];
  }
  if (type === 'dropdown') {
    const values = Array.isArray(raw['values']) ? raw['values'] : bad(`${field}.values`);
    if (values.length === 0 || values.length > MAX_VALUES) bad(`${field}.values`);
    setting.values = values.map((value, index) => {
      const place = `${field}.values[${index}]`;
      if (!isRecord(value) || typeof value['id'] !== 'string' || value['id'] === '' || value['id'].length > 40) return bad(place);
      return { id: value['id'], title: textOf(value['title'], NAME, place) };
    });
  }
  /** The setting this one belongs to: it is named in a field with the name of its type. */
  const earlier = (of: 'device' | 'zone'): string => { const name = raw[of]; return typeof name === 'string' && before.get(name) === of ? name : bad(`${field}.${of}`); };
  if (type === 'capability') setting.device = earlier('device');
  if (type === 'devices') setting.max = raw['max'] === undefined ? MAX_DEVICES : whole(raw['max'], MAX_DEVICES, `${field}.max`);
  if ((type === 'devices' || type === 'class') && raw['kind'] !== undefined) setting.kind = oneOf(WIDGET_KINDS, raw['kind'], `${field}.kind`);
  if (type === 'class' && raw['zone'] !== undefined) setting.zone = earlier('zone');
  if (type === 'asset') setting.file = raw['file'] === undefined ? 'image' : oneOf(FILE_KINDS, raw['file'], `${field}.file`);
  before.set(id, type);
  return setting;
}

/** A whole number from 1 to the most. */
const whole = (raw: unknown, most: number, field: string): number => (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= most ? raw : bad(field));

/** What a file of version 2 says of its sizes; what it leaves out can be anything, and no panel or whole screen. */
function sizesOf(raw: unknown): WidgetSpan {
  const given = raw === undefined ? {} : isRecord(raw) ? raw : bad('sizes');
  const range = <T extends number>(name: 'cols' | 'rows', most: T): readonly [T, T] => {
    const value = given[name];
    const field = `sizes.${name}`;
    if (value === undefined) return [1 as T, most];
    if (!Array.isArray(value) || value.length !== 2) return bad(field);
    const [least, highest] = value.map((one) => whole(one, most, field) as T) as [T, T];
    return least <= highest ? [least, highest] : bad(field);
  };
  const flag = (name: 'panel' | 'full'): boolean => { const value = given[name]; return value === undefined ? false : typeof value === 'boolean' ? value : bad(`sizes.${name}`); };
  return { cols: range<TileCols>('cols', 4), rows: range<TileRows>('rows', 3), panel: flag('panel'), full: flag('full') };
}

/** What a widget wants, checked with each other and with the settings it is going to have. */
function permissionsIn(raw: unknown, settings: unknown): WidgetPermission[] {
  const list = (Array.isArray(raw) ? raw : bad('permissions')).map((one) => oneOf(WIDGET_PERMISSIONS, one, 'permissions'));
  const has = new Set(list);
  if (has.size !== list.length) bad('permissions');
  if ((has.has('control') || has.has('history')) && !has.has('devices')) bad('permissions');
  // whoever writes in a store from outside may never move anything at home through it
  if (has.has('storage-away') && (!has.has('storage') || has.has('control') || has.has('flows'))) bad('permissions');
  for (const setting of Array.isArray(settings) ? settings : []) {
    const type = isRecord(setting) ? setting['type'] : null;
    const asks = typeof type === 'string' && Object.hasOwn(ASKS, type) ? ASKS[type as SettingType] : undefined;
    if (asks !== undefined && !has.has(asks)) bad('permissions');
  }
  return list;
}

/** Which tiles it draws. What such a widget cannot have is wrong where that stands, not here. */
function drawsIn(raw: Obj, permissions: readonly WidgetPermission[], sizes: WidgetSpan): { kinds: TemplateKind[] } {
  if (permissions.length > 0) bad('permissions');
  if (sizes.full) bad('sizes.full');
  const draws = isRecord(raw['draws']) ? raw['draws'] : bad('draws');
  const kinds = Array.isArray(draws['kinds']) && draws['kinds'].length > 0 ? draws['kinds'] : bad('draws.kinds');
  for (const kind of kinds) oneOf(TEMPLATE_KINDS, kind, 'draws.kinds');
  if (Array.isArray(raw['settings']) && raw['settings'].length > 0) bad('settings');
  return { kinds: TEMPLATE_KINDS.filter((kind) => kinds.includes(kind)) };
}

/** Whether a list has a word that is not in it here. */
const hasOther = (raw: unknown, known: readonly string[]): boolean => Array.isArray(raw) && raw.some((one) => typeof one === 'string' && !known.includes(one));
/** A file that asks for something only a later version of the dashboard has. */
const asksMore = (raw: Obj, draws: boolean): boolean => hasOther(raw['permissions'], WIDGET_PERMISSIONS)
  || (draws ? isRecord(raw['draws']) && hasOther(raw['draws']['kinds'], TEMPLATE_KINDS) : raw['draws'] !== undefined);

function textsOf(raw: unknown): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  if (!isRecord(raw)) return out;
  for (const language of ['en', 'nl']) {
    const entries = isRecord(raw[language]) ? Object.entries(raw[language] as Obj) : [];
    const kept = entries.filter((entry): entry is [string, string] => KEY.test(entry[0]) && typeof entry[1] === 'string').slice(0, MAX_TEXTS);
    if (kept.length > 0) out[language] = Object.fromEntries(kept.map(([key, value]) => [key, value.slice(0, ABOUT * 5)]));
  }
  return out;
}

const tooLarge = (value: unknown): boolean => JSON.stringify(value).length > WIDGET_FILE_LIMIT;

/** A widget, unless it became too large: what its file left out is filled in, and what is taken in has to be read again wherever it is kept or sent. */
const taken = (widget: WidgetFile): ParsedWidget => (tooLarge(widget) ? { ok: false, reason: 'too-big' } : { ok: true, widget });

/** How a file is read. `draws`: whether it may draw a tile. */
interface Reading { draws?: boolean }

/** A widget file, checked field by field; whatever is not right refuses the whole file. */
export function parseWidgetFile(raw: unknown, { draws = DRAWS_HERE }: Reading = {}): ParsedWidget {
  if (!isRecord(raw) || raw['format'] !== WIDGET_FILE_FORMAT) return { ok: false, reason: 'not-a-widget' };
  const version = raw['version'];
  if (typeof version === 'number' && version > 2) return { ok: false, reason: 'too-new' };
  if (version !== 1 && version !== 2) return { ok: false, reason: 'not-a-widget' };
  if (tooLarge(raw)) return { ok: false, reason: 'too-big' };
  if (version === 2 && asksMore(raw, draws)) return { ok: false, reason: 'too-new' };
  // in the order a file has its fields, so that the first one that is wrong is the one that is named
  try {
    const id = raw['id'];
    const about = {
      id: typeof id === 'string' && ID.test(id) ? id : bad('id'),
      name: textOf(raw['name'], NAME, 'name'), description: textOf(raw['description'], ABOUT),
      icon: typeof raw['icon'] === 'string' && ICON.test(raw['icon']) ? raw['icon'] : null,
      widgetVersion: typeof raw['widgetVersion'] === 'string' && VERSION.test(raw['widgetVersion']) ? raw['widgetVersion'] : '',
    };
    const body = (): Pick<WidgetFileBase, 'settings' | 'html' | 'css' | 'js' | 'texts'> => {
      const listed = raw['settings'] === undefined ? [] : Array.isArray(raw['settings']) ? raw['settings'] : bad('settings');
      if (listed.length > MAX_SETTINGS) bad('settings');
      const types = settingTypes(version);
      const before = new Map<string, SettingType>();
      const settings = listed.map((setting, index) => settingOf(setting, `settings[${index}]`, types, before));
      const code = (part: 'html' | 'css' | 'js'): string => { const text = raw[part]; return typeof text === 'string' ? text : bad(part); };
      return { settings, html: code('html'), css: code('css'), js: code('js'), texts: textsOf(raw['texts']) };
    };
    if (version === 2) {
      const [permissions, sizes] = [permissionsIn(raw['permissions'], raw['settings']), sizesOf(raw['sizes'])];
      return taken({ format: WIDGET_FILE_FORMAT, version, ...about, permissions, sizes, ...(raw['draws'] === undefined ? {} : { draws: drawsIn(raw, permissions, sizes) }), ...body() });
    }
    // it has no such field, so a file that has it was meant as one of version 2
    if (draws && raw['draws'] !== undefined) bad('draws');
    const sizes = (Array.isArray(raw['sizes']) ? raw['sizes'] : []).filter((size): size is TileSize => size === 'single' || size === 'wide');
    return taken({ format: WIDGET_FILE_FORMAT, version, ...about, sizes: sizes.length > 0 ? [...new Set(sizes)] : ['single', 'wide'], ...body() });
  } catch (error) {
    if (error instanceof Bad) return Object.defineProperty({ ok: false, reason: 'bad-field' } as const, 'field', { value: error.field });
    throw error;
  }
}

/** The most a packed code may become, in bytes: far more than a file may be, and never enough to stop a page. */
const UNPACKED_LIMIT = 1_000_000;
const CODE = /^EW(\d+)\.([A-Za-z0-9_-]+)\.([0-9a-z]+)$/;
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** The check number of a row of bytes, as many kinds of files have it. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Bytes in letters and digits. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
  try {
    return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/** A widget as a code to paste: its version, the file in letters and digits, from version 2 packed, and a check number of the file itself. */
export function toWidgetCode(widget: WidgetFile): string {
  const bytes = new TextEncoder().encode(JSON.stringify(widget));
  return `EW${widget.version}.${toBase64Url(widget.version === 1 ? bytes : deflate(bytes))}.${crc32(bytes).toString(36)}`;
}

/** A widget as the text of a file. */
export const toWidgetFileText = (widget: WidgetFile): string => `${JSON.stringify(widget, null, 2)}\n`;

/** A pasted code, or the text of a widget file, back into a widget; spaces and line breaks in a code do not matter. */
export function fromWidgetCode(input: string, reading?: Reading): ParsedWidget {
  const trimmed = input.trim();
  if (trimmed.length > WIDGET_FILE_LIMIT * 2) return { ok: false, reason: 'too-big' };
  if (trimmed.startsWith('{')) {
    try {
      return parseWidgetFile(JSON.parse(trimmed), reading);
    } catch {
      return { ok: false, reason: 'damaged' };
    }
  }
  const code = trimmed.replace(/\s+/g, '');
  const match = CODE.exec(code);
  if (!match) return { ok: false, reason: /^EW\d+\./.test(code) ? 'damaged' : 'not-a-widget' };
  const version = Number(match[1]);
  if (version > 2) return { ok: false, reason: 'too-new' };
  const given = fromBase64Url(match[2]!);
  if (!given || toBase64Url(given) !== match[2]) return { ok: false, reason: 'damaged' };
  const bytes = version === 2 ? inflate(given, UNPACKED_LIMIT) : given;
  if (!bytes || crc32(bytes).toString(36) !== match[3]) return { ok: false, reason: 'damaged' };
  try {
    return parseWidgetFile(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), reading);
  } catch {
    return { ok: false, reason: 'damaged' };
  }
}
