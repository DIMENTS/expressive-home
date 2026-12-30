import type { FileSource } from '../files/source';
import type { FileKind, SeenFile } from '../files/types';
import { templateAssets } from '../templates/assets';
import { propsOf } from '../templates/block-rules';
import { canBe, readTemplate, writeTemplate, type ReadTemplate } from '../templates/check';
import { WIDGET_USE, isStarterId } from '../templates/ids';
import { offsetsOf, type MarkupNode, type MarkupProp } from '../templates/markup';
import { TEMPLATE_KINDS, type ForKind, type TemplateKinds, type TemplatesDoc } from '../templates/types';
import { parseValueText, tagsOf, tokensOf, type Place } from '../value-text/parse';
import { liveSlots, readLive, type LiveTheme } from './live-file';
import type { ThemeFile } from './look';
import { PACK_LIMITS, codeIcons, packApp, packCrc, packFormat, packText, writtenPack, type PackFile, type PackTemplate, type StylePack } from './package-file';
import { idFor, isOfApp } from './package-ids';
import { houseNamesIn, type FoundName, type HouseNames } from './pack-words';
import { toPackCode } from './share-code';
import { themeAssets, withoutAssets } from './theme-assets';
import { hasCss, written } from './theme-file';

// What goes along when somebody shares a theme: its parts, each to be left out, and the package of those that were chosen.
// Only what the maker typed goes along: never a device, what fills a place, or anything else that a house keeps with it.

export interface OutSource {
  theme: ThemeFile;
  /** What follows something in this theme. */
  live?: LiveTheme;
  /** The library of the house, with what this theme chose of it. */
  templates: Pick<TemplatesDoc, 'items' | 'themes'>;
  /** The ids of the templates of single tiles, when those go along too. */
  tiles?: readonly string[];
  files: Pick<FileSource, 'view' | 'bytes'>;
  names: HouseNames;
}

/** A name of this house in what goes along: in a comment of a template, in a text, or in the name of a `file`, or of a theme or its maker. */
export interface FoundAt extends FoundName { where: 'comment' | 'text' | 'file'; file?: string }

/** One part of what goes along. The places in `found` are those in `text`, or in `name` where there is no text; of the name of a theme or its maker those in that. */
export interface OutPart {
  id: string;
  kind: 'look' | 'live' | 'template' | 'icons' | 'font' | 'photo';
  /** Of the files and the places in it the names, with a comma between them. */
  name: string;
  /** Of its text, or of the contents of its files. */
  bytes: number;
  /** The text of a template, or the CSS of a theme. */
  text?: string;
  for?: string[];
  /** The devices it asks for, as it calls them itself. */
  slots?: string[];
  /** The files it names; of a part that is files itself, those. */
  files?: string[];
  found: FoundAt[];
  /** Whether it is chosen until somebody says otherwise. */
  on: boolean;
  /** Whether it can go along in a code. */
  code: boolean;
}

/** `over`: how large it is and may be, when nobody could take it in. */
export interface OutPack { pack: StylePack; left: OutPart[]; bytes: number; over: { bytes: number; limit: number } | null }

const LOOK = 'look';
const LIVE = 'live';
const ICONS = 'icons';
const OUT_KINDS: readonly ForKind[] = [...TEMPLATE_KINDS, 'any'];

const sizeOf = (text: string): number => new TextEncoder().encode(text).length;
const sum = (sizes: readonly number[]): number => sizes.reduce((all, size) => all + size, 0);

// ----- the templates -----

/** The templates that go along under the id they have outside, and what the theme chose for each kind; never a widget. */
function templatesOf({ theme, templates, tiles = [] }: OutSource): { items: PackTemplate[]; kinds: TemplateKinds } {
  const chosen = Object.hasOwn(templates.themes, theme.id) ? templates.themes[theme.id]!.kinds : {};
  const items = new Map<string, string>();
  /** What a template is called outside; null when it does not go along at all. */
  const take = (id: string): string | null => {
    if (id.startsWith(WIDGET_USE)) return null;
    const text = templates.items.find((item) => item.id === id)?.text;
    // one that every house has goes along by its name alone
    if (isStarterId(id) && (text === undefined || isOfApp(id, text))) return id;
    if (text === undefined) return null;
    const out = isStarterId(id) ? idFor(theme.id, id) : id;
    items.set(out, text);
    return out;
  };
  const kinds: TemplateKinds = {};
  for (const kind of OUT_KINDS) {
    const use = chosen[kind];
    const out = use ? take(use) : use;
    if (out !== undefined && out !== null) kinds[kind] = out;
  }
  tiles.forEach(take);
  return { items: [...items].map(([id, text]) => ({ id, text })), kinds };
}

