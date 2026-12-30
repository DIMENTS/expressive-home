import { ALARMS } from '../files/no-tile';
import { createTranslate, type Language } from '../i18n';
import { picturesIn } from '../templates/assets';
import { readTemplate, type ReadTemplate } from '../templates/check';
import { TEMPLATE_CSS_VERSION, partsOf, templateCss } from '../templates/css';
import { fixedTexts } from '../templates/fixed-texts';
import { isStarterId, newTemplateId } from '../templates/ids';
import { cannotMeasure, hardToRead } from '../templates/legible';
import { beginsAsTemplate, freeTemplateName } from '../templates/library';
import { starterText } from '../templates/starters';
import { TEMPLATE_LIMITS, type TemplateKinds, type TemplateSlot } from '../templates/types';
import { neededIn, split } from '../templates/values';
import { dangerClear, poorList } from '../ui/model/all-values';
import { slotNameProblem } from '../value-text/types';
import { shownSeed } from './choose';
import { cssFakesAlarm, looksLikeAlarm } from './css/fake-alarm';
import { liveSlots, type LiveTheme } from './live-file';
import { eachLiveLook } from './live-looks';
import type { ThemeFile } from './look';
import type { PackTemplate, StylePack } from './package-file';
import { stateWordsIn } from './pack-words';
import { idFor, isOfApp } from './package-ids';
import { picksOf } from './picks';
import { computeLook, overPhoto, styleOf, type Style } from './styles';
import { assetsIn, mapAssets, mapThemeAssets, withoutAssets, type NewName, type Pictures } from './theme-assets';
import { LIMITS_LOOKS, minimumApp, newThemeId, written } from './theme-file';

// What a package of somebody else would do in this house, before anybody says yes to it: which template is a new one and which
// a next version, what it asks for, what it says itself, how it looks, and whether all of it fits. Nothing is changed here.

export interface HouseNow {
  /** Those of the house itself, without the styles of the app. */
  themes: readonly ThemeFile[];
  themesBytes: number;
  /** The ids of those that were made here, and not taken in from somebody else. */
  own?: ReadonlySet<string>;
  /** `waiting`: nobody at home allowed it yet. */
  templates: readonly { id: string; text: string; from: 'house' | 'other'; waiting?: true }[];
  /** As the library counts itself (`templatesBytes`). */
  templatesBytes: number;
  /** Per theme what came in with it. */
  packs: Readonly<Record<string, { items: readonly string[] }>>;
  /** Every value that a device here has. */
  capabilities: ReadonlySet<string>;
  /** Room for so many bytes and so many files more; `there`: what the house has already, by the names in the package. */
  files: { free: number; count: number; there?: ReadonlySet<string> };
  /** The files that come in under another name. */
  names: ReadonlyMap<string, string>;
  /** The colours of a picture by its name in the package, as `picturesOf()` tells them: what it has most of first, all of it together last. */
  colours: Pictures;
  seed: string;
  /** The language of the page, for a template of the app itself that this house does not have. */
  language: Language;
  away: boolean;
}

/** A device it asks for. `for`: the kinds of tiles, and 'lamp' or 'number' for what is live; `in`: the templates that want it; `live`: a colour of the theme follows it. */
export interface AskedSlot { name: string; label: string; for: readonly string[]; optional: boolean; in: string[]; live?: true }
export interface SaidText { template: string; text: string; words: { word: string; what: 'state' | 'alarm' }[] }
export interface FallenBlock { template: string; block: string; capability: string }
/** The first thing there is no room for, and by how much it is over. */
export type PackOver = { what: 'templates' | 'themes'; count: number } | { what: 'files'; count: number; bytes: number } | { what: 'size' | 'look'; bytes: number };

export interface InPlan {
  theme: ThemeFile;
  /** What the theme here is called that it takes the place of; null when it is a new one. */
  replaces: string | null;
  live?: LiveTheme;
  kinds: TemplateKinds;
  add: PackTemplate[];
  /** Those of which another version is here, and one of the app itself that still waits for a yes here. */
  update: PackTemplate[];
  /** The files that come in with it, by the names they get. */
  files: string[];
  /** What the files that come in under another name are called here, by the names they have in it. */
  names: ReadonlyMap<string, string>;
  /** The files that can only be added at home, by the names they have in it. */
  without: string[];
  /** The templates that are added under another name. */
  renamed: { from: string; to: string }[];
  slots: AskedSlot[];
  texts: SaidText[];
  falls: FallenBlock[];
  room: { templates: number; limit: number; over: PackOver | null };
  /** In how many places it is hard to read, by day and at night, as far as that can be measured. */
  poor: number;
  /** The templates of which nobody can say how they read, by name: with one of these it is not said that all of it reads well. */
  unmeasured: string[];
  /** Null as long as nobody knows: its own CSS can use what follows the home, and `livingAlarm` has to look at all of that first. */
  fakesAlarm: boolean | null;
  /** The templates with a mistake in them, by name; one that is no template at all is not in what comes in. */
  broken: string[];
}

