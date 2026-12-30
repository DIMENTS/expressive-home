import { TEMPLATE_KINDS, type TemplateKind } from '../../templates/types';
import type { SettingType } from '../settings';
import { permissionsOf, WIDGET_PERMISSIONS, type WidgetPermission } from '../permissions';
import {
  ASKS, fromWidgetCode, MAX_DEVICES, MAX_SETTINGS, parseWidgetFile, settingTypes, spanOf, WIDGET_FILE_LIMIT, widgetText,
  type ParsedWidget, type WidgetFile, type WidgetFile1, type WidgetFile2, type WidgetSettingFile,
} from '../widget-file';
import type { WidgetFrom } from '../widget-library';

// One widget in the making. It does not have to be right yet: whoever makes it is halfway most of the time, so what is held
// is the file as it was written, with whatever is in it. Nothing given is ever changed: a change is a new piece of work, and
// where nothing changes it is the same one.

export type WorkTab = 'html' | 'css' | 'js' | 'settings' | 'file';
type Raw = Record<string, unknown>;
export type RawWidget = Raw & { html: string; css: string; js: string };
/**
 * `key`: what it is kept under on this device. `broken`: the text of the whole file while that cannot be read; the parts stay
 * what they were. `ask`: nobody said yet who made it, and until then it is somebody else's. `aside`: what it had before it was
 * to draw tiles and cannot have as long as it does; that is not in its file, and not kept once it is closed.
 */
export interface Work { key: string; raw: RawWidget; broken: string | null; from: WidgetFrom; ask?: true; aside?: Aside }
interface Aside { permissions: unknown; settings: unknown; full: boolean }
/** What is said of the widget itself. */
export type AboutFields = Pick<WidgetFile2, 'id' | 'name' | 'description' | 'icon' | 'widgetVersion' | 'sizes'>;
type Choice = NonNullable<WidgetSettingFile['values']>[number];

const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const isRaw = (value: unknown): value is RawWidget => isRecord(value) && [value['html'], value['css'], value['js']].every((part) => typeof part === 'string');
const jsonOf = (text: string): unknown => { try { return JSON.parse(text) as unknown; } catch { return undefined; } };

const withRaw = (work: Work, raw: RawWidget): Work => (JSON.stringify(raw) === JSON.stringify(work.raw) ? work : { ...work, raw });

const KEY_LENGTH = 16;
/** From getRandomValues: randomUUID only exists on a secure origin. */
const newKey = (): string => [...crypto.getRandomValues(new Uint8Array(KEY_LENGTH))].map((byte) => (byte % 36).toString(36)).join('');

/** A name with a number behind it when it is there already. */
function freeName(name: string, taken: readonly unknown[]): string {
  let free = name;
  for (let n = 2; taken.includes(free); n += 1) free = `${name}-${n}`;
  return free;
}

// ----- where it begins, and whose it is -----

/** A new widget of this house: a copy of what it begins with, under a name that is not `taken`. */
export function newWork(starter: WidgetFile, taken: readonly string[], language: string): Work {
  const id = freeName(language === 'nl' ? 'mijn-widget' : 'my-widget', taken);
  return { key: newKey(), raw: { ...starter, id, widgetVersion: '1.0.0' }, broken: null, from: 'house' };
}

/** A version with its last number one higher. */
const higher = (version: string): string => (version === '' ? '1.0.0' : version.replace(/\d+(?!.*\d)/, (digits) => String(Number(digits) + 1).padStart(digits.length, '0')));

/** A widget of the library to go on with. Without a mark nobody knows who made it, and that has to be asked. */
export function openWork(widget: WidgetFile, mark: WidgetFrom | null): Work {
  return { key: newKey(), raw: { ...widget, widgetVersion: higher(widget.widgetVersion) }, broken: null, from: mark ?? 'other', ...(mark === null ? { ask: true } : {}) };
}

/** The answer to who made it, once. What is known to be of somebody else never becomes of this house. */
export function claimWork(work: Work, mine: boolean): Work {
  const { ask, ...rest } = work;
  return ask ? { ...rest, from: mine ? 'house' : 'other' } : work;
}

/** A widget file or a code from outside, also one that is not right yet; null when it is no widget this dashboard knows. */
export function readFile(text: string): Work | null {
  const parsed = fromWidgetCode(text, { draws: true });
  if (!parsed.ok && parsed.reason !== 'bad-field' && parsed.reason !== 'too-big') return null;
  // the text of a file can have more in it than a widget is made of
  const raw = text.length > WIDGET_FILE_LIMIT * 2 ? undefined : jsonOf(text) ?? (parsed.ok ? { ...parsed.widget } : undefined);
  return isRaw(raw) ? { key: newKey(), raw, broken: null, from: 'other' } : null;
}

// ----- the code and the whole file -----

export const setCode = (work: Work, part: 'html' | 'css' | 'js', text: string): Work => withRaw(work, { ...work.raw, [part]: text });

