import { HAIR, holds, overlap, type Rect, type Size, type Spot2 } from './geometry';

// Where everything that can be in the way of something else stands, in pixels. An alarm goes first and always has a place,
// then the words of a real state, then the names of the points and those of the rooms; a name that would touch something is
// left out.

interface Standing { id: string; at: Spot2 }

/**
 * A point as it stands on the screen. `touch`: what is touched of it, with the whole pill of a value. `real`: how large the
 * words of its real state are, and `label` its name or what somebody wrote in place of that, or null without them. `foot`:
 * how far below `at` ends what is seen of it; absent is the end of `touch`. `room`: what its words stay in, when they fit.
 */
export interface PlacedPoint { id: string; at: Spot2; touch: Rect; alarm: boolean; real: Size | null; label: Size | null; foot?: number; room?: Rect }
export interface Bundle { ids: string[]; at: Spot2 }

const inOrder = (a: Standing, b: Standing): number => a.at.y - b.at.y || a.at.x - b.at.x || (a.id < b.id ? -1 : 1);
const between = (least: number, most: number, value: number): number => Math.max(least, Math.min(most, value));

/** The rectangle around all of these. */
function around(rects: readonly Rect[]): Rect {
  const [x, y] = [Math.min(...rects.map((rect) => rect.x)), Math.min(...rects.map((rect) => rect.y))];
  return { x, y, w: Math.max(...rects.map((rect) => rect.x + rect.w)) - x, h: Math.max(...rects.map((rect) => rect.y + rect.h)) - y };
}

function middleOf(all: readonly Standing[]): Spot2 {
  const { x, y, w, h } = around(all.map(({ at }) => ({ ...at, w: 0, h: 0 })));
  return { x: x + w / 2, y: y + h / 2 };
}

/**
 * Everything in groups: what stands closer together than `apart` is in one, and so is what comes that close to the middle of
 * a group. The groups, and what is in them, always come in the same order.
 */
function groupsOf<T extends Standing>(all: readonly T[], apart: number): { of: T[]; middle: Spot2 }[] {
  const close = (a: Spot2, b: Spot2): boolean => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < apart;
  const groups = [...all].sort(inOrder).map((one) => ({ of: [one], middle: one.at }));
  for (let grew = true; grew;) {
    grew = false;
    for (let i = 0; i < groups.length; i += 1) {
      for (let j = i + 1; j < groups.length; j += 1) {
        const [group, other] = [groups[i]!, groups[j]!];
        if (!close(group.middle, other.middle) && !group.of.some((a) => other.of.some((b) => close(a.at, b.at)))) continue;
        group.of.push(...other.of);
        group.middle = middleOf(group.of);
        groups.splice(j, 1);
        j -= 1;
        // the middle has moved, so what was looked at before can be close now
        grew = true;
      }
    }
  }
  return groups.map(({ of, middle }) => ({ of: of.sort(inOrder), middle }));
}

/** The points that stand too close to each other to touch each of them. An alarm is never in one. */
export const bundlesOf = (points: readonly PlacedPoint[], apart: number): Bundle[] =>
  groupsOf(points.filter(({ alarm }) => !alarm), apart).filter(({ of }) => of.length > 1).map(({ of, middle }) => ({ ids: of.map(({ id }) => id), at: middle }));

/**
 * `inside`: the straight part of a room, where its name looks first. `whole`: all of a room that is not straight: the
 * rectangle around it, and whether a rectangle lies within its walls.
 */
export interface NamedRoom { id: string; inside: Rect; name: Size; whole?: { box: Rect; within: (rect: Rect) => boolean } }

/**
 * `points`: whatever can be touched, a bundle too. `lines`: furniture and lines, of which a line is a thin rectangle; only
 * the name of a room keeps clear of them, as long as there is room for it elsewhere. `alarms`: the labels of the alarms,
 * which have their place already. `area`: what can be seen; `gap`: what stays free around a name.
 */
export interface NameInput {
  points: readonly PlacedPoint[]; rooms: readonly NamedRoom[]; lines: readonly Rect[]; alarms: readonly Rect[]; area: Rect; gap: number;
}

