/**
 * A rounded blob as a CSS polygon: `lobes` bulges of relative size `amplitude`.
 * Every shape has the same number of points, so the browser can morph between them.
 * The circle is (0, 0), the cookie (12, 0.05), the clover (4, 0.13) and the flower (8, 0.08).
 */
export function blobPolygon(lobes: number, amplitude: number, points = 96): string {
  const corners: string[] = [];
  for (let i = 0; i < points; i += 1) {
    const angle = (i / points) * Math.PI * 2;
    const radius = 50 * (1 - amplitude + amplitude * Math.cos(lobes * angle));
    corners.push(`${(50 + radius * Math.cos(angle)).toFixed(2)}% ${(50 + radius * Math.sin(angle)).toFixed(2)}%`);
  }
  return `polygon(${corners.join(',')})`;
}

type Point = readonly [x: number, y: number];

// ----- outlines: many points, clockwise on the screen, in any measure -----

/** How finely an outline is drawn before 96 points are chosen on it. */
const FINE_STEPS = 720;
const ARC_STEP = Math.PI / 60;

/** An outline by its distance from the middle at every angle. */
function around(distance: (angle: number) => number): Point[] {
  return Array.from({ length: FINE_STEPS }, (_, i): Point => {
    const angle = (i / FINE_STEPS) * Math.PI * 2;
    const far = distance(angle);
    return [far * Math.cos(angle), far * Math.sin(angle)];
  });
}

/** `lobes` waves, the first bulge at `turn` degrees. */
const waves = (lobes: number, amplitude: number, turn = 0): Point[] => around((angle) => 1 - amplitude + amplitude * Math.cos(lobes * (angle - (turn * Math.PI) / 180)));

/** An ellipse half as wide as `flat` says, leaning over to the right. */
const leaning = (flat: number): Point[] => around((angle) => 1 / Math.hypot(Math.cos(angle + Math.PI / 4), Math.sin(angle + Math.PI / 4) / flat));

type Disc = readonly [x: number, y: number, radius: number];
/** One disc, or everything a disc covers that slides and grows into a second one. */
type Part = readonly [from: Disc, to?: Disc];
const SLIDES = 24;

/** Discs and slides laid over each other; the middle, 50 by 50, has to lie in them, and every part has to be seen from there. */
function together(parts: readonly Part[]): Point[] {
  return around((angle) => {
    const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
    let far = 0;
    for (const [from, to] of parts) {
      for (let i = 0; i <= (to ? SLIDES : 0); i += 1) {
        const at = i / SLIDES;
        const [x, y, radius] = to ? [from[0] + (to[0] - from[0]) * at - 50, from[1] + (to[1] - from[1]) * at - 50, from[2] + (to[2] - from[2]) * at] : [from[0] - 50, from[1] - 50, from[2]];
        const beside = x * uy - y * ux;
        if (Math.abs(beside) <= radius) far = Math.max(far, x * ux + y * uy + Math.sqrt(radius * radius - beside * beside));
      }
    }
    return far;
  });
}

type Corner = readonly [x: number, y: number, radius?: number];

/** Straight sides between corners, each corner rounded by an arc of its own radius, as far as its sides are long enough. */
function sides(corners: readonly Corner[]): Point[] {
  const n = corners.length;
  const lengths = corners.map(([x, y], i) => Math.hypot(corners[(i + 1) % n]![0] - x, corners[(i + 1) % n]![1] - y));
  // Half the angle between the two sides of a corner, and how much of each side its arc takes away.
  const halves = corners.map(([x, y], i) => {
    const [before, after] = [corners[(i + n - 1) % n]!, corners[(i + 1) % n]!];
    const cos = ((before[0] - x) * (after[0] - x) + (before[1] - y) * (after[1] - y)) / (lengths[(i + n - 1) % n]! * lengths[i]!);
    return Math.acos(Math.min(1, Math.max(-1, cos))) / 2;
  });
  const wanted = corners.map((corner, i) => (corner[2] ?? 0) / Math.tan(halves[i]!));
  const fits = lengths.map((length, i) => Math.min(1, length / (wanted[i]! + wanted[(i + 1) % n]! || length)));
  return corners.flatMap(([x, y], i): Point[] => {
    const cut = wanted[i]! * Math.min(fits[i]!, fits[(i + n - 1) % n]!);
    if (cut === 0) return [[x, y]];
    const toward = (to: Corner, length: number): Point => [(to[0] - x) / length, (to[1] - y) / length];
    const [back, on] = [toward(corners[(i + n - 1) % n]!, lengths[(i + n - 1) % n]!), toward(corners[(i + 1) % n]!, lengths[i]!)];
    const radius = cut * Math.tan(halves[i]!);
    const middle = Math.hypot(back[0] + on[0], back[1] + on[1]);
    const reach = radius / Math.sin(halves[i]!);
    const [cx, cy] = [x + ((back[0] + on[0]) / middle) * reach, y + ((back[1] + on[1]) / middle) * reach];
    const [sx, sy] = [x + back[0] * cut - cx, y + back[1] * cut - cy];
    // The arc turns the way the sides do: clockwise at a corner that sticks out, back at one that goes in.
    const turn = (Math.PI - 2 * halves[i]!) * Math.sign(back[1] * on[0] - back[0] * on[1]);
    const steps = Math.max(2, Math.ceil(Math.abs(turn) / ARC_STEP));
    return Array.from({ length: steps + 1 }, (_, k): Point => {
      const [cos, sin] = [Math.cos((turn * k) / steps), Math.sin((turn * k) / steps)];
      return [cx + sx * cos - sy * sin, cy + sx * sin + sy * cos];
    });
  });
}