const MODES = ['light', 'dark'] as const;
const sizeOf = (value: unknown): number => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)).length;

/** A template with what was read of it, once. */
interface Read extends PackTemplate { read: ReadTemplate; name: string }
const readOf = ({ id, text }: PackTemplate): Read => {
  const read = readTemplate(text);
  return { id, text, read, name: read.draft?.name ?? '' };
};

const SIGNS: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '"': '&quot;', "'": '&apos;' };
/** A template under another name; every other sign of it stays. One that has no name, or would be too large with it, stays as it is. */
function called(template: Read, name: string): Read {
  const at = template.read.markup.root?.props.find((prop) => prop.name === 'name')?.valueAt;
  if (!at || name === template.name) return template;
  const text = `${template.text.slice(0, at.from)}${name.replace(/[&<"']/g, (sign) => SIGNS[sign]!)}${template.text.slice(at.to)}`;
  return sizeOf(text) > TEMPLATE_LIMITS.textBytes ? template : { ...template, ...readOf({ id: template.id, text }) };
}

/** Which template is which here: under the ids and the names they get, with what each kind is drawn with. `names`: those, by the ids in the package. */
function placed(pack: StylePack, items: readonly Read[], house: HouseNow, theme: string): Pick<InPlan, 'kinds' | 'renamed'> & { add: Read[]; update: Read[]; names: ReadonlyMap<string, string> } {
  const chosen = pack.templates?.kinds ?? {};
  const came = Object.hasOwn(house.packs, theme) ? house.packs[theme]!.items : [];
  const names = new Map(house.templates.map((entry) => [entry.id, readOf(entry).name]));
  const ids = new Map<string, string | false>();
  const here = new Map<string, string>();
  const [add, update, renamed]: [Read[], Read[], InPlan['renamed']] = [[], [], []];
  /** Whether it came with this theme; the text of a house that made its own never goes for one of somebody else. */
  const ours = (id: string): boolean => came.includes(id) && house.templates.some((one) => one.id === id && one.from !== 'house');
  const there = (id: string): boolean => house.templates.some((one) => one.id === id);
  for (const item of items) {
    if (!beginsAsTemplate(item.text)) {
      ids.set(item.id, false);
      continue;
    }
    const other = idFor(theme, item.id);
    const fits = !items.some(({ id }) => id === other) && (ours(other) || !there(other));
    const id = !there(item.id) || ours(item.id) ? item.id : fits ? other : newTemplateId();
    const next = ours(id);
    ids.set(item.id, id);
    names.delete(id);
    const text = mapAssets(item.text, newNames(house));
    const own = text === item.text ? { ...item, id } : readOf({ id, text });
    const named = own.name === '' ? own : called(own, freeTemplateName(own.name, [...names.values()]));
    names.set(id, named.name);
    here.set(item.id, named.name);
    (next ? update : add).push(named);
    if (!next && named.name !== own.name) renamed.push({ from: own.name, to: named.name });
  }
  const kinds = Object.fromEntries(Object.entries(chosen).map(([kind, use]) => [kind, use === false ? use : ids.get(use) ?? use])) as TemplateKinds;
  // one of the app that nobody added here yet is one that comes in as any other, and a yes is also one to it where it still waits
  const t = createTranslate(house.language);
  for (const id of new Set(Object.values(kinds))) {
    if (id === false || !isStarterId(id)) continue;
    const known = house.templates.find((one) => one.id === id);
    const text = known ? null : starterText(id, t);
    if (text !== null) add.push(readOf({ id, text }));
    else if (known?.from === 'other' && known.waiting && isOfApp(id, known.text)) update.push(readOf({ id, text: known.text }));
  }
  return { kinds, add, update, renamed, names: here };
}

const newNames = ({ names }: HouseNow): NewName => (name) => names.get(name) ?? name;

