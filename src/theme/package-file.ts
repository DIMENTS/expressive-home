import { isKind, isType } from '../files';
import { FILE_LIMITS, INCOMING_LIMITS } from '../files/limits';
import { isFileName } from '../files/names';
import type { FileKind, FileType } from '../files/types';
import { isStarterId, isTemplateId } from '../templates/ids';
import { TEMPLATE_KINDS, TEMPLATE_LIMITS, type ForKind, type TemplateKinds } from '../templates/types';
import { crc32, fromBase64, toBase64 } from './bytes';
import { liveCount, readLive, type LiveTheme } from './live-file';
import { VALUE_LAYERS, type ThemeFile } from './look';
import { themeAssets } from './theme-assets';
import { LIMITS_LOOKS, isKnob, isThemeValue, minimumApp, parseThemeFile, written, type MinimumApp, type ParsedTheme } from './theme-file';

// A theme with all that belongs to it, as it goes from one house to another: what follows something in it, the templates
// it draws with, and the files it names. It is a thing of its own: what a house keeps is the theme in it, always one that
// every version reads, and the rest apart. Everything here comes from somebody else and is checked part by part.

/**
 * `bytes`: of all of it but the contents of the files; `whole`: of those together; `codeIcon` and `codeIcons`: of what goes
 * along in a code; `codeLength` and `unpacked`: of such a code and of what comes out of it; `fileLength`: of the text of a file.
 */
export const PACK_LIMITS = {
  bytes: 256 * 1024, whole: INCOMING_LIMITS.bytes, templates: 20, templateBytes: TEMPLATE_LIMITS.textBytes, files: INCOMING_LIMITS.files,
  codeIcon: 8 * 1024, codeIcons: 32 * 1024, codeLength: 262_144, unpacked: 1024 * 1024, fileLength: 12 * 1024 * 1024,
} as const;

export interface PackTemplate { id: string; text: string }
/** One file that the package names; `crc` is the CRC-32 of its contents, in eight characters hex. */
export interface PackFile { name: string; kind: FileKind; type: FileType; bytes: number; crc: string }
export interface StylePack {
  /** As a house keeps it. */
  theme: ThemeFile;
  live?: LiveTheme;
  templates?: { items: PackTemplate[]; kinds: TemplateKinds };
  files: PackFile[];
  /** What came along of the files, by name: a file without contents is one the house has, or has to do without. */
  bytes: ReadonlyMap<string, Uint8Array>;
}
export type ParsedPack = { ok: true; pack: StylePack; dropped: string[] } | { ok: false; reason: 'not-a-theme' | 'too-new' | 'too-big' };

const PACK_FORMAT = 3;
const TEMPLATES_VERSION = 1;
const CRC = /^[0-9a-f]{8}$/;
const THEME_KEYS: readonly string[] = ['format', 'id', 'name', 'maker', 'base', 'seed', 'userSeed', 'knobs', 'app', 'values', 'css'] satisfies (keyof ThemeFile)[];
const FOR_KINDS: readonly string[] = [...TEMPLATE_KINDS, 'any'] satisfies ForKind[];

type Obj = Record<string, unknown>;
type Refused = ParsedPack & { ok: false };
const isRecord = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const sizeOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;
/** The check number of the contents of a file, as a package writes it. */
export const packCrc = (bytes: Uint8Array): string => crc32(bytes).toString(16).padStart(8, '0');
/** How many bytes a text of base64 holds. */
const heldBy = (text: string): number => Math.floor((text.length * 3) / 4) - (/=*$/.exec(text.slice(-2))![0].length);

/** Names every field of something that is not one of these. */
function others(raw: Obj, known: readonly string[], at: string, dropped: string[]): void {
  dropped.push(...Object.keys(raw).filter((key) => !known.includes(key)).map((key) => `${at}.${key}`));
}

/** What a kind can be drawn with: a template that came along, one that every house has, or the plain tile. */
const isUse = (kind: string, use: unknown, came: (id: string) => boolean): boolean => FOR_KINDS.includes(kind) && (use === false || (isTemplateId(use) && (isStarterId(use) || came(use))));