/** Points sticking out all round, the first to the right; `deep` is how far in the valleys lie. */
const star = (teeth: number, deep: number, tip = 0, valley = 0): Point[] => sides(Array.from({ length: teeth * 2 }, (_, i): Corner => {
  const [far, angle] = [i % 2 === 0 ? 50 : 50 * deep, (i / teeth) * Math.PI];
  return [far * Math.cos(angle), far * Math.sin(angle), i % 2 === 0 ? tip : valley];
}));

/** As many equal sides as asked, one corner at the top. */
const even = (corners: number, radius: number): Point[] => sides(Array.from({ length: corners }, (_, i): Corner => {
  const angle = (i / corners - 0.25) * Math.PI * 2;
  return [50 * Math.cos(angle), 50 * Math.sin(angle), radius];
}));

/** The same picture in all four quarters, given from the top to the right. */
const quarters = (corners: readonly Point[]): Point[] => [0, 1, 2, 3].flatMap((turns) => corners.map(([x, y]): Point => {
  let at: Point = [x, y];
  for (let i = 0; i < turns; i += 1) at = [100 - at[1], at[0]];
  return at;
}));

// ----- from an outline to 96 points -----

const POINTS = 96;
/** A bend of more than this is a corner, which always gets a point of its own. */
const SHARP = Math.PI / 9;
/** Two points of an outline this close, in percent, may be one corner. */
const CLOSE = 1;
/** How much a straight stretch counts beside a bent one, when the points are shared out. */
const STRAIGHT = 0.06;

/** Stretched until it reaches all four edges. */
function filled(points: readonly Point[]): Point[] {
  const [xs, ys] = [points.map((point) => point[0]), points.map((point) => point[1])];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return points.map(([x, y]) => [((x - left) / (right - left)) * 100, ((y - top) / (bottom - top)) * 100]);
}

/** The place on the outline straight to the right (0), below (1), to the left (2) or above (3) the middle, as a point of the outline itself. */
function pinned(points: Point[], side: 0 | 1 | 2 | 3): Point {
  const across = side % 2 === 0 ? 1 : 0;
  const outward = side < 2 ? 1 : -1;
  for (let i = 0; i < points.length; i += 1) {
    const [a, b] = [points[i]!, points[(i + 1) % points.length]!];
    const [from, to] = [a[across] - 50, b[across] - 50];
    if (from * to > 0 || from === to) continue;
    const at = from / (from - to);
    const cut: Point = [a[0] + (b[0] - a[0]) * at, a[1] + (b[1] - a[1]) * at];
    if ((cut[1 - across]! - 50) * outward <= 0) continue;
    for (const near of [a, b]) if (Math.hypot(near[0] - cut[0], near[1] - cut[1]) < 0.05) return near;
    points.splice(i + 1, 0, cut);
    return cut;
  }
  throw new Error('An outline has to go round the middle');
}

/** The bend at every point, above zero when it turns right. */
const bends = (points: readonly Point[]): number[] => points.map((point, i) => {
  const [before, after] = [points[(i + points.length - 1) % points.length]!, points[(i + 1) % points.length]!];
  const [a, b] = [Math.atan2(point[1] - before[1], point[0] - before[0]), Math.atan2(after[1] - point[1], after[0] - point[0])];
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
});

/**
 * Chooses 96 points on an outline. The four places straight right, below, left and above the middle are always a quarter
 * of the points apart, so any two shapes lie the same way round and a morph never turns inside out; corners keep a point
 * of their own, and between them more points go where the outline bends more.
 */