/** The corners of a room for its name, in the order in which they are tried, and then its middle. */
function placesIn({ x, y, w, h }: Rect, name: Size, gap: number): Rect[] {
  if (w < name.w + 2 * gap || h < name.h + 2 * gap) return [];
  const [left, right, top, bottom] = [x + gap, x + w - gap - name.w, y + gap, y + h - gap - name.h];
  return [[left, top], [right, top], [left, bottom], [right, bottom], [(left + right) / 2, (top + bottom) / 2]].map(([at, down]) => ({ x: at!, y: down!, ...name }));
}

function shared(a: Rect, b: Rect): Rect {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
}

/** How far apart the places are that a name is tried on in a room that is not straight. */
const STRIDE = 8;

/**
 * The first place for a name that touches nothing of `taken`, row by row from the top, in a room as far as it is seen. Only
 * where it begins against the wall, or right after something that is in the way, is looked at: the first free place is always
 * one of those. Beside a wall that is not straight that is not so, and there every few pixels are.
 */
function firstIn(box: Rect, name: Size, taken: readonly Rect[], gap: number, within?: (rect: Rect) => boolean): Rect | null {
  const [left, top, right, bottom] = [box.x + gap, box.y + gap, box.x + box.w - gap - name.w, box.y + box.h - gap - name.h];
  if (right < left || bottom < top) return null;
  const startsFrom = (first: number, last: number, after: readonly number[]): number[] => {
    const steps = within ? Array.from({ length: Math.floor((last - first) / STRIDE) }, (_, i) => first + (i + 1) * STRIDE) : [];
    return [first, ...after.map((end) => end + gap), ...steps].filter((at) => at >= first && at <= last).sort((a, b) => a - b);
  };
  for (const y of startsFrom(top, bottom, taken.map((other) => other.y + other.h))) {
    const beside = taken.filter((other) => y < other.y + other.h + gap - HAIR && other.y < y + name.h + gap - HAIR);
    for (const x of startsFrom(left, right, beside.map((other) => other.x + other.w))) {
      const rect = { x, y, ...name };
      if (!beside.some((other) => overlap(rect, other, gap)) && (!within || within(rect))) return rect;
    }
  }
  return null;
}

/** Where every name stands; one that is not in it has no place. `real:` before an id for the words of a real state. */
export function placeNames({ points, rooms, lines, alarms, area, gap }: NameInput): Map<string, Rect> {
  const places = new Map<string, Rect>();
  const free = (rect: Rect, own: string): boolean => holds(area, rect)
    && !points.some(({ id, touch }) => id !== own && overlap(rect, touch, gap)) && ![...alarms, ...places.values()].some((other) => overlap(rect, other, gap));
  /** In the middle of the point, and moved along when that goes over a wall of its room or the edge. */
  const across = ({ at, room }: PlacedPoint, { w }: Size): number => {
    const x = room && w <= room.w ? between(room.x, room.x + room.w - w, at.x - w / 2) : at.x - w / 2;
    return between(area.x, area.x + area.w - w, x);
  };
  /** For more than half of its height in another room than its point. */
  const elsewhere = (rect: Rect, { room }: PlacedPoint): boolean => room !== undefined && rooms.some(({ inside }) => {
    const { w, h } = inside === room ? { w: 0, h: 0 } : shared(rect, inside);
    return w > HAIR && h > rect.h / 2;
  });
  const footOf = ({ at, touch, foot }: PlacedPoint): number => foot ?? touch.y + touch.h - at.y;
  const seen = points.filter(({ at }) => holds(area, { ...at, w: 0, h: 0 }));

  for (const point of seen) {
    const { id, at, real } = point;
    if (!real) continue;
    // above it when it stands too low, such as a door in the lowest wall
    const word = [at.y + footOf(point) + gap, at.y - footOf(point) - gap - real.h].map((y) => ({ x: across(point, real), y, ...real })).find((rect) => free(rect, id));
    if (word) places.set(`real:${id}`, word);
  }
  for (const point of seen) {
    const { id, at, real, label } = point;
    const word = places.get(`real:${id}`);
    // a name never stands where its real state should have been
    if (!label || (real && !word)) continue;
    const under = word && word.y > at.y ? word.y + word.h + gap : at.y + footOf(point) + gap;
    const over = (word && word.y < at.y ? word.y : at.y - footOf(point)) - gap - label.h;
    // above it only when it would be read as something of the room below
    const own = [under, ...(point.room ? [over] : [])].map((y) => ({ x: across(point, label), y, ...label })).find((rect, i, [first]) => (i === 0 || elsewhere(first!, point)) && !elsewhere(rect, point) && free(rect, id));
    if (own) places.set(id, own);
  }
  for (const { id, inside, name, whole } of rooms) {
    const [room, box] = [shared(inside, area), shared(whole?.box ?? inside, area)];
    if (box.w < name.w || box.h < name.h) continue;
    const near = [...points.map(({ touch }) => touch), ...alarms, ...places.values()].filter((other) => overlap(box, other, gap));
    const drawn = lines.filter((other) => overlap(box, other, gap));
    const corners = placesIn(room, name, gap);
    const corner = (off: number | null): Rect | undefined => corners.find((rect) => !near.some((other) => overlap(rect, other, gap)) && (off === null || !drawn.some((other) => overlap(rect, other, off))));
    // the corners first, then those right against furniture, then anywhere, and only then over furniture
    const place = corner(gap) ?? corner(0) ?? firstIn(box, name, [...near, ...drawn], gap, whole?.within) ?? corner(null) ?? firstIn(box, name, near, gap, whole?.within);
    if (place) places.set(id, place);
  }
  return places;
}

