// How long the lines of a drawing are, without a browser and never less than a browser makes of it: who asks wants to know
// how much there is to draw at the most.

/** The line around a shape: how long it is, and of how many straight lines and curves. */
export interface Line { length: number; parts: number }
/** From beyond all numbers there is no way back. */
const lineOf = (length: number, parts: number): Line => ({ length: Number.isNaN(length) ? Infinity : length, parts });

/** Of each letter of a path: how many numbers it takes, of which the last two say where it ends. */
const TAKES: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const LETTER = /[MLHVCSQTAZ]/iy;
const NUMBER = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/iy;
/** Two of an arc, which may stand against what comes after them. */
const FLAG = /[01]/y;
const [SPACE, COMMA] = [32, 44];

/** An arc between two points that are `x` and `y` apart, of an ellipse that grows when it is too small to reach. */
function arcLength(x: number, y: number, [across, down, turn, large]: readonly number[]): number {
  const [rx, ry, angle] = [Math.abs(across!), Math.abs(down!), turn! * Math.PI / 180];
  if (!rx || !ry || (!x && !y)) return Math.hypot(x, y);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // half of the way, in parts of the ellipse
  const half = Math.hypot((cos * x + sin * y) / 2 / rx, (cos * y - sin * x) / 2 / ry);
  const small = 2 * Math.asin(Math.min(1, half));
  return (large ? 2 * Math.PI - small : small) * Math.max(rx, ry) * Math.max(1, half);
}

/** Of a path, up to what cannot be read, where a browser stops too. A curve counts as the lines to what pulls it. */
export function pathLine(path: string): Line {
  let at = 0;
  const next = (pattern: RegExp): string => {
    while (path.charCodeAt(at) <= SPACE || path.charCodeAt(at) === COMMA) at += 1;
    pattern.lastIndex = at;
    if (!pattern.test(path)) return '';
    const from = at;
    at = pattern.lastIndex;
    return path.slice(from, at);
  };
  let [x, y, startX, startY, pullX, pullY, length] = [0, 0, 0, 0, 0, 0, 0];
  let [letter, kind, before] = ['', '', ''];
  let [takes, parts] = [0, 0];
  const numbers: number[] = [];
  for (;;) {
    const said = next(LETTER);
    if (said) {
      letter = said;
      kind = said.toUpperCase();
      takes = TAKES[kind]!;
    } else if (!takes) return lineOf(length, parts);
    for (let place = 0; place < takes; place += 1) {
      const number = next(kind === 'A' && (place === 3 || place === 4) ? FLAG : NUMBER);
      if (!number) return lineOf(length, parts);
      numbers[place] = Number(number);
    }

    const [fromX, fromY] = [x, y];
    if (kind === 'Z') {
      x = startX;
      y = startY;
    } else {
      // from where it is, or from the start of all
      const [zeroX, zeroY] = letter === kind ? [0, 0] : [x, y];
      if (kind !== 'V') x = zeroX + numbers[kind === 'H' ? 0 : takes - 2]!;
      if (kind !== 'H') y = zeroY + numbers[takes - 1]!;
      if (takes === 4 || takes === 6 || kind === 'T') {
        // what pulls it first: said, or on the other side of what pulled the end of the one before
        const on = kind === 'S' ? before === 'C' || before === 'S' : before === 'Q' || before === 'T';
        const [firstX, firstY] = kind === 'C' || kind === 'Q' ? [zeroX + numbers[0]!, zeroY + numbers[1]!] : on ? [2 * fromX - pullX, 2 * fromY - pullY] : [fromX, fromY];
        [pullX, pullY] = kind === 'C' || kind === 'S' ? [zeroX + numbers[takes - 4]!, zeroY + numbers[takes - 3]!] : [firstX, firstY];
        length += Math.hypot(firstX - fromX, firstY - fromY) + Math.hypot(pullX - firstX, pullY - firstY) + Math.hypot(x - pullX, y - pullY);
      }
    }
    parts += kind === 'M' ? 0 : 1;
    if (kind === 'M') {
      startX = x;
      startY = y;
      // more numbers after a start are lines
      letter = letter === 'M' ? 'L' : 'l';
      kind = 'L';
    } else if (kind === 'A') length += arcLength(x - fromX, y - fromY, numbers);
    else if (takes < 4 && kind !== 'T') length += Math.hypot(x - fromX, y - fromY);
    before = kind;
  }
}