function chosen(outline: readonly Point[]): Point[] {
  const points = filled(outline);
  const quarter = ([0, 1, 2, 3] as const).map((side) => pinned(points, side));
  const start = points.indexOf(quarter[0]!);
  const round = [...points.slice(start), ...points.slice(0, start)];
  const n = round.length;
  const bend = bends(round);
  const length = round.map(([x, y], i) => Math.hypot(round[(i + 1) % n]![0] - x, round[(i + 1) % n]![1] - y));
  // A corner may fall between two points of a fine outline and then shows as two half bends close together: the larger of the two is the corner.
  const corner = bend.map((own, i) => {
    const near = [(i + n - 1) % n, i].map((side, k) => (length[side]! < CLOSE ? bend[k === 0 ? side : (i + 1) % n]! : 0));
    if (Math.abs(own) < Math.abs(near[0]!) || Math.abs(own) <= Math.abs(near[1]!)) return false;
    return Math.max(...[0, ...near].map((other) => Math.abs(own + other))) > SHARP;
  });
  const curve = bend.map((own, i) => (Math.abs(own) > SHARP / 2 ? 0 : (2 * Math.abs(own)) / (length[i]! + length[(i + n - 1) % n]!)));
  const pace: number[] = [0];
  for (let i = 0; i < n; i += 1) pace.push(pace[i]! + length[i]! * (STRAIGHT + Math.sqrt((curve[i]! + curve[(i + 1) % n]!) / 2)));

  const picked: Point[] = [];
  const pins = [...quarter.map((point) => round.indexOf(point)), n];
  for (let side = 0; side < 4; side += 1) {
    const [from, to] = [pins[side]!, pins[side + 1]!];
    const share = (POINTS / 4) / (pace[to]! - pace[from]!);
    const marks = corner.flatMap((is, i) => (is && i > from && i < to ? [{ at: i, index: Math.round((pace[i]! - pace[from]!) * share) }] : []));
    // Every corner a place of its own, in order, and none on the pins at both ends.
    marks.forEach((mark, i) => { mark.index = Math.max(mark.index, i === 0 ? 1 : marks[i - 1]!.index + 1); });
    marks.reverse().forEach((mark, i) => { mark.index = Math.min(mark.index, i === 0 ? POINTS / 4 - 1 : marks[i - 1]!.index - 1); });
    const stops = [{ at: from, index: 0 }, ...marks.reverse(), { at: to, index: POINTS / 4 }];
    for (let k = 0; k + 1 < stops.length; k += 1) {
      const [a, b] = [stops[k]!, stops[k + 1]!];
      let i = a.at;
      for (let index = a.index; index < b.index; index += 1) {
        const target = pace[a.at]! + ((pace[b.at]! - pace[a.at]!) * (index - a.index)) / (b.index - a.index);
        while (i + 1 < b.at && pace[i + 1]! <= target) i += 1;
        const [here, next] = [round[i]!, round[(i + 1) % n]!];
        const along = (target - pace[i]!) / (pace[i + 1]! - pace[i]!);
        picked.push([here[0] + (next[0] - here[0]) * along, here[1] + (next[1] - here[1]) * along]);
      }
    }
  }
  return filled(picked);
}

const written = (points: readonly Point[]): string => `polygon(${points.map(([x, y]) => `${x.toFixed(2)}% ${y.toFixed(2)}%`).join(',')})`;

// ----- the shapes -----