/** `line`: from the mark to within the label, null when it stands right beside it. `below`: in a row under the drawing. */
export interface AlarmPlace { id: string; at: Rect; line: readonly [from: Spot2, to: Spot2] | null; where: 'beside' | 'free' | 'below' }

/**
 * `label`: as large as it is to touch. `touches`: what is touched of everything else, not of what the alarms are of. `mark`:
 * how large the mark of an alarm is, with its ring.
 */
export interface AlarmInput { marks: readonly { id: string; at: Spot2; label: Size }[]; touches: readonly Rect[]; area: Rect; gap: number; mark: number }

/** How far apart the places are that are tried when nothing beside a mark is free. */
const STEP = 12;

/** Where something this long can begin on a line, the place whose middle is nearest to `to` first. */
function startsOn(from: number, room: number, long: number, to: number): number[] {
  const starts: number[] = [];
  for (let at = from; at + long <= from + room + HAIR; at += STEP) starts.push(at);
  const off = (at: number): number => Math.abs(at + long / 2 - to);
  return starts.sort((a, b) => off(a) - off(b));
}

/**
 * The place of this size in the area that touches nothing of `taken` and is nearest to `from`: by its edge, and then by its
 * middle. A row is only looked at while something nearer can still be in it, and with only what stands at its height.
 */
function nearestIn(area: Rect, { w, h }: Size, from: Spot2, taken: readonly Rect[], gap: number): Rect | null {
  const [columns, rows] = [startsOn(area.x, area.w, w, from.x), startsOn(area.y, area.h, h, from.y)];
  let best: { rect: Rect; edge: number; middle: number } | null = null;
  for (const y of rows) {
    const down = between(y, y + h, from.y) - from.y;
    if (best && Math.abs(down) > best.edge) break;
    // what a place in this row would touch, for each of those from where to where it would begin then: the same as `overlap`
    // says, but on a full plan that is asked thousands of times
    const [begins, ends]: [number[], number[]] = [[], []];
    for (const other of taken) {
      if (!(y < other.y + other.h + gap - HAIR && other.y < y + h + gap - HAIR)) continue;
      begins.push(other.x - w - gap + HAIR);
      ends.push(other.x + other.w + gap - HAIR);
    }
    const covers = (at: number): boolean => { for (let i = 0; i < begins.length; i += 1) if (at > begins[i]! && at < ends[i]!) return true; return false; };
    // the first of a row is the nearest in it, and one further away than the best so far need not be looked at
    const most: number = best === null ? Infinity : best.edge ** 2 + HAIR - down ** 2;
    const x: number | undefined = columns.find((at) => (between(at, at + w, from.x) - from.x) ** 2 > most || !covers(at));
    if (x === undefined) continue;
    const [edge, middle] = [Math.hypot(between(x, x + w, from.x) - from.x, down), Math.hypot(x + w / 2 - from.x, y + h / 2 - from.y)];
    if (!best || edge < best.edge || (edge === best.edge && middle < best.middle)) best = { rect: { x, y, w, h }, edge, middle };
  }
  return best && best.rect;
}