// ----- names of the house -----

interface Said extends Place { where: 'comment' | 'text' }

/** What stands between quotation marks in a condition or a value. */
const quotedIn = (text: string): Place[] => tokensOf(text, 0).flatMap(({ kind, at }) => (kind === 'quoted' ? [at] : []));

/** What a text with values says itself: what stands around the values, and between quotation marks in them. */
function saidIn(text: string, from: number): Said[] {
  const said: Said[] = [];
  let at = 0;
  for (const tag of tagsOf(text)) {
    said.push({ where: 'text', from: from + at, to: from + tag.from });
    const begin = from + tag.from;
    said.push(...quotedIn(text.slice(tag.from, tag.to)).map((place): Said => ({ where: 'text', from: begin + place.from, to: begin + place.to })));
    at = tag.to;
  }
  return [...said, { where: 'text', from: from + at, to: from + text.length }];
}

/** Where a template holds words of its maker; the names of its tags and of values, and what they choose from, are words of the app. */
function wordsOf(text: string, { markup }: ReadTemplate): Said[] {
  if (markup.problems.length > 0) {
    const comments = [...text.matchAll(/<!--[^]*?(?:-->|$)/g)].map(({ 0: whole, index }): Said => ({ where: 'comment', from: index, to: index + whole.length }));
    return [...comments, { where: 'text', from: 0, to: text.length }];
  }
  const inNode = (node: MarkupNode, css: boolean): Said[] => {
    if (node.type === 'comment') return [{ where: 'comment', ...node.at }];
    // in a text with a mistake in it nobody can say which words are of the app
    if (node.type === 'text') return css || !parseValueText(node.text).ok ? [{ where: 'text', ...node.at }] : saidIn(text.slice(node.at.from, node.at.to), node.at.from);
    const rules = propsOf(node.tag) ?? {};
    const ownIn = (prop: MarkupProp): Place[] => {
      const rule = rules[prop.name];
      // what is none of the words it can be is of the maker as well
      if (!rule || ['words', 'part', 'file'].includes(rule.is) || !canBe(rule, prop.value)) return [prop.valueAt];
      if (rule.is !== 'condition') return [];
      const offsets = offsetsOf(text, prop);
      return quotedIn(prop.value).map(({ from, to }) => ({ from: offsets[from]!, to: offsets[to] ?? prop.valueAt.to }));
    };
    const own = node.props.flatMap(ownIn).map((place): Said => ({ where: 'text', ...place }));
    return [...own, ...node.children.flatMap((child) => inNode(child, node.tag === 'css'))];
  };
  return [...markup.before, ...(markup.root ? [markup.root] : []), ...markup.after].flatMap((node) => inNode(node, false));
}

const inName = (file: string, names: HouseNames): FoundAt[] => houseNamesIn(file, names).map((found) => ({ ...found, where: 'file', file }));
const inText = (text: string, names: HouseNames): FoundAt[] => houseNamesIn(text, names).map((found) => ({ ...found, where: 'text' }));

// ----- the parts -----

type FilesPart = 'icons' | 'font' | 'photo';
type Lookup = (name: string) => SeenFile | undefined;
/** The files by the names they are asked for with, one of before as well; what cannot be read is not there. */
const lookupOf = ({ files }: OutSource): Lookup => {
  const list = files.view().files.filter(({ lost }) => !lost);
  return (name) => list.find((file) => file.name === name || file.aliases.includes(name));
};