/** Every shape, as the way to draw it: nothing is worked out until somebody asks for it. */
const DRAWN = {
  'circle': () => blobPolygon(0, 0),
  'square': () => sides([[0, 0, 18], [100, 0, 18], [100, 100, 18], [0, 100, 18]]),
  'slanted': () => sides([[20, 0, 16], [100, 0, 16], [80, 100, 16], [0, 100, 16]]),
  'arch': () => sides([[0, 0, 50], [100, 0, 50], [100, 100, 14], [0, 100, 14]]),
  'semicircle': () => sides([[0, 0, 50], [100, 0, 50], [100, 60, 10], [0, 60, 10]]),
  'oval': () => leaning(0.62),
  'pill': () => sides([[64, 0, 32], [100, 36, 32], [36, 100, 32], [0, 64, 32]]),
  'triangle': () => sides([[50, 0, 12], [100, 88, 12], [0, 88, 12]]),
  'arrow': () => sides([[50, 0, 9], [100, 100, 9], [50, 76, 14], [0, 100, 9]]),
  'fan': () => sides([[0, 0, 13], [100, 0, 87], [100, 100, 13], [0, 100, 13]]),
  'diamond': () => sides([[50, 0, 12], [100, 50, 12], [50, 100, 12], [0, 50, 12]]),
  'clamshell': () => together([[[50, 92, 10], [-2, 40, 19]], [[50, 92, 10], [22, 22, 19]], [[50, 92, 10], [50, 15, 19]], [[50, 92, 10], [78, 22, 19]], [[50, 92, 10], [102, 40, 19]]]),
  'pentagon': () => even(5, 10),
  'gem': () => sides([[24, 0, 7], [76, 0, 7], [100, 34, 7], [50, 100, 7], [0, 34, 7]]),
  'sunny': () => star(8, 0.8, 4, 8),
  'very-sunny': () => star(8, 0.62, 4, 4),
  'cookie-4': () => waves(4, 0.1, 45),
  'cookie-6': () => waves(6, 0.07),
  'cookie-7': () => waves(7, 0.06, -90),
  'cookie-9': () => waves(9, 0.055, -90),
  'cookie-12': () => blobPolygon(12, 0.05),
  'clover-4': () => blobPolygon(4, 0.13),
  'clover-8': () => around((angle) => 0.82 + 0.18 * Math.abs(Math.cos(4 * angle))),
  'burst': () => star(12, 0.74),
  'soft-burst': () => star(12, 0.74, 3, 3),
  'boom': () => star(16, 0.56),
  'soft-boom': () => star(16, 0.62, 2, 1),
  'flower': () => blobPolygon(8, 0.08),
  'puffy': () => together([[[20, 68, 20], [76, 64, 24]], [[32, 42, 20]], [[59, 32, 27]]]),
  'puffy-diamond': () => together([[[50, 20, 20]], [[80, 50, 20]], [[50, 80, 20]], [[20, 50, 20]], [[31, 31, 14]], [[69, 31, 14]], [[69, 69, 14]], [[31, 69, 14]]]),
  'ghostish': () => together([[[38, 38, 38], [62, 38, 38]], [[16.7, 50, 16.7], [16.7, 83.3, 16.7]], [[50, 50, 16.7], [50, 83.3, 16.7]], [[83.3, 50, 16.7], [83.3, 83.3, 16.7]]]),
  'pixel-circle': () => quarters([[65, 0], [65, 8], [80, 8], [80, 20], [92, 20], [92, 35], [100, 35]]),
  'pixel-triangle': () => sides([[40, 0], [60, 0], [60, 20], [70, 20], [70, 40], [80, 40], [80, 60], [90, 60], [90, 80], [100, 80], [100, 100], [0, 100], [0, 80], [10, 80], [10, 60], [20, 60], [20, 40], [30, 40], [30, 20], [40, 20]]),
  'bun': () => together([[[27, 27, 27], [73, 27, 27]], [[27, 73, 27], [73, 73, 27]]]),
  'heart': () => together([[[27, 27, 27], [50, 88, 8]], [[73, 27, 27], [50, 88, 8]]]),
} as const satisfies Readonly<Record<string, () => string | Point[]>>;

export type ShapeName = keyof typeof DRAWN;
export const SHAPE_NAMES: readonly ShapeName[] = Object.freeze(Object.keys(DRAWN) as ShapeName[]);

const texts = new Map<ShapeName, string>();

/** A shape as a CSS polygon of 96 points that reaches all four edges; worked out the first time somebody asks for it. */
export function shapeText(name: ShapeName): string {
  let text = texts.get(name);
  if (text === undefined) {
    const drawn = DRAWN[name]();
    text = typeof drawn === 'string' ? drawn : written(chosen(drawn));
    texts.set(name, text);
  }
  return text;
}

/** What a tile is cut to: the shape, but a pill gets fully rounded ends. Its polygon, stretched with a wide tile, would not. */
export const tileShapeText = (name: ShapeName): string => (name === 'pill' ? 'inset(0 round 999px)' : shapeText(name));

/** The four shapes of the design system, as CSS custom properties. */
export const SHAPE_TOKENS: Readonly<Record<string, string>> = Object.freeze({
  get '--shape-circle'() { return shapeText('circle'); },
  get '--shape-cookie'() { return shapeText('cookie-12'); },
  get '--shape-clover'() { return shapeText('clover-4'); },
  get '--shape-flower'() { return shapeText('flower'); },
});

// ----- the room in a shape -----

/** How much to stay away from each side of a tile to be wholly within its shape, in whole percents. */
export type Room = readonly [left: number, top: number, right: number, bottom: number];

const CELLS = 100;
const rooms = new Map<ShapeName, Room>();

