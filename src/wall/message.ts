// What a flow on the hub has a wall tablet do, and a message shown on it: what it says and how long it stays.

/** How long a message stays: seconds, or until somebody taps OK. */
export const MESSAGE_FOR = [10, 30, 60, 300, 'ok'] as const;
export type MessageFor = (typeof MESSAGE_FOR)[number];

export const isMessageFor = (value: unknown): value is MessageFor => (MESSAGE_FOR as readonly unknown[]).includes(value);

/** Open a dashboard; do what a touch does; show a message; show a camera, as long as a message would stay. */
/** A wake marked try is the one the app on the hub sends at the end of a trial of the screen off. */
export type WallAction = { do: 'show'; board: string } | { do: 'wake'; try?: true } | { do: 'message'; text: string; for: MessageFor }
  | { do: 'camera'; deviceId: string; for: MessageFor };
/** One of these as it comes over the stream, with the id the page answers with. */
export type WallMessage = WallAction & { id: string };

/** The most real characters a message shows; a longer one is cut, with … as the last. */
export const MESSAGE_LENGTH = 200;

/** The longest a message may be as it comes, before it is made fit to show. */
const MOST_TEXT = 4000;
const MOST_ID = 64;
const MOST_BOARD = 200;
const MOST_DEVICE = 200;

const text = (value: unknown, most: number): value is string => typeof value === 'string' && value !== '' && value.length <= most;

/**
 * Control characters but the line end, and the characters that set or turn the direction of text: what makes text show
 * other than it reads.
 */
const HIDDEN = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** The real characters of a text, as a reader counts them; by code point where the runtime cannot tell. */
function characters(value: string): string[] {
  const { Segmenter } = Intl as { Segmenter?: typeof Intl.Segmenter };
  if (typeof Segmenter !== 'function') return [...value];
  return Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(value), (part) => part.segment);
}

/**
 * A message as it is shown: plain text with its line ends, without control or direction characters, at most one empty
 * line in a row, and at most {@link MESSAGE_LENGTH} real characters. Empty when nothing is left.
 */
export function cleanMessage(raw: string): string {
  const plain = raw
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/\t/g, ' ')
    .replace(HIDDEN, '')
    .replace(/[^\S\n]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const all = characters(plain);
  if (all.length <= MESSAGE_LENGTH) return plain;
  return `${all.slice(0, MESSAGE_LENGTH - 1).join('').trimEnd()}…`;
}

/** A message on the page: what it says, when it came, and until when it stays; null: until somebody taps OK. */
export interface ShownMessage {
  text: string;
  at: number;
  until: number | null;
}

/** What is shown once a message came: a new one takes the place of the one before; the same one again only stays longer. */
export function receiveMessage(shown: ShownMessage | null, message: { text: string; for: MessageFor }, now: number): ShownMessage {
  const until = message.for === 'ok' ? null : now + message.for * 1000;
  if (!shown || shown.text !== message.text || (shown.until !== null && shown.until <= now)) return { text: message.text, at: now, until };
  return { ...shown, until: shown.until === null || until === null ? null : Math.max(shown.until, until) };
}

/** How many seconds a message still stays, rounded up; null: until somebody taps OK. */
export function messageLeft(shown: ShownMessage, now: number): number | null {
  return shown.until === null ? null : Math.max(0, Math.ceil((shown.until - now) / 1000));
}

/** What came over the stream as one of these; null when it is anything else. */
export function wallMessage(raw: unknown): WallMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const data = raw as Record<string, unknown>;
  const { id } = data;
  if (!text(id, MOST_ID)) return null;
  switch (data['do']) {
    case 'wake': return data['try'] === true ? { id, do: 'wake', try: true } : { id, do: 'wake' };
    case 'show': return text(data['board'], MOST_BOARD) ? { id, do: 'show', board: data['board'] } : null;
    case 'message': {
      if (typeof data['text'] !== 'string' || data['text'].length > MOST_TEXT || !isMessageFor(data['for'])) return null;
      const shown = cleanMessage(data['text']);
      return shown === '' ? null : { id, do: 'message', text: shown, for: data['for'] };
    }
    case 'camera': return text(data['deviceId'], MOST_DEVICE) && isMessageFor(data['for']) ? { id, do: 'camera', deviceId: data['deviceId'], for: data['for'] } : null;
    default: return null;
  }
}
