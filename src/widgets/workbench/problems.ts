import { NAMED } from '../../theme/css/own-colours';
import { redFlags, type RedFlag } from '../flags';
import { WIDGET_PERMISSIONS, type WidgetPermission } from '../permissions';
import { parseWidgetFile, WIDGET_FILE_FORMAT, WIDGET_FILE_LIMIT, type WidgetFile, type WidgetSettingFile } from '../widget-file';
import { HOMEY_API, nearest, type ApiEntry } from './complete';
import { readCode, type CodeFault, type InkRun } from './read-code';
import { fileOf, setFile, type Work, type WorkTab } from './work';

// Everything there is to say about a widget in the making: what a frame said of it, and what can be read in its code and its
// file. It gives what is wrong and where, never a text.

/** What went wrong in the frame of the trial. `line`: in the code of the widget itself; null when it is not known. */
export interface FrameFault { kind: 'syntax' | 'run'; message: string; line: number | null; column: number | null }

export type ProblemTone = 'error' | 'warning' | 'tip';
/** `line` counts from 1; in the settings it is the number of the setting. `size`: in characters, as the limit of a file is. */
export type Problem = { tone: ProblemTone; part: WorkTab; line: number | null; column?: number } & (
  | { what: 'syntax'; message: string } | { what: 'run'; message: string } | { what: 'unclosed'; mark: string } | { what: 'extra'; mark: string }
  | { what: 'text' } | { what: 'comment' } | { what: 'json'; message: string } | { what: 'field'; field: string } | { what: 'too-big'; size: number }
  | { what: 'flag'; flag: RedFlag } | { what: 'permission'; permission: WidgetPermission; call: string } | { what: 'format'; call: string } | { what: 'unknown'; name: string; near: string | null }
  | { what: 'colour'; colour: string; token: string; on?: string } | { what: 'not-ready' } | { what: 'no-tile' } | { what: 'tile-unused' });

/** The most errors of a running widget and the most names that are not there, and the most tips: more say nothing new. */
const MOST = 20;
const MOST_TIPS = 5;

type Place = { line: number; column: number };
/** The line and the column of a place in a text. */
function placeIn(text: string, at: number): Place {
  const before = text.slice(0, at).split(/\r\n|\r|\n/);
  return { line: before.length, column: before.at(-1)!.length + 1 };
}
const linesOf = (text: string): number => placeIn(text, text.length).line;

/** The code with its notes and its texts made blank, everything else in its place. */
const bareOf = (lines: readonly InkRun[][]): string =>
  lines.flat().map(({ text, ink }) => (ink === 'comment' ? text.replace(/[^\r\n]/g, ' ') : ink === 'text' ? text.replace(/[^\r\n]/g, "'") : text)).join('');

/** What the reader of code found, as a problem of a part. */
function toldOf(part: 'css' | 'js', { what, mark, line, column }: CodeFault): Problem {
  const at = { tone: 'error', part, line, column } as const;
  if (what === 'open') return { ...at, what: 'unclosed', mark };
  return what === 'close' ? { ...at, what: 'extra', mark } : { ...at, what };
}

/** Which part of its line an error is about, from the start of that line; null when it is of the whole line, or when nobody knows. */
export function wrongWord(problem: Problem, line: string): { at: number; length: number } | null {
  if (problem.tone !== 'error' || problem.column === undefined) return null;
  const at = problem.column - 1;
  const after = line.slice(at);
  if (problem.what === 'unknown') {
    // it begins at Homey, and only the last piece is not there
    const pieces = problem.name.split('.');
    const found = new RegExp(`^Homey(?:\\s*\\??\\.\\s*[\\w$]+){${pieces.length}}`).exec(after)?.[0];
    const length = pieces.at(-1)!.length;
    return found ? { at: at + found.length - length, length } : null;
  }
  const word = problem.what === 'permission' || problem.what === 'format' ? /^Homey(?:\.[\w$]+)*/.exec(after) : /^(?:[\w$]+|\S)/.exec(after);
  return word ? { at, length: word[0].length } : null;
}

// ----- the script -----