/** Which squares of one percent lie wholly within a shape. */
function insideOf(points: readonly Point[]): boolean[][] {
  // Per column the heights at which the outline goes in and out, taken over the whole width of the column.
  return Array.from({ length: CELLS }, (_, x) => {
    const column = Array.from({ length: CELLS }, () => false);
    const middles: number[] = [];
    const touched = Array.from({ length: CELLS }, () => false);
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length]!;
      const [left, right] = a[0] <= b[0] ? [a, b] : [b, a];
      const heightAt = (at: number): number => left[1] + ((at - left[0]) / (right[0] - left[0])) * (right[1] - left[1]);
      if (left[0] <= x + 0.5 && right[0] > x + 0.5) middles.push(heightAt(x + 0.5));
      // The stretch of this side that runs through the inside of the column.
      const [from, to] = [Math.max(left[0], x), Math.min(right[0], x + 1)];
      if (from > to || right[0] <= x || left[0] >= x + 1) return;
      const [one, two] = left[0] === right[0] ? [a[1], b[1]] : [heightAt(from), heightAt(to)];
      for (let y = Math.floor(Math.min(one, two)); y < Math.max(one, two); y += 1) if (y >= 0 && y < CELLS) touched[y] = true;
    });
    middles.sort((a, b) => a - b);
    for (let y = 0; y < CELLS; y += 1) column[y] = !touched[y] && middles.filter((at) => at < y + 0.5).length % 2 === 1;
    return column;
  });
}

/**
 * The largest rectangle of squares that all lie within, at least `least` wide and high; the widest of two that are as
 * large, then the one nearest the middle. `inside` holds a hundred columns of a hundred squares of one percent.
 */
export function largestRoom(inside: readonly (readonly boolean[])[], least = 1): Room | null {
  let best: Room | null = null;
  let [area, wide, aside] = [0, 0, 0];
  for (let left = 0; left < CELLS; left += 1) {
    const rows = Array.from({ length: CELLS }, () => true);
    for (let right = left; right < CELLS; right += 1) {
      let top = 0;
      for (let y = 0; y <= CELLS; y += 1) {
        if (y < CELLS && (rows[y] &&= inside[right]![y]!)) continue;
        const width = right - left + 1;
        const own = width * (y - top);
        if (width >= least && y - top >= least && own >= area) {
          const off = Math.abs(left + right + 1 - CELLS) + Math.abs(top + y - CELLS);
          if (own > area || width > wide || (width === wide && off < aside)) {
            best = [left, top, CELLS - 1 - right, CELLS - y];
            [area, wide, aside] = [own, width, off];
          }
        }
        top = y + 1;
      }
    }
  }
  return best;
}

const pointsOf = (text: string): Point[] => text.slice('polygon('.length, -1).split(',').map((point) => {
  const [x, y] = point.split(' ').map(parseFloat);
  return [x!, y!];
});

/**
 * The room in a tile cut to a shape: the largest rectangle that lies wholly within it. It stretches with the tile as the
 * shape does. A pill has fully rounded ends of the short side, so what fits in a circle fits in it at any proportions.
 */
export function shapeRoom(name: ShapeName): Room {
  let room = rooms.get(name);
  if (!room) {
    room = largestRoom(insideOf(pointsOf(shapeText(name === 'pill' ? 'circle' : name))))!;
    rooms.set(name, room);
  }
  return room;
}

const wideRooms = new Map<string, Room>();

/**
 * The room for what has to be `high` percent high, such as a name over a state in a low tile: the widest rectangle of at
 * least that height that lies wholly within the shape, and of those the highest, nearest the middle. Where there is none,
 * the largest one.
 */
export function wideRoom(name: ShapeName, high: number): Room {
  const key = `${name} ${high}`;
  let room = wideRooms.get(key);
  if (!room) {
    const inside = insideOf(pointsOf(shapeText(name === 'pill' ? 'circle' : name)));
    let [wide, tall, aside] = [0, 0, 0];
    for (let left = 0; left < CELLS; left += 1) {
      const rows = Array.from({ length: CELLS }, () => true);
      for (let right = left; right < CELLS; right += 1) {
        let top = 0;
        for (let y = 0; y <= CELLS; y += 1) {
          if (y < CELLS && (rows[y] &&= inside[right]![y]!)) continue;
          const own = [right - left + 1, y - top, -Math.abs(left + right + 1 - CELLS) - Math.abs(top + y - CELLS)] as const;
          if (own[1] >= high && (own[0] - wide || own[1] - tall || own[2] - aside) > 0) {
            room = [left, top, CELLS - 1 - right, CELLS - y];
            [wide, tall, aside] = own;
          }
          top = y + 1;
        }
      }
    }
    room ??= shapeRoom(name);
    wideRooms.set(key, room);
  }
  return room;
}