/** The devices it asks for: the templates that a kind is drawn with, and what is live. One of a single tile is asked for there. */
function slotsOf(templates: readonly Read[], kinds: TemplateKinds, live: LiveTheme | undefined): AskedSlot[] {
  const slots = new Map<string, AskedSlot>();
  const ask = (name: string, wants: Pick<AskedSlot, 'label' | 'for' | 'optional' | 'live'>, by: string[]): void => {
    const known = slots.get(name);
    slots.set(name, known
      ? { ...known, for: [...new Set([...known.for, ...wants.for])], optional: known.optional && wants.optional, in: [...known.in, ...by], ...(wants.live ? { live: true } : {}) }
      : { name, ...wants, in: by });
  };
  const chosen = new Set(Object.values(kinds));
  for (const { id, name, read } of templates) {
    if (chosen.has(id)) read.draft?.slots.forEach((slot: TemplateSlot) => ask(slot.name, { label: slot.label || slot.name, for: [...slot.kinds], optional: slot.optional }, [name]));
  }
  // without one the colour is the fixed one of the theme
  for (const { name, for: what } of liveSlots(live)) ask(name, { label: name, for: [what], optional: true, live: true }, []);
  return [...slots.values()];
}

/** The blocks that say nothing here, as no device has the value they are about. */
function fallsOf({ name: template, read: { draft, texts } }: Read, capabilities: ReadonlySet<string>): FallenBlock[] {
  const own = new Set(draft?.slots.map(({ name }) => name));
  const falls = new Map<string, FallenBlock>();
  for (const [{ kind, of }, { when, text }] of texts) {
    const named = [...(of === undefined ? [] : [of]), ...(when?.ok ? when.names.map(({ name }) => name) : []), ...(text?.ok ? neededIn(text).map(({ name }) => name) : [])];
    for (const capability of named) {
      const { base } = split(capability);
      // what a tile says of itself, the clock and the devices it asks for are no values of a device here
      if (capabilities.has(capability) || own.has(base) || slotNameProblem(base) === 'reserved') continue;
      falls.set(`${kind} ${capability}`, { template, block: kind, capability });
    }
  }
  return [...falls.values()];
}

/** The ways a theme is drawn: a photo can lie behind the page and behind any section, and there a look can be drawn in another way. */
const drawnOf = (theme: ThemeFile): Style[] => {
  const style = styleOf(theme);
  return [...new Set([style, overPhoto(style)])];
};

/** Whether a picture looks like an alarm in one of these looks. */
const redIn = (looks: readonly Record<string, string>[], colours: Pictures) => (name: string): boolean => {
  const own = colours(name);
  return looks.some((tokens) => looksLikeAlarm({ colours: [...own], average: own.at(-1) }, tokens));
};
/** The pictures that an ordinary tile shows in their own colours. */
const shownPictures = (theme: ThemeFile, templates: readonly Read[]): string[] => [
  ...Object.values(picksOf(theme).iconFiles).flatMap(({ file, colours }) => (colours ? assetsIn(file) : [])),
  ...templates.flatMap(({ read: { template } }) => template?.faces.flatMap(({ blocks }) => picturesIn(blocks)) ?? []),
];

/** How it reads, and whether something ordinary would look like an alarm: in light and in dark, with all that a yes allows. `unmeasured`: by id. */
function looksOf(theme: ThemeFile, templates: readonly Read[], { seed: chosen, colours }: HouseNow): Pick<InPlan, 'poor' | 'unmeasured' | 'fakesAlarm'> {
  const seed = shownSeed(theme, chosen) ?? chosen;
  const looks = drawnOf(theme).flatMap((drawn) => MODES.map((mode) => computeLook(drawn, { seed, mode, density: 'comfortable' }, false)));
  const [light, dark] = looks as [Record<string, string>, Record<string, string>];
  const { css } = theme;
  let poor = poorList(theme, seed).length;
  const unmeasured: string[] = [];
  let fakesAlarm = !dangerClear(theme, seed, colours)
    || (css !== undefined && looks.some((tokens) => cssFakesAlarm(css.text, tokens, css.version, colours)))
    || shownPictures(theme, templates).some(redIn([...looks, ...ALARMS], colours));
  for (const { id, read: { template } } of templates) {
    if (!template) continue;
    const checked = templateCss(template.css, partsOf(template), { list: 'wide', prefix: id, looks, pictures: colours });
    poor += hardToRead(template, checked.css, { light, dark })?.length ?? 0;
    if (cannotMeasure(template, checked.css)) unmeasured.push(id);
    fakesAlarm ||= checked.problems.some(({ kind }) => kind === 'alarm');
  }
  return { poor, unmeasured, fakesAlarm };
}