/** Files as one part: the icons together, every other one by itself. */
function filePart(id: string, kind: FilesPart, list: readonly { name: string; bytes: number }[], names: HouseNames): OutPart {
  const files = list.map(({ name }) => name);
  let at = 0;
  const found = files.flatMap((file) => {
    const here = inName(file, names).map((one) => ({ ...one, from: at + one.from, to: at + one.to }));
    at += file.length + 2;
    return here;
  });
  return { id, kind, name: files.join(', '), bytes: sum(list.map(({ bytes }) => bytes)), files, found, on: kind !== 'photo', code: kind === 'icons' };
}

function lookPart(theme: ThemeFile, names: HouseNames): OutPart {
  const css = hasCss(theme) ? theme.css.text : null;
  const files = themeAssets(theme);
  return {
    id: LOOK, kind: 'look', name: theme.name, bytes: css === null ? 0 : sizeOf(css), ...(css === null ? {} : { text: css }), ...(files.length > 0 ? { files } : {}),
    found: [...inName(theme.name, names), ...inName(theme.maker, names), ...(css === null ? [] : inText(css, names))], on: true, code: true,
  };
}

function livePart(live: LiveTheme, names: HouseNames): OutPart {
  const slots = liveSlots(live).map(({ name }) => name);
  const name = slots.join(', ');
  return { id: LIVE, kind: 'live', name, bytes: sizeOf(JSON.stringify(live)), ...(slots.length > 0 ? { slots } : {}), found: inText(name, names), on: true, code: true };
}

function templatePart({ id, text: typed }: PackTemplate, names: HouseNames, comments: boolean): OutPart {
  const typedRead = readTemplate(typed);
  const text = comments ? typed : writeTemplate(typedRead, { comments: false });
  const read = comments ? typedRead : readTemplate(text);
  const { name = '', kinds = [], slots = [] } = read.template ?? read.draft ?? {};
  const files = templateAssets(text);
  const said = wordsOf(text, read);
  const found = houseNamesIn(text, names).flatMap((one): FoundAt[] => {
    const place = said.find(({ from, to }) => one.from >= from && one.to <= to);
    return place ? [{ ...one, where: place.where }] : [];
  });
  return {
    id, kind: 'template', name, bytes: sizeOf(text), text, for: [...kinds], ...(slots.length > 0 ? { slots: slots.map(({ label, name: slot }) => label || slot) } : {}),
    ...(files.length > 0 ? { files } : {}), found, on: true, code: true,
  };
}

const PARTS_OF_FILES: readonly { kind: FileKind; part: FilesPart }[] = [{ kind: 'icon', part: 'icons' }, { kind: 'font', part: 'font' }, { kind: 'photo', part: 'photo' }];
const isOfFiles = (kind: OutPart['kind']): boolean => PARTS_OF_FILES.some(({ part }) => part === kind);

/**
 * What can go along with a theme, in the order it is shown: how it looks, what is live, the templates, the icons together,
 * and every letter and photo. A theme with nothing else has one part. `comments: false`: as it goes without the comments
 * in the templates.
 */
export function partsOf(source: OutSource, { comments = true }: { comments?: boolean } = {}): OutPart[] {
  const { theme, names } = source;
  const live = readLive(source.live);
  const own = [lookPart(theme, names), ...(live ? [livePart(live, names)] : []), ...templatesOf(source).items.map((item) => templatePart(item, names, comments))];
  const lookup = lookupOf(source);
  const named = [...new Set(own.flatMap(({ files = [] }) => files))].flatMap((name) => {
    const file = lookup(name);
    return file ? [{ name, kind: file.kind, bytes: file.bytes }] : [];
  });
  const files = PARTS_OF_FILES.flatMap(({ kind, part }) => {
    const list = named.filter((file) => file.kind === kind);
    if (part !== 'icons') return list.map((file) => filePart(`file:${file.name}`, part, [file], names));
    return list.length > 0 ? [{ ...filePart(ICONS, part, list, names), code: list.some(({ bytes }) => bytes <= PACK_LIMITS.codeIcon) }] : [];
  });
  return [...own, ...files];
}

// ----- the package -----

/** A theme of which only the name goes along: it starts from the same base, and says nothing of how it looks. */
const nameOnly = ({ id, name, maker, base }: ThemeFile): ThemeFile => written({ format: 1, id, name, maker, base, seed: null, userSeed: true, knobs: {}, app: '1.1.0' });

