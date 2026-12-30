import type { HistorySeries } from '../homey/client';

type Point = HistorySeries['points'][number];

/**
 * At most two points per pixel of `width`: per stretch of time the lowest and the highest, in their order, so a peak
 * stays. A stretch with only empty points stays one empty point, so a gap stays a gap.
 */
export function reduce(points: readonly Point[], width: number): Point[] {
  const slots = Math.max(1, Math.floor(width));
  if (points.length <= slots * 2) return [...points];
  const first = points[0]!.at;
  const span = points.at(-1)!.at - first || 1;
  const result: Point[] = [];
  let slot = -1;
  let low: Point | null = null;
  let high: Point | null = null;
  let empty: Point | null = null;
  const flush = (): void => {
    if (low && high) result.push(...(low === high ? [low] : low.at <= high.at ? [low, high] : [high, low]));
    else if (empty) result.push(empty);
    low = high = empty = null;
  };
  for (const point of points) {
    const at = Math.min(slots - 1, Math.floor(((point.at - first) / span) * slots));
    if (at !== slot) { flush(); slot = at; }
    if (point.value === null) { empty ??= point; continue; }
    if (!low || point.value < low.value!) low = point;
    if (!high || point.value > high.value!) high = point;
  }
  flush();
  return result;
}

/**
 * A series as a calm line of about `steps` points: of each stretch of time the one that stands out most between those beside
 * it, so that a peak stays and what trembles does not. Where nothing was measured for longer than one such step it breaks.
 */
export function outline(series: HistorySeries, steps: number): HistorySeries {
  const { start, end, step, points } = series;
  const slot = (end - start) / Math.max(1, Math.floor(steps));
  const parts: { at: number; value: number }[][] = [];
  for (const { at, value } of points) {
    if (value === null) continue;
    const before = parts.at(-1)?.at(-1);
    if (before && at - before.at <= Math.max(slot, step * 1.5)) parts.at(-1)!.push({ at, value });
    else parts.push([{ at, value }]);
  }
  const drawn = parts.map((part): Point[] => {
    const last = part.at(-1)!;
    const slots: { at: number; value: number }[][] = [];
    for (const point of part.slice(1, -1)) (slots[Math.floor((point.at - part[0]!.at) / slot)] ??= []).push(point);
    const filled = [...slots.filter(Boolean), [last]];
    const kept = [part[0]!];
    filled.slice(0, -1).forEach((all, i) => {
      const [from, next] = [kept.at(-1)!, filled[i + 1]!];
      const to = { at: next.reduce((sum, { at }) => sum + at, 0) / next.length, value: next.reduce((sum, { value }) => sum + value, 0) / next.length };
      const out = ({ at, value }: { at: number; value: number }): number => Math.abs((from.at - to.at) * (value - from.value) - (from.at - at) * (to.value - from.value));
      kept.push(all.reduce((most, point) => (out(point) > out(most) ? point : most)));
    });
    return part.length > 1 ? [...kept, last] : kept;
  });
  // an empty point breaks the line, and nothing else does
  return { ...series, step: 0, points: drawn.flatMap((part, i) => (i === 0 ? part : [{ at: part[0]!.at, value: null }, ...part])) };
}

/**
 * A series made thinner for `width` pixels, drawn as one line: what is kept may stand up to two pixels apart, so its
 * step grows to that, and only an empty point (or a longer jump) still breaks the line.
 */
export function reduceSeries(series: HistorySeries, width: number): HistorySeries {
  const slots = Math.max(1, Math.floor(width));
  if (series.points.length <= slots * 2) return series;
  return { ...series, step: Math.max(series.step, (2 * (series.end - series.start)) / slots), points: reduce(series.points, width) };
}