/** The whole file as text; one that cannot be read is held as it is until it can. */
export function setFile(work: Work, text: string): Work {
  const raw = jsonOf(text);
  if (!isRaw(raw)) return work.broken === text ? work : { ...work, broken: text };
  return withRaw(work.broken === null ? work : { ...work, broken: null }, raw);
}

const FIELDS = ['format', 'version', 'id', 'name', 'description', 'icon', 'widgetVersion', 'permissions', 'sizes', 'draws', 'settings', 'html', 'css', 'js', 'texts'];
const SETTING_FIELDS = ['id', 'type', 'title', 'default', 'min', 'max', 'values', 'device', 'kind', 'zone', 'file'];
/** A record with its fields in the order a file has them, and what is not known there after them. */
function ordered(value: unknown, fields: readonly string[]): unknown {
  if (!isRecord(value)) return value;
  return { ...Object.fromEntries(fields.filter((field) => Object.hasOwn(value, field)).map((field) => [field, value[field]])), ...value };
}

/** The whole file as text: as it was typed while it cannot be read. */
export function fileOf(work: Work): string {
  if (work.broken !== null) return work.broken;
  const { raw } = work;
  const settings = Array.isArray(raw['settings']) ? { settings: raw['settings'].map((setting) => ordered(setting, SETTING_FIELDS)) } : {};
  return `${JSON.stringify(ordered({ ...raw, ...settings }, FIELDS), null, 2)}\n`;
}

/** The widget it is now, or what is wrong with it: also when that is that the file cannot be read. */
export function parsedWork(work: Work): ParsedWidget {
  const raw = work.broken === null ? work.raw : jsonOf(work.broken);
  return raw === undefined ? { ok: false, reason: 'damaged' } : parseWidgetFile(raw, { draws: true });
}

// ----- what is said of it, and what it may do -----

/** A record with some fields changed; one that is given as undefined goes. */
const changed = (value: Raw, change: Raw): Raw => Object.fromEntries(Object.entries({ ...value, ...change }).filter(([, field]) => field !== undefined));

export const setAbout = (work: Work, change: Partial<AboutFields>): Work => withRaw(work, changed(work.raw, change) as RawWidget);

/** The permission another is of no use without. */
const NEEDS: Partial<Record<WidgetPermission, WidgetPermission>> = { control: 'devices', history: 'devices', 'storage-away': 'storage' };

/** Whether it has permissions at all: a file of the first version has none. */
const isSecond = (raw: Raw): boolean => raw['version'] === 2;

function withPermissions(raw: RawWidget, change: (has: Set<unknown>) => void): RawWidget {
  const was: unknown[] = Array.isArray(raw['permissions']) ? raw['permissions'] : [];
  const has = new Set(was);
  change(has);
  if (has.size === was.length && was.every((one) => has.has(one))) return raw;
  return { ...raw, permissions: [...WIDGET_PERMISSIONS.filter((one) => has.delete(one)), ...has] };
}

/** Lets it do something or not any more, together with what that needs or what is of no use without it. */
export function setPermission(work: Work, permission: WidgetPermission, on: boolean): Work {
  if (!isSecond(work.raw)) return work;
  return withRaw(work, withPermissions(work.raw, (has) => {
    if (on) for (const one of [permission, NEEDS[permission]]) { if (one) has.add(one); }
    else for (const one of WIDGET_PERMISSIONS) { if (one === permission || NEEDS[one] === permission) has.delete(one); }
  }));
}

/** Has it draw the tiles of these kinds, or none. What a widget that does so cannot have comes back with the last kind that goes. */
export function setDraws(work: Work, kinds: readonly TemplateKind[]): Work {
  const { raw, aside, ...rest } = work;
  if (!isSecond(raw)) return work;
  const next = TEMPLATE_KINDS.filter((kind) => kinds.includes(kind));
  const { draws, ...others } = raw;
  const sizes = isRecord(raw['sizes']) ? raw['sizes'] : null;
  if (next.length === 0) {
    if (draws === undefined) return work;
    if (!aside) return { ...rest, raw: others as RawWidget };
    const { permissions, settings, full } = aside;
    return { ...rest, raw: { ...others, permissions, settings, ...(full && sizes ? { sizes: { ...sizes, full } } : {}) } as RawWidget };
  }
  if (draws !== undefined) return withRaw(work, { ...raw, draws: { ...(isRecord(draws) ? draws : {}), kinds: next } });
  return {
    ...rest, aside: { permissions: raw['permissions'] ?? [], settings: raw['settings'] ?? [], full: sizes?.['full'] === true },
    raw: { ...raw, permissions: [], settings: [], draws: { kinds: next }, ...(sizes?.['full'] === true ? { sizes: { ...sizes, full: false } } : {}) },
  };
}