/** Labels in one row, each as near above or under its own mark as the others let it. */
function rowOf(labels: readonly { at: Spot2; label: Size }[], area: Rect, gap: number): number[] {
  const starts: number[] = [];
  labels.forEach(({ at, label }, i) => starts.push(Math.max(at.x - label.w / 2, i === 0 ? area.x : starts[i - 1]! + labels[i - 1]!.label.w + gap)));
  let end = area.x + area.w;
  for (let i = labels.length - 1; i >= 0; i -= 1) {
    starts[i] = Math.max(area.x, Math.min(starts[i]!, end - labels[i]!.label.w));
    end = starts[i]! - gap;
  }
  return starts;
}

/**
 * Where the label of every alarm stands. Each of them has a place, and none is over a point, a mark or another label. Alarms
 * that stand closer together than a label is high are one pile, with a line to each mark: right beside them it could not be
 * told which label is of which.
 */
export function placeAlarms({ marks, touches, area, gap, mark }: AlarmInput): AlarmPlace[] {
  type Mark = (typeof marks)[number];
  const places = new Map<string, AlarmPlace>();
  const square = ({ at }: Mark): Rect => ({ x: at.x - mark / 2, y: at.y - mark / 2, w: mark, h: mark });
  const taken = [...touches, ...marks.map(square)];
  const free = (rect: Rect): boolean => holds(area, rect) && !taken.some((other) => overlap(rect, other, gap));
  const put = ({ id, at, label }: Mark, x: number, y: number, where: AlarmPlace['where'], line = true): void => {
    const rect = { x, y, ...label };
    // it ends on the middle line of the label, where its round ends do not leave it bare
    const [round, down] = [Math.min(label.w, label.h) / 2, y + label.h / 2];
    places.set(id, { id, at: rect, line: line ? [at, { x: between(x + round, x + label.w - round, at.x), y: down }] : null, where });
    taken.push(rect);
  };

  /** Right, left, above and under what they are of, moved along when that goes over the edge. */
  const beside = (of: Rect, { w, h }: Size): Rect[] => {
    const [across, down] = [between(area.x, area.x + area.w - w, of.x + of.w / 2 - w / 2), between(area.y, area.y + area.h - h, of.y + of.h / 2 - h / 2)];
    return [[of.x + of.w + gap, down], [of.x - gap - w, down], [across, of.y - gap - h], [across, of.y + of.h + gap]].map(([x, y]) => ({ x: x!, y: y!, w, h }));
  };

  const left: Mark[] = [];
  for (const { of, middle } of groupsOf(marks, Math.max(0, ...marks.map(({ label }) => label.h)))) {
    const pile: Size = { w: Math.max(...of.map(({ label }) => label.w)), h: of.reduce((sum, { label }) => sum + label.h, (of.length - 1) * gap) };
    const next = beside(around(of.map(square)), pile).find(free);
    const at = next ?? nearestIn(area, pile, middle, taken, gap);
    if (at) {
      let { y } = at;
      for (const one of of) {
        put(one, between(at.x, at.x + at.w - one.label.w, middle.x - one.label.w / 2), y, next && of.length === 1 ? 'beside' : 'free', !next || of.length > 1);
        y += one.label.h + gap;
      }
      continue;
    }
    for (const one of of) {
      const alone = of.length > 1 ? nearestIn(area, one.label, one.at, taken, gap) : null;
      if (alone) put(one, alone.x, alone.y, 'free');
      else left.push(one);
    }
  }

  left.sort((a, b) => a.at.x - b.at.x || inOrder(a, b));
  // what stands on the lowest wall reaches over it
  const lowest = around([area, ...marks.map(square), ...touches.filter((touch) => overlap(area, touch))]);
  let y = lowest.y + lowest.h + gap;
  while (left.length > 0) {
    let [count, width] = [1, left[0]!.label.w];
    while (count < left.length && width + gap + left[count]!.label.w <= area.w) width += gap + left[count++]!.label.w;
    const row = left.splice(0, count);
    rowOf(row, area, gap).forEach((x, i) => put(row[i]!, x, y, 'below'));
    y += Math.max(...row.map(({ label }) => label.h)) + gap;
  }
  return marks.map(({ id }) => places.get(id)!);
}