/** Of a matrix: how much longer the direction that grows most becomes. */
function stretch(a: number, b: number, c: number, d: number): number {
  const all = a * a + b * b + c * c + d * d;
  return Math.sqrt((all + Math.sqrt(Math.max(0, all * all - 4 * (a * d - b * c) ** 2))) / 2);
}
/** Of a move: how many numbers it may have, and how much larger it makes things. */
type Move = readonly [counts: readonly number[], grows: (...numbers: number[]) => number];
const lean: Move = [[1], (angle) => stretch(1, Math.tan(angle! * Math.PI / 180), 0, 1)];
const MOVES: ReadonlyMap<string, Move> = new Map<string, Move>([
  ['matrix', [[6], (a, b, c, d) => stretch(a!, b!, c!, d!)]], ['scale', [[1, 2], (x, y = x) => Math.max(Math.abs(x!), Math.abs(y!))]],
  ['translate', [[1, 2], () => 1]], ['rotate', [[1, 3], () => 1]], ['skewX', lean], ['skewY', lean],
]);
const MOVE = /[ ,]*([a-zA-Z]+) ?\(([\d .,eE+-]*)\)/y;

/** How many times larger moves make something, at the most; null when one is not as it should be, for then a browser does none of them. */
export function growthOf(moves: string): number | null {
  let growth = 1;
  let at = 0;
  do {
    MOVE.lastIndex = at;
    const [, name = '', inside = ''] = MOVE.exec(moves) ?? [];
    const numbers: number[] = [];
    const rest = inside.replace(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/gi, (number) => { numbers.push(Number(number)); return 'n'; });
    const [counts, grows] = MOVES.get(name) ?? [];
    if (!counts?.includes(numbers.length) || !/^ ?n(?:(?: ?, ?| ?)n)* ?$/.test(rest)) return null;
    growth *= grows!(...numbers);
    at = MOVE.lastIndex;
  } while (/[^ ,]/.test(moves.slice(at)));
  return growth;
}

const UNITS: Readonly<Record<string, number>> = { px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 9.6 / 2.54, em: 16, ex: 8 };

/** How large something is; `view`: what a percent is a part of, at the most. */
export function inPixels(value: string | undefined, view: number): number {
  const [, unit = 'px'] = /([a-z]{2}|%)$/.exec(value ?? '') ?? [];
  const number = parseFloat(value ?? '0');
  return unit === '%' ? (number / 100) * view : number * UNITS[unit]!;
}

/** Of any shape. `given`: its attributes. */
export function shapeLine(name: string, given: (key: string) => string | undefined, view: number): Line {
  if (name === 'path') return pathLine(given('d') ?? '');
  if (name === 'polyline' || name === 'polygon') {
    const { length, parts } = pathLine(`M${given('points') ?? ''}`);
    // back to the start is never further than all that came before it
    return name === 'polyline' ? lineOf(length, parts) : lineOf(2 * length, 2 * parts);
  }
  const size = (key: string): number => inPixels(given(key), view);
  // of a percent only the most is known, so that two ends may be further apart than they seem
  const apart = (from: string, to: string): number => (`${given(from)}${given(to)}`.includes('%') ? Math.abs(size(from)) + Math.abs(size(to)) : size(to) - size(from));
  if (name === 'line') return lineOf(Math.hypot(apart('x1', 'x2'), apart('y1', 'y2')), 1);
  // round ones are never longer than the box around them
  const [width, height] = name === 'rect' ? [size('width'), size('height')] : name === 'circle' ? [2 * size('r'), 2 * size('r')] : [2 * size('rx'), 2 * size('ry')];
  return lineOf(2 * (Math.abs(width) + Math.abs(height)), 4);
}