/** What a frame said of the script, and otherwise the brackets; the same thing is told once. */
function scriptProblems(faults: readonly FrameFault[], read: { lines: InkRun[][]; faults: CodeFault[] }): Problem[] {
  const placed = ({ line, column }: Pick<FrameFault, 'line' | 'column'>): { line: number | null; column?: number } => (
    line !== null && Number.isInteger(line) && line >= 1 && line <= read.lines.length ? { line, ...(column === null ? {} : { column }) } : { line: null });
  const [syntax] = faults.filter(({ kind }) => kind === 'syntax');
  const out: Problem[] = [];
  if (syntax) {
    const at = placed(syntax);
    out.push({ tone: 'error', part: 'js', ...(at.line === null && read.faults[0] ? placed(read.faults[0]) : at), what: 'syntax', message: syntax.message });
  } else out.push(...read.faults.map((fault) => toldOf('js', fault)));
  const seen = new Set<string>();
  for (const fault of faults) {
    const at = placed(fault);
    const same = JSON.stringify([at.line, fault.message]);
    if (fault.kind !== 'run' || seen.has(same) || seen.size >= MOST) continue;
    seen.add(same);
    out.push({ tone: 'error', part: 'js', ...at, what: 'run', message: fault.message });
  }
  return out;
}

const CALLS = HOMEY_API.filter(({ event }) => !event);
/** What a widget of the first version of a file can have; what wants anything else came with the second. */
const FIRST: readonly unknown[] = ['devices', 'control', 'flows'];

/** What stands after `Homey.`, as an entry of its list, or as a name that is not there. Null: there is nothing to say of it. */
function askedOf(words: readonly string[], event: string | undefined): ApiEntry | { name: string; near: string | null } | null {
  const [first = ''] = words;
  if (first === 'on') return HOMEY_API.find((entry) => entry.event && entry.name === event) ?? null;
  const name = `${words.join('.')}.`;
  const entry = CALLS.find((one) => name.startsWith(`${one.name}.`));
  if (entry) return entry;
  const inGroup = CALLS.some((one) => one.name.startsWith(`${first}.`));
  if (inGroup && words.length === 1) return null;
  const two = words.slice(0, 2).join('.');
  const near = nearest(two);
  return inGroup || near !== null ? { name: two, near } : { name: first, near: nearest(first) };
}