/** All own CSS in it that says something, each with what it is read with. */
function sheetsOf(theme: ThemeFile, templates: readonly Read[]): { text: string; version: number | undefined; scope?: ReturnType<typeof partsOf> }[] {
  return [
    ...(theme.css ? [{ text: theme.css.text, version: theme.css.version }] : []),
    ...templates.flatMap(({ read: { template } }) => (template ? [{ text: template.css, version: TEMPLATE_CSS_VERSION, scope: partsOf(template) }] : [])),
  ].filter(({ text }) => text.trim() !== '');
}

/**
 * Whether something ordinary would look like an alarm at any moment of what the theme follows, where `planPack` could not say
 * it (`fakesAlarm`). With much CSS that takes long, so it goes in small steps, for when there is nothing else to do.
 */
export function* livingAlarm({ theme, live, templates }: StylePack, { seed: chosen, colours }: Pick<HouseNow, 'seed' | 'colours'>): Generator<undefined, boolean, undefined> {
  if (!live) return false;
  const items = (templates?.items ?? []).map(readOf);
  const seed = shownSeed(theme, chosen) ?? chosen;
  const looks: Record<string, string>[] = [];
  for (const style of drawnOf(theme)) {
    for (const mode of MODES) {
      for (const { shown } of eachLiveLook(style, { seed, mode, density: 'comfortable' }, live)) {
        // where it would not read, the app draws it back towards the fixed look: only what is seen counts
        const tokens = shown();
        if (tokens) looks.push(tokens);
        yield;
      }
    }
  }
  if (shownPictures(theme, items).some(redIn(looks, colours))) return true;
  // one sheet after the other: the last one that was read is not read again
  for (const { text, version, scope } of sheetsOf(theme, items)) {
    for (const tokens of looks) {
      yield;
      if (cssFakesAlarm(text, tokens, version, colours, scope)) return true;
    }
  }
  return false;
}

/** What there is no room for; the largest things to do something about first. */
function overOf(plan: Pick<InPlan, 'theme' | 'kinds' | 'add' | 'update' | 'files'>, coming: ReadonlyMap<string, Uint8Array>, house: HouseNow): PackOver | null {
  const { theme, kinds, add, update, files } = plan;
  const count = house.templates.length + add.length - TEMPLATE_LIMITS.templates;
  if (count > 0) return { what: 'templates', count };

  const typed = (text: string): number => sizeOf(JSON.stringify(text)) + 1;
  const sum = (texts: readonly { text: string }[]): number => texts.reduce((all, { text }) => all + typed(text), 0);
  const [now, items] = [house.templates.filter(({ id }) => update.some((one) => one.id === id)), [...add, ...update]];
  const line = items.length + Object.keys(kinds).length + files.length > 0 ? sizeOf({ [theme.id]: { kinds, items: items.map(({ id }) => id), files } }) : 0;
  const size = house.templatesBytes + sum(items) - sum(now) + line - TEMPLATE_LIMITS.totalBytes;
  if (items.length > 0 && size > 0) return { what: 'size', bytes: size };

  const wanted = [...coming].filter(([name]) => !house.files.there?.has(name)).map(([, bytes]) => bytes.length);
  const [short, many] = [wanted.reduce((all, bytes) => all + bytes, 0) - house.files.free, wanted.length - house.files.count];
  if (wanted.length > 0 && (short > 0 || many > 0)) return { what: 'files', count: Math.max(0, many), bytes: Math.max(0, short) };

  const old = house.themes.find(({ id }) => id === theme.id);
  if (!old && house.themes.length >= LIMITS_LOOKS.themes) return { what: 'themes', count: house.themes.length + 1 - LIMITS_LOOKS.themes };
  const [own, before] = [sizeOf(theme), old ? sizeOf(old) : -1];
  // in the place of a larger one there is always room
  const look = Math.max(own - LIMITS_LOOKS.fileBytes, own > before ? house.themesBytes + own - before - LIMITS_LOOKS.totalBytes : 0);
  return look > 0 ? { what: 'look', bytes: look } : null;
}

/**
 * All that has to be said before a package comes in, and what comes in then. A theme or a template that has the id of one by
 * somebody else, or of one that was made here, is another one, and gets an id of its own; only what came with this very theme is brought up to date.
 */