export type Edge = 'left' | 'right' | 'top' | 'bottom';
const EDGES: readonly Edge[] = ['left', 'right', 'top', 'bottom'];

/** The alarms that are out of view: one label at each edge they lie beyond, in a corner the edge they are furthest beyond. */
export function edgeLabels(marks: readonly { id: string; at: Spot2 }[], area: Rect): { edge: Edge; ids: string[]; at: Spot2 }[] {
  const beyond = marks.map(({ id, at }) => {
    const off: Record<Edge, number> = { left: area.x - at.x, right: at.x - area.x - area.w, top: area.y - at.y, bottom: at.y - area.y - area.h };
    const edge = EDGES.reduce((most, one) => (off[one] > off[most] ? one : most));
    return { id, edge, far: off[edge], at: { x: between(area.x, area.x + area.w, at.x), y: between(area.y, area.y + area.h, at.y) } };
  }).filter(({ far }) => far > HAIR);
  return EDGES.flatMap((edge) => {
    const there = beyond.filter((one) => one.edge === edge).sort(inOrder);
    return there.length > 0 ? [{ edge, ids: there.map(({ id }) => id), at: middleOf(there) }] : [];
  });
}

/** `label`: as large as it is to touch, and where it stands across from its edge. */
export interface EdgeInput { edges: readonly { edge: Edge; at: Spot2; label: Rect }[]; touches: readonly Rect[]; area: Rect; gap: number }

/**
 * Where along its own edge the middle of each label is, so that it covers nothing: as near as can be to where its alarms are.
 * Without such a place it is where it covers no other label, and as little as can be of the rest. Only the places where it
 * begins or ends to touch something are looked at, for the nearest free one and the one that covers least are always among those.
 */
export function slideLabels({ edges, touches, area, gap }: EdgeInput): Map<Edge, number> {
  const places = new Map<Edge, number>();
  const labels: Rect[] = [];
  const has = (edge: Edge): number => edges.find((one) => one.edge === edge)?.label.h ?? -gap;
  for (const { edge, at, label } of edges) {
    const upright = edge === 'left' || edge === 'right';
    const long = upright ? label.h : label.w;
    // those at the sides leave the corners to one above or below
    const first = upright ? area.y + has('top') + gap : area.x + gap;
    const last = upright ? area.y + area.h - has('bottom') - gap - long : area.x + area.w - gap - long;
    // without room for that it stays in the middle of its edge
    const held = (start: number): number => (last < first ? (first + last) / 2 : between(first, last, start));
    const on = (start: number): Rect => (upright ? { ...label, y: start } : { ...label, x: start });
    const wanted = held((upright ? at.y : at.x) - long / 2);
    const near = [...labels, ...touches].filter((other) => overlap(upright ? { ...label, y: area.y, h: area.h } : { ...label, x: area.x, w: area.w }, other, gap));
    const starts = [wanted, ...near.flatMap((other) => {
      const [from, to] = upright ? [other.y, other.y + other.h] : [other.x, other.x + other.w];
      return [from - gap - long, from - long, from, to - long, to, to + gap];
    }).map(held)].sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted));
    const covers = (start: number, others: readonly Rect[]): number => others.reduce((sum, other) => { const { w, h } = shared(on(start), other); return sum + Math.max(0, w) * Math.max(0, h); }, 0);
    const least = (from: readonly number[], others: readonly Rect[]): number[] => {
      const each = from.map((start) => covers(start, others));
      return from.filter((_, i) => each[i]! <= Math.min(...each) + HAIR);
    };
    const start = starts.find((one) => !near.some((other) => overlap(on(one), other, gap))) ?? least(least(starts, labels), touches)[0]!;
    places.set(edge, start + long / 2);
    labels.push(on(start));
  }
  return places;
}