/** The same widget in a file of version 2: with the permissions and the sizes it always had, now named. */
export function toFormat2(work: Work): Work {
  const { raw } = work;
  if (raw['version'] !== 1) return work;
  const sizes: unknown[] = Array.isArray(raw['sizes']) ? raw['sizes'].filter((size) => size === 'single' || size === 'wide') : [];
  // only its settings and its sizes are looked at, and those are right as far as it goes
  const first = { version: 1, settings: settingsIn(raw).filter(isRecord), sizes: sizes.length > 0 ? sizes : ['single', 'wide'] } as unknown as WidgetFile1;
  return withRaw(work, { ...raw, version: 2, permissions: WIDGET_PERMISSIONS.filter((one) => permissionsOf(first).has(one)), sizes: spanOf(first) });
}

// ----- what its user can choose -----

const settingsIn = (raw: Raw): unknown[] => (Array.isArray(raw['settings']) ? raw['settings'] : []);
const typeOf = (setting: unknown): unknown => (isRecord(setting) ? setting['type'] : undefined);

/** What a setting of a kind has to have to be right, besides its name and its title. */
function startOf(type: SettingType, before: readonly unknown[]): Raw {
  switch (type) {
    case 'dropdown': return { values: [{ id: 'one', title: { en: 'One' } }] };
    case 'devices': return { max: MAX_DEVICES };
    case 'asset': return { file: 'image' };
    case 'capability': {
      const device = before.filter((setting): setting is Raw => typeOf(setting) === 'device').at(-1)?.['id'];
      return device === undefined ? {} : { device };
    }
    default: return {};
  }
}

/** The settings in the place of those it had, with the permission a new kind of setting needs. */
function withSettings(work: Work, settings: unknown[], type?: SettingType): Work {
  const asks = type === undefined ? undefined : ASKS[type];
  const raw = { ...work.raw, settings };
  return withRaw(work, asks && isSecond(raw) ? withPermissions(raw, (has) => { has.add(asks); }) : raw);
}

/** Whether a kind of setting can come in: a file has only the kinds of its version, room for some, and one store. */
const fits = (raw: Raw, settings: readonly unknown[], type: SettingType): boolean =>
  settingTypes(isSecond(raw) ? 2 : 1).includes(type) && settings.length < MAX_SETTINGS && !(type === 'store' && settings.some((setting) => typeOf(setting) === 'store'));

/** A setting more, that is right as it is: its title is its name until somebody gives it a better one. */
export function addSetting(work: Work, type: SettingType): Work {
  const settings = settingsIn(work.raw);
  if (!fits(work.raw, settings, type)) return work;
  const id = freeName(type, settings.map((setting) => (isRecord(setting) ? setting['id'] : undefined)));
  const title = { en: `${id.charAt(0).toUpperCase()}${id.slice(1).replace('-', ' ')}` };
  return withSettings(work, [...settings, { id, type, title, ...startOf(type, settings) }], type);
}

/** Changes a setting, or takes it out with null. One that becomes of another kind keeps its name and its title. */
export function setSetting(work: Work, index: number, change: Partial<WidgetSettingFile> | null): Work {
  const settings = settingsIn(work.raw);
  if (!(index in settings)) return work;
  if (change === null) return withSettings(work, settings.filter((_, at) => at !== index));
  const was = isRecord(settings[index]) ? settings[index] : {};
  const { type } = change;
  const turns = type !== undefined && type !== was['type'];
  if (turns && !fits(work.raw, settings.filter((_, at) => at !== index), type)) return work;
  const kept = turns ? Object.fromEntries(Object.entries(was).filter(([field]) => ['id', 'title'].includes(field) || !SETTING_FIELDS.includes(field))) : was;
  const next = changed(kept, { ...(turns ? { type, ...startOf(type, settings.slice(0, index)) } : {}), ...change, ...(turns && type === 'store' ? { id: 'store' } : {}) });
  return withSettings(work, settings.map((setting, at) => (at === index ? next : setting)), turns ? type : undefined);
}

/** Moves a setting one place up or down. */
export function moveSetting(work: Work, index: number, by: -1 | 1): Work {
  const settings = [...settingsIn(work.raw)];
  if (!(index in settings) || !(index + by in settings)) return work;
  [settings[index], settings[index + by]] = [settings[index + by], settings[index]];
  return withSettings(work, settings);
}

/** The choices of a setting as lines of `word = title`, in one language. */
export const choiceLines = (values: readonly Choice[], language: string): string => values.map(({ id, title }) => `${id} = ${widgetText(title, language)}`).join('\n');

/**
 * The choices back from their lines. `was`: those before, as the title in the other language is not in the lines; one that is
 * not there any more goes on under another word, when that has its title.
 */
export function choicesFrom(lines: string, language: 'en' | 'nl', was: readonly Choice[]): Choice[] {
  const now = lines.split('\n').flatMap((line): { id: string; title: string }[] => {
    const [word = '', ...rest] = line.split('=');
    const id = word.trim();
    return id === '' ? [] : [{ id, title: rest.join('=').trim() || id }];
  });
  const gone = was.filter((one) => !now.some(({ id }) => id === one.id));
  return now.map(({ id, title }) => {
    const before = (was.find((one) => one.id === id) ?? gone.find((one) => widgetText(one.title, language) === title))?.title ?? {};
    return { id, title: widgetText(before, language) === title ? before : { ...before, [language]: title } };
  });
}