/** The templates, each only by its size: what one says is for the reader of templates. One of the app itself is never replaced by another. */
function readTemplates(raw: unknown, dropped: string[]): StylePack['templates'] | 'too-new' {
  if (raw === undefined) return undefined;
  const version = isRecord(raw) ? raw['version'] : undefined;
  if (!isRecord(raw) || !Number.isInteger(version) || (version as number) < 1) {
    dropped.push('templates');
    return undefined;
  }
  if (version !== TEMPLATES_VERSION) return 'too-new';
  others(raw, ['version', 'items', 'kinds'], 'templates', dropped);
  const { items: list = [], kinds: chosen = {} } = raw;
  if (!Array.isArray(list)) dropped.push('templates.items');
  if (!isRecord(chosen)) dropped.push('templates.kinds');
  const items: PackTemplate[] = [];
  (Array.isArray(list) ? list as unknown[] : []).forEach((item, i) => {
    const { id, text } = isRecord(item) ? item : {};
    const at = `templates.items.${typeof id === 'string' ? id : i}`;
    const fits = isTemplateId(id) && !isStarterId(id) && typeof text === 'string' && new TextEncoder().encode(text).length <= PACK_LIMITS.templateBytes;
    if (!fits || items.length >= PACK_LIMITS.templates || items.some((other) => other.id === id)) { dropped.push(at); return; }
    items.push({ id, text });
    others(item as Obj, ['id', 'text'], at, dropped);
  });
  const kinds = Object.fromEntries(Object.entries(isRecord(chosen) ? chosen : {}).filter(([kind, use]) => {
    const good = isUse(kind, use, (id) => items.some((item) => item.id === id));
    if (!good) dropped.push(`templates.kinds.${kind}`);
    return good;
  })) as TemplateKinds;
  return items.length + Object.keys(kinds).length > 0 ? { items, kinds } : undefined;
}

/** The lines of the files, and what came along of them; what does not fit its line falls away, and the line stays. */
function readFiles(raw: unknown, embedded: unknown, dropped: string[]): Pick<StylePack, 'files' | 'bytes'> | 'too-big' {
  const list: unknown[] = Array.isArray(raw) ? raw : [];
  if (raw !== undefined && !Array.isArray(raw)) dropped.push('files');
  if (list.length > PACK_LIMITS.files) return 'too-big';
  const files = new Map<string, PackFile>();
  for (const [i, line] of list.entries()) {
    const { name, kind, type, bytes, crc } = isRecord(line) ? line : {};
    const at = `files.${isFileName(name) ? name : i}`;
    const fits = isFileName(name) && isKind(kind) && isType(kind, type) && Number.isSafeInteger(bytes) && (bytes as number) > 0 && typeof crc === 'string' && CRC.test(crc);
    if (!fits || files.has(name)) { dropped.push(at); continue; }
    if ((bytes as number) > FILE_LIMITS[kind]) return 'too-big';
    files.set(name, { name, kind, type, bytes: bytes as number, crc });
    others(line as Obj, ['name', 'kind', 'type', 'bytes', 'crc'], at, dropped);
  }
  if (embedded !== undefined && !isRecord(embedded)) dropped.push('embedded');
  const contents = Object.entries(isRecord(embedded) ? embedded : {});
  if (contents.reduce((sum, [, text]) => sum + (typeof text === 'string' ? heldBy(text) : 0), 0) > PACK_LIMITS.whole) return 'too-big';
  const kept = new Map<string, Uint8Array>();
  for (const [name, text] of contents) {
    const line = files.get(name);
    const bytes = line && typeof text === 'string' && heldBy(text) === line.bytes ? fromBase64(text) : null;
    if (bytes && bytes.length === line!.bytes && packCrc(bytes) === line!.crc) kept.set(name, bytes);
    else dropped.push(`embedded.${name}`);
  }
  return { files: [...files.values()], bytes: kept };
}

const refused = (reason: Refused['reason']): Refused => ({ ok: false, reason });
/** A theme that was read, as a package with nothing else. */
export const onlyTheme = (parsed: ParsedTheme): ParsedPack => (parsed.ok ? { ok: true, pack: { theme: parsed.file, files: [], bytes: new Map() }, dropped: parsed.dropped } : parsed);

/** A theme or a whole package from outside: what is right of it, and what fell away by name. Never throws. */
export function parsePack(raw: unknown): ParsedPack {
  try {
    if (!isRecord(raw) || raw['format'] !== PACK_FORMAT) return onlyTheme(parseThemeFile(raw));
    const { live: follows, templates: own, files: lines, embedded, ...rest } = raw;
    if (sizeOf({ ...raw, embedded: undefined }) > PACK_LIMITS.bytes) return refused('too-big');
    const theme = parseThemeFile({ ...rest, format: 2 });
    if (!theme.ok) return theme;
    const { dropped } = theme;
    const live = readLive(follows, dropped);
    const templates = readTemplates(own, dropped);
    if (templates === 'too-new') return refused('too-new');
    const files = readFiles(lines, embedded, dropped);
    if (files === 'too-big') return refused('too-big');
    return { ok: true, pack: { theme: written(theme.file), ...(live ? { live } : {}), ...(templates ? { templates } : {}), ...files }, dropped };
  } catch {
    return refused('not-a-theme');
  }
}