export function planPack(pack: StylePack, house: HouseNow): InPlan {
  const maker = pack.theme.maker.trim();
  const id = [pack.theme.id, idFor(pack.theme.id, maker, 't')].find((free) => house.themes.every((one) => one.id !== free || (one.maker.trim() === maker && !house.own?.has(free)))) ?? newThemeId();
  const items = (pack.templates?.items ?? []).map(readOf);
  const { add, update, kinds, renamed, names } = placed(pack, items, house, id);
  const noName = createTranslate(house.language)('pack.in.noName');
  const templates = [...add, ...update].map((one) => (one.name === '' ? { ...one, name: noName } : one));
  // what one of the app itself says needs no warning
  const given = templates.filter(({ id }) => !isStarterId(id));

  const coming = house.away ? new Map<string, Uint8Array>() : pack.bytes;
  const left = house.away ? withoutAssets(pack.theme, (name) => pack.bytes.has(name)) : pack.theme;
  const theme = written({ ...mapThemeAssets(left, newNames(house)), id });
  const files = [...coming.keys()].map(newNames(house));

  const { unmeasured, poor, fakesAlarm } = looksOf(pack.theme, items, house);
  // what the app itself draws with the colours of the home it keeps clear of an alarm: only own CSS brings them anywhere else
  const unsure = !fakesAlarm && pack.live !== undefined && sheetsOf(pack.theme, items).length > 0;
  const bare = ({ id, text }: Read): PackTemplate => ({ id, text });
  const plan = { theme, kinds, add: add.map(bare), update: update.map(bare), files };
  return {
    ...plan,
    replaces: house.themes.find((one) => one.id === id)?.name ?? null,
    ...(pack.live ? { live: pack.live } : {}),
    names: house.names,
    without: house.away ? [...pack.bytes.keys()] : [],
    renamed,
    slots: slotsOf(templates, kinds, pack.live),
    texts: given.flatMap(({ name, read }) => fixedTexts(read).map((text) => ({ template: name, text, words: stateWordsIn(text) }))),
    falls: given.flatMap((one) => fallsOf(one, house.capabilities)),
    room: { templates: house.templates.length + add.length, limit: TEMPLATE_LIMITS.templates, over: overOf(plan, coming, house) },
    // the pictures are known by the names in the package
    poor,
    fakesAlarm: unsure ? null : fakesAlarm,
    unmeasured: unmeasured.map((id) => names.get(id) || noName),
    broken: [...given.filter(({ read }) => !read.template), ...items.filter(({ id }) => !names.has(id))].map(({ name }) => name || noName),
  };
}

/** The pieces of CSS that end something, or hold what does not: a comment, a text between quotation marks, an escape. */
const CSS_PIECE = /\/\*[^]*?(?:\*\/|$)|"(?:\\[^]|[^"\\\n])*"?|'(?:\\[^]|[^'\\\n])*'?|\\[^]?|[;{}]|[^;{}"'\\/]+|\//g;

/** CSS without the declarations and the comments that name a file of a house; the rest stays as it was written. */
function withoutFiles(css: string): string {
  const out: string[] = [];
  /** What stands there since the last declaration ended, its comments apart. */
  let held: { text: string; comment: boolean }[] = [];
  const end = (sign: string): void => {
    const names = sign !== '{' && assetsIn(held.filter(({ comment }) => !comment).map(({ text }) => text).join('')).length > 0;
    const kept = names ? held.filter(({ comment }) => comment) : held;
    out.push(...kept.filter(({ text, comment }) => !comment || assetsIn(text).length === 0).map(({ text }) => text));
    // the space before the end of a rule belongs to that
    out.push(names ? (sign === '}' ? ' }' : '') : sign);
    held = [];
  };
  for (const [piece] of css.matchAll(CSS_PIECE)) {
    if (piece === ';' || piece === '{' || piece === '}') end(piece);
    else held.push({ text: piece, comment: piece.startsWith('/*') });
  }
  end('');
  return out.join('');
}

/**
 * The theme of a package alone, as every version takes it in: without templates, without what is live and without a word of a
 * file. `id`: the one it gets here (`InPlan.theme`), as the one it has can be of a theme of somebody else.
 */
export function onlyColours({ theme }: StylePack, id: string): ThemeFile {
  const { css, ...rest } = withoutAssets(theme);
  const text = css && (assetsIn(css.text).length > 0 ? withoutFiles(css.text) : css.text);
  const file: ThemeFile = { ...rest, id, ...(css && text !== undefined ? { css: { ...css, text } } : {}) };
  return written({ ...file, app: minimumApp(file) });
}