/** How large something is that nobody could take in, and how large it may be; null when it is not. */
function overOf(pack: StylePack, length: number, as: 'code' | 'file'): OutPack['over'] {
  const text = sizeOf(JSON.stringify(writtenPack(pack, 'none')));
  const held = sum([...pack.bytes.values()].map((bytes) => bytes.length));
  const [bytes, limit] = as === 'code' && length > PACK_LIMITS.codeLength ? [length, PACK_LIMITS.codeLength] : held > PACK_LIMITS.whole ? [held, PACK_LIMITS.whole] : [text, PACK_LIMITS.bytes];
  return bytes > limit ? { bytes, limit } : null;
}

/**
 * The package of the parts that were ticked, as a code or as a file. A file that was not ticked is still said, with its size
 * and its check number, for a house can have it. `left`: what does not go along though it could be thought to: what a code
 * cannot hold, a template too many, and a file that cannot be read now. `bytes`: how large the file is, or how many letters the code has.
 */
export async function packOf(source: OutSource, ticked: ReadonlySet<string>, { as, comments }: { as: 'code' | 'file'; comments: boolean }): Promise<OutPack> {
  const parts = partsOf(source, { comments });
  const chosen = parts.filter(({ kind, id }) => kind === 'template' && ticked.has(id));
  const fits = chosen.filter(({ bytes }) => bytes <= PACK_LIMITS.templateBytes).slice(0, PACK_LIMITS.templates);
  const items = fits.map(({ id, text }): PackTemplate => ({ id, text: text! }));
  const kinds = Object.fromEntries(Object.entries(templatesOf(source).kinds).filter(([, use]) => use === false || isStarterId(use) || items.some(({ id }) => id === use))) as TemplateKinds;
  const live = ticked.has(LIVE) ? readLive(source.live) : undefined;
  const look = ticked.has(LOOK) ? written(source.theme) : nameOnly(source.theme);

  const lookup = lookupOf(source);
  const files: PackFile[] = [];
  const read = new Map<string, Uint8Array>();
  const named = new Set([...themeAssets(look), ...items.flatMap(({ text }) => templateAssets(text))]);
  for (const name of named) {
    const file = lookup(name);
    const bytes = file ? await source.files.bytes(file.id, 'whole') : null;
    if (bytes === null) continue;
    files.push({ name, kind: file!.kind, type: file!.type, bytes: bytes.length, crc: packCrc(bytes) });
    read.set(name, bytes);
  }

  const ofFiles = parts.filter(({ kind }) => isOfFiles(kind));
  const chosenFiles = new Set(ofFiles.filter(({ id }) => ticked.has(id)).flatMap(({ files: own }) => own!));
  const inCode = codeIcons(files);
  const contents = new Map([...read].filter(([name]) => chosenFiles.has(name) && (as === 'file' || inCode.has(name))));
  const left = [...chosen.filter((part) => !fits.includes(part)), ...ofFiles.flatMap((part) => {
    // a photo or a letter cannot be ticked for a code, and is said to stay behind all the same
    const wanted = ticked.has(part.id) || (as === 'code' && part.kind !== 'icons');
    const list = part.files!.filter((name) => wanted && named.has(name) && !contents.has(name)).map((name) => ({ name, bytes: lookup(name)!.bytes }));
    return list.length > 0 ? [{ ...filePart(part.id, part.kind as FilesPart, list, source.names), code: part.code }] : [];
  })];

  const templates = items.length + Object.keys(kinds).length > 0 ? { items, kinds } : undefined;
  const more = { ...(live ? { live } : {}), ...(templates ? { templates } : {}), files, bytes: contents };
  // a theme that has nothing with it goes out as it always did: without the values that name a file that is not here
  const alone = !live && !templates && files.length === 0;
  const plain: StylePack = { theme: alone ? withoutAssets(look) : look, ...more };
  const pack: StylePack = packFormat(plain) === 3 ? { ...plain, theme: { ...plain.theme, app: packApp(plain) } } : plain;
  const bytes = as === 'code' ? toPackCode(pack).length : sizeOf(packText(pack));
  return { pack, left, bytes, over: overOf(pack, bytes, as) };
}