const hasTemplates = ({ templates }: StylePack): boolean => templates !== undefined && templates.items.length + Object.keys(templates.kinds).length > 0;

/** The format a package is written in: that of its theme, unless there is something with it that only a package holds. */
export function packFormat(pack: StylePack): 1 | 2 | 3 {
  if (pack.files.length > 0 || hasTemplates(pack) || liveCount(pack.live) > 0 || themeAssets(pack.theme).length > 0) return PACK_FORMAT;
  return written(pack.theme).format;
}

/** The oldest version of the app that shows all of it. */
export const packApp = (pack: StylePack): MinimumApp => (packFormat(pack) === PACK_FORMAT ? '1.9.0' : minimumApp(pack.theme));

/** The icons that go along in a code, in the order of their lines: none that is too large, and no more than fit together. */
export function codeIcons(files: readonly PackFile[]): Set<string> {
  let room: number = PACK_LIMITS.codeIcons;
  return new Set(files.filter(({ kind, bytes }) => {
    const fits = kind === 'icon' && bytes <= PACK_LIMITS.codeIcon && bytes <= room;
    if (fits) room -= bytes;
    return fits;
  }).map(({ name }) => name));
}

const only = (raw: Obj, keep: (key: string, value: unknown) => boolean): Obj => Object.fromEntries(Object.entries(raw).filter(([key, value]) => keep(key, value)));
/** The parts of a theme that hold more than one thing, each with only what it knows. */
const INSIDE: Readonly<Record<string, (part: Obj) => Obj>> = {
  knobs: (knobs) => only(knobs, isKnob),
  values: (values) => Object.fromEntries(Object.entries(values).flatMap(([layer, own]) => ((VALUE_LAYERS as readonly string[]).includes(layer) && isRecord(own) ? [[layer, only(own, isThemeValue)]] : []))),
  css: (css) => only(css, (key) => key === 'version' || key === 'text'),
};

/** A theme without anything that is none of a theme, on whatever level it was put in. */
const themeOnly = (theme: ThemeFile): ThemeFile => Object.fromEntries(Object.entries(theme).flatMap(([key, part]: [string, unknown]) =>
  (THEME_KEYS.includes(key) ? [[key, isRecord(part) && Object.hasOwn(INSIDE, key) ? INSIDE[key]!(part) : part]] : []))) as unknown as ThemeFile;

/**
 * A package as it is written, field by field, so that nothing of a house goes along with it: a theme alone exactly as it
 * always was. `embed`: of which files the contents go along.
 */
export function writtenPack(pack: StylePack, embed: 'none' | 'icons' | 'all'): Obj {
  const theme = themeOnly(pack.theme);
  if (packFormat({ ...pack, theme }) !== PACK_FORMAT) return { ...written(theme) };
  const { templates, files, bytes } = pack;
  const live = readLive(pack.live);
  const icons = embed === 'icons' ? codeIcons(files) : null;
  const contents = embed === 'none' ? [] : files.flatMap(({ name }) => {
    const held = icons === null || icons.has(name) ? bytes.get(name) : undefined;
    return held ? [[name, toBase64(held)]] : [];
  });
  return {
    ...written(theme),
    format: PACK_FORMAT,
    ...(live ? { live } : {}),
    ...(templates && hasTemplates(pack) ? {
      templates: {
        version: TEMPLATES_VERSION,
        items: templates.items.map(({ id, text }) => ({ id, text })),
        kinds: Object.fromEntries(Object.entries(templates.kinds).filter(([kind, use]) => isUse(kind, use, () => true))),
      },
    } : {}),
    ...(files.length > 0 ? { files: files.map(({ name, kind, type, bytes: size, crc }) => ({ name, kind, type, bytes: size, crc })) } : {}),
    ...(contents.length > 0 ? { embedded: Object.fromEntries(contents) as Obj } : {}),
  };
}

/** A package as the text of a file, with the contents of all its files. */
export const packText = (pack: StylePack): string => `${JSON.stringify(writtenPack(pack, 'all'), null, 2)}\n`;

/** The text of a file back into a package. */
export function fromPackText(text: string): ParsedPack {
  if (text.length > PACK_LIMITS.fileLength) return refused('too-big');
  try {
    const raw: unknown = JSON.parse(text);
    // a theme alone has the room it always had; how large one of a later format may be only a later version knows
    if (text.length > LIMITS_LOOKS.fileBytes * 2 && !(isRecord(raw) && Number.isInteger(raw['format']) && (raw['format'] as number) >= PACK_FORMAT)) return refused('too-big');
    return parsePack(raw);
  } catch {
    return refused('not-a-theme');
  }
}