/** What the script asks of Homey that is not there, or that its file does not say. */
function homeyProblems(js: string, bare: string, raw: Work['raw']): Problem[] {
  const out: Problem[] = [];
  const told = new Set<string>();
  let unknown = 0;
  const has: unknown[] = Array.isArray(raw['permissions']) ? raw['permissions'] : [];
  for (const { index, 0: whole, 1: chain = '' } of bare.matchAll(/(?<![\w$])Homey\s*\??\.\s*([\w$]+(?:\s*\??\.\s*[\w$]+)*)/g)) {
    const quoted = /\s*\(\s*(["'`])([\w.]*)\1/y;
    quoted.lastIndex = index + whole.length;
    const asked = askedOf(chain.split(/\s*\??\.\s*/), quoted.exec(js)?.[2]);
    if (asked === null) continue;
    if ('near' in asked) {
      unknown += 1;
      if (unknown <= MOST) out.push({ tone: 'error', part: 'js', ...placeIn(js, index), what: 'unknown', ...asked });
      continue;
    }
    const { wants, call } = asked;
    const first = raw['version'] === 1;
    // the first is enough: what puts it right does so for all of them
    if (wants === undefined || told.has(call) || (first ? FIRST : has).includes(wants)) continue;
    told.add(call);
    out.push({ tone: 'error', part: 'js', ...placeIn(js, index), ...(first ? { what: 'format', call } : { what: 'permission', permission: wants, call }) });
  }
  return out;
}

/** Whether the script and the file say the same of the tile that it draws. */
function tileProblems(js: string, bare: string, { draws }: Work['raw']): Problem[] {
  const first = [...bare.matchAll(/(?<![\w$])Homey\s*\??\.\s*(tile(?![\w$])|on\s*\(\s*(["'`]))/g)]
    .find(({ index, 0: whole, 2: quote }) => quote === undefined || js.startsWith(`tile${quote}`, index + whole.length));
  if (draws === undefined) return first ? [{ tone: 'warning', part: 'js', ...placeIn(js, first.index), what: 'no-tile' }] : [];
  // it can also be taken out of Homey in another way; and what is wrong with its kinds goes first
  return first || !isRecord(draws) || /(?<![\w$])tile(?![\w$])/.test(bare) ? [] : [{ tone: 'warning', part: 'js', line: null, what: 'tile-unused' }];
}

/** Whether a running widget stopped at the name that the check found on that line already: that it is not a function, or that it has nothing in it. */
const isSaid = ({ what, line, ...of }: Problem, unknown: readonly Problem[]): boolean => {
  if (what !== 'run' || !('message' in of) || !/not a function|undefined/.test(of.message)) return false;
  const message = of.message.replace(/\?(?=\.)/g, '');
  return unknown.some((one) => one.what === 'unknown' && one.line === line && message.split(`Homey.${one.name}`).slice(1).some((after) => !/^[\w$]/.test(after)));
};

// ----- the CSS -----

const PAINTED = /(?<![-\w])(color|background(?:-color)?|(?:border|outline)(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-color)?)\s*:([^;{}]*)/gi;
const IN_VALUE = /#[\da-f]+(?![-\w])|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^()]*\)|[-\w]+\(|[()]|[-\w]+/gi;
const isColour = (text: string): boolean => /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(text) || /\)$/.test(text) || Object.hasOwn(NAMED, text.toLowerCase());

/** The colours that are written out where a value of the theme does the same. `draws`: the widget draws tiles, and one that is on has others. */
function colourTips(css: string, bare: string, draws: boolean): Problem[] {
  const out: Problem[] = [];
  for (const { index, 0: whole, 1: property = '', 2: value = '' } of bare.matchAll(PAINTED)) {
    // a property begins a line of its own, and does not stand in the condition of a rule
    if (!/^[;{}]?$/.test(bare.slice(0, index).trimEnd().slice(-1))) continue;
    const name = property.toLowerCase();
    const token = name === 'color' ? '--tile-fg' : name.startsWith('background') ? '--tile-bg' : '--c-outline';
    const on = draws && token.startsWith('--tile-') ? { on: token.replace('--tile-', '--tile-on-') } : {};
    let depth = 0;
    for (const { index: at, 0: piece } of value.matchAll(IN_VALUE)) {
      if (piece === ')') depth -= 1;
      else if (piece.endsWith('(')) depth += 1;
      else if (depth === 0 && isColour(piece)) out.push({ tone: 'tip', part: 'css', ...placeIn(css, index + whole.length - value.length + at), what: 'colour', colour: piece, token, ...on });
      if (out.length === MOST_TIPS) return out;
    }
  }
  return out;
}

// ----- the file -----

const JSON_PIECE = /"[^"\\]*(?:\\[^][^"\\]*)*"|[{}[\],]|[^\s{}[\],:"]+/g;

/** Where a field such as `settings[2].title` stands in the text of a file; one that is not there, what it is missing from. */
function placeOfField(text: string, field: string): Place {
  const wanted = field.match(/[^.[\]]+/g) ?? [];
  /** What is open: a list with the number of its place, or a record with the name of its field. */
  const open: { list: boolean; at: string | number }[] = [];
  let naming = false;
  let [deep, found] = [0, 0];
  const look = (index: number): void => {
    if (open.length >= deep && open.length <= wanted.length && open.every(({ at }, n) => String(at) === wanted[n])) [deep, found] = [open.length, index];
  };
  for (const { index, 0: piece } of text.matchAll(JSON_PIECE)) {
    const inner = open.at(-1);
    if (piece === '}' || piece === ']') open.pop();
    else if (piece === ',') {
      if (inner?.list) inner.at = Number(inner.at) + 1;
      naming = true;
    } else if (inner?.list === false && naming) {
      inner.at = JSON.parse(piece) as string;
      naming = false;
      look(index);
    } else {
      if (inner?.list !== false) look(index);
      if (piece === '{') { open.push({ list: false, at: '' }); naming = true; }
      if (piece === '[') open.push({ list: true, at: 0 });
    }
  }
  return placeIn(text, found);
}

/** Where a browser says that a file goes wrong: each in its own words, at the end of what it says. */
function placeSaid(message: string, text: string): Place | null {
  const named = /(?:\(| at )line (\d+) column (\d+)(?:\)| of the JSON data)$/.exec(message);
  if (named) return Number(named[1]) <= linesOf(text) ? { line: Number(named[1]), column: Number(named[2]) } : null;
  const position = / at position (\d+)$/.exec(message);
  return position ? placeIn(text, Number(position[1])) : null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The first thing that is wrong with the file, as it stands in a text of it: as long as it is there, the rest of it is not read. */
function fileProblem(work: Work, text: string): Problem | null {
  let raw: unknown = work.raw;
  if (work.broken !== null) {
    try { raw = JSON.parse(text); } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const [bracket] = readCode(text, 'json').faults;
      const at = placeSaid(message, text) ?? (bracket ? { line: bracket.line, column: bracket.column } : { line: null });
      return { tone: 'error', part: 'file', ...at, what: 'json', message };
    }
  }
  const parsed = parseWidgetFile(raw, { draws: true });
  if (parsed.ok) return null;
  if (parsed.reason === 'too-big') return { tone: 'error', part: 'file', line: null, what: 'too-big', size: Math.max(JSON.stringify(raw).length, WIDGET_FILE_LIMIT + 1) };
  const { format, version, draws, permissions } = isRecord(raw) ? raw : {};
  const known = !Array.isArray(permissions) || permissions.every((one) => (WIDGET_PERMISSIONS as readonly unknown[]).includes(one));
  // what refuses a file as a whole names no field: it is what kind of file it is, or something only a later version knows
  const field = parsed.field ?? (format !== WIDGET_FILE_FORMAT ? 'format' : version !== 1 && version !== 2 ? 'version' : draws !== undefined && known ? 'draws' : 'permissions');
  return { tone: 'error', part: 'file', line: placeOfField(text, field).line, what: 'field', field };
}

// ----- all of it -----

const TONES: readonly ProblemTone[] = ['error', 'warning', 'tip'];
const PARTS: readonly WorkTab[] = ['html', 'css', 'js', 'settings', 'file'];

/** The flags as warnings, each once on a line. One in a text in a language has its line in `file`; null when that cannot be read. */
function flagProblems({ html, css, js, settings, texts }: Work['raw'], file: string | null): Problem[] {
  const seen = new Set<string>();
  const fields = Object.entries(Object(texts) as object).flatMap(([language, all]) => Object.keys(Object(all) as object).map((name) => `texts.${language}.${name}`));
  return redFlags({ html, css, js, settings: settings as WidgetSettingFile[], texts: texts as WidgetFile['texts'] }).flatMap(({ flag, part, line: at }): Problem[] => {
    const line = part !== 'file' ? at : file === null ? null : placeOfField(file, fields[at - 1]!).line;
    const same = `${part} ${line} ${flag}`;
    if (seen.has(same)) return [];
    seen.add(same);
    return [{ tone: 'warning', part, line, what: 'flag', flag }];
  });
}

/**
 * What is wrong with a widget, what stands out in it and what could be better, in that order. `faults` and `ready` are what the
 * frame of the trial said; `ready` is null as long as it can still come, or when nothing runs. `file`: the text of the whole file
 * as it is shown, when that is not the neat one of `fileOf()`; a line in the file is a line of that text, unless it is of another file.
 */
export function problemsOf({ work, faults, ready, file }: { work: Work; faults: readonly FrameFault[]; ready: boolean | null; file?: string }): Problem[] {
  const { html, css, js } = work.raw;
  const script = readCode(js, 'js');
  const style = readCode(css, 'css');
  const shown = file !== undefined && setFile(work, file) === work ? file : fileOf(work);
  const inFile = fileProblem(work, shown);
  const bare = bareOf(script.lines);
  const asked = homeyProblems(js, bare, work.raw);
  const all: Problem[] = [
    ...style.faults.map((fault) => toldOf('css', fault)),
    ...scriptProblems(faults, script).filter((problem) => !isSaid(problem, asked)),
    ...asked,
    ...tileProblems(js, bare, work.raw),
    // a widget that stopped at an error did not come that far
    ...(ready === false && faults.length === 0 ? [{ tone: 'error', part: 'js', line: null, what: 'not-ready' } as const] : []),
    ...(inFile ? [inFile] : []),
    ...flagProblems(work.raw, work.broken === null ? shown : null),
    ...colourTips(css, bareOf(style.lines), work.raw.draws !== undefined),
  ];
  const order = ({ tone, part, line }: Problem): [number, number, number] => [TONES.indexOf(tone), PARTS.indexOf(part), line ?? Infinity];
  return all.sort((a, b) => {
    const [one, other] = [order(a), order(b)];
    const at = one.findIndex((value, n) => value !== other[n]);
    return at < 0 ? 0 : one[at]! - other[at]!;
  });
}
