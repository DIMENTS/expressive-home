import { tagsOf } from '../value-text/parse';

// Words worth a warning in what somebody shares or takes in: a name of this house in a text that goes to others, and a word
// for a state or an alarm that a text of somebody else says of its own accord.

/** `dashboards`: those that somebody gave a name. */
export interface HouseNames { rooms: readonly string[]; devices: readonly string[]; zones: readonly string[]; dashboards?: readonly string[] }
/** A name of the house, as the house writes it, and where in the text it stands. */
export interface FoundName { name: string; what: 'room' | 'device' | 'zone' | 'dashboard'; from: number; to: number }

/** Words that belong together, each without capitals and accents, and what they stand for. */
interface Phrase<T> { words: readonly string[]; means: T }
/** Phrases by their first word, the longest first. */
type Phrases<T> = ReadonlyMap<string, readonly Phrase<T>[]>;

/** Letters and digits with the marks on them, and what nobody sees between them, such as a place where a word may break. */
const WORD = /[\p{L}\p{N}](?:\p{Cf}*[\p{L}\p{N}\p{M}])*/gu;
/** What may stand between two words of one phrase: space and a few signs, as in the name of a file, and nothing of a template. */
const BETWEEN = /^(?:[\s\p{Cf}\p{M}]*[^\s\p{Cf}\p{M}<>{}]){0,3}[\s\p{Cf}\p{M}]*$/u;
/** A sign that a template writes by its name: that name is no word. */
const SIGN = /&(?:lt|gt|amp|quot|apos);/g;
/** A name with fewer letters and digits than this says nothing: it stands in any text. */
const LEAST = 3;

/** A word as it is compared: without capitals, accents and what nobody sees; a letter that stands for two becomes two. */
const plain = (word: string): string => word.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '').toLowerCase();
const wordsOf = (text: string): string[] => (text.match(WORD) ?? []).map(plain).filter(Boolean);

function phrasesOf<T>(list: readonly Phrase<T>[]): Phrases<T> {
  const byFirst = new Map<string, Phrase<T>[]>();
  for (const phrase of list) {
    const [first] = phrase.words;
    if (first === undefined) continue;
    const same = byFirst.get(first);
    if (same) same.push(phrase); else byFirst.set(first, [phrase]);
  }
  // one of the same length stays where it stood
  for (const same of byFirst.values()) same.sort((a, b) => b.words.length - a.words.length);
  return byFirst;
}

/** Every phrase in a text as whole words, one behind the other: of more that begin at the same word the longest. */
function phrasesIn<T>(text: string, phrases: Phrases<T>): { phrase: Phrase<T>; from: number; to: number }[] {
  if (phrases.size === 0) return [];
  const known = new Map<string, string>();
  // just as long, so that every place stays what it is
  const plainly = text.replace(SIGN, (sign) => ' '.repeat(sign.length));
  const words = Array.from(plainly.matchAll(WORD), ({ 0: whole, index }) => {
    const word = known.get(whole) ?? plain(whole);
    known.set(whole, word);
    return { word, from: index, to: index + whole.length };
  });
  const found: { phrase: Phrase<T>; from: number; to: number }[] = [];
  for (let at = 0; at < words.length;) {
    const phrase = phrases.get(words[at]!.word)?.find((one) => one.words.every((word, i) => {
      const next = words[at + i];
      return next?.word === word && (i === 0 || BETWEEN.test(plainly.slice(words[at + i - 1]!.to, next.from)));
    }));
    const last = at + (phrase?.words.length ?? 1);
    if (phrase) found.push({ phrase, from: words[at]!.from, to: words[last - 1]!.to });
    at = last;
  }
  return found;
}

/** Where a text names something of this house, whatever the capitals and accents. What has the name of a room is the room. */
export function houseNamesIn(text: string, { rooms, devices, zones, dashboards = [] }: HouseNames): FoundName[] {
  const all = ([['room', rooms], ['device', devices], ['zone', zones], ['dashboard', dashboards]] as const).flatMap(([what, names]) => names.map((name) => ({ words: wordsOf(name), means: { name, what } })));
  const phrases = phrasesOf(all.filter(({ words }) => words.join('').length >= LEAST));
  return phrasesIn(text, phrases).map(({ phrase, from, to }) => ({ ...phrase.means, from, to }));
}

type Said = 'state' | 'alarm';
/** What the dashboard says of a lock, a door, a switch and an alarm, and what others say for it, in Dutch and in English. */
const SAID: Phrases<Said> = phrasesOf(([
  ['state', ['open', 'dicht', 'gesloten', 'op slot', 'van slot', 'vergrendeld', 'ontgrendeld', 'aan', 'uit', 'ingeschakeld', 'uitgeschakeld']],
  ['state', ['closed', 'shut', 'locked', 'unlocked', 'on', 'off', 'armed', 'disarmed']],
  ['alarm', ['alarm', 'rook', 'brand', 'hitte', 'co', 'koolmonoxide', 'water', 'droog', 'inbraak', 'sabotage']],
  ['alarm', ['smoke', 'fire', 'heat', 'carbon monoxide', 'dry', 'burglary', 'break-in', 'intruder', 'tampering']],
  // CO2 by itself is the name of what is measured
  ['alarm', ['te veel co2', 'co2 in orde', 'too much co2', 'co2 fine']],
] as const).flatMap(([means, words]) => words.map((word) => ({ words: wordsOf(word), means }))));

/** The words for a state or an alarm that a text says itself, each once and as it is written there; never what stands in a value. */
export function stateWordsIn(text: string): { word: string; what: Said }[] {
  let own = text;
  for (const { from, to, closed } of tagsOf(text)) if (closed) own = `${own.slice(0, from)}${'{'.repeat(to - from)}${own.slice(to)}`;
  const seen = new Map<Phrase<Said>, { word: string; what: Said }>();
  for (const { phrase, from, to } of phrasesIn(own, SAID)) if (!seen.has(phrase)) seen.set(phrase, { word: own.slice(from, to), what: phrase.means });
  return [...seen.values()];
}
