import { rustigExpressive } from './rustig-expressive';

/** A movement: how long it takes, its curve, and a plain curve for a browser that does not know `linear()`. */
export interface SpringCurve { ms: number; curve: string; plain: string }

/** The plain curve that does not go past its end; the theme has it for colours and light. */
const CALM = 'cubic-bezier(.34,.8,.34,1)';
/** A spring that gets further than this gets a plain curve that goes past its end too. */
const SEEN = 1.02;

/** How far the loosest spring goes past its end. */
const FURTHEST = 0.34;
/** So close to its end a spring counts as at rest. */
const REST = 0.004;
/** At most this many points: two numbers each, but one for the first and the last. */
const MOST_POINTS = 21;
const MOST_SIGNS = 200;

const share = (percent: number): number => (Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) / 100 : 0);
const short = (value: number): string => value.toFixed(3).replace(/\.?0+$/, '').replace(/^0\./, '.');

/** Where a damped spring let go at 0 is after some seconds, on its way to 1. */
function springAt(past: number, speed: number): (seconds: number) => number {
  if (past === 0) return (seconds) => 1 - Math.exp(-speed * seconds) * (1 + speed * seconds);
  const log = -Math.log(past);
  const ratio = log / Math.hypot(Math.PI, log);
  const [decay, swing] = [ratio * speed, Math.sqrt(1 - ratio * ratio) * speed];
  return (seconds) => 1 - Math.exp(-decay * seconds) * (Math.cos(swing * seconds) + (decay / swing) * Math.sin(swing * seconds));
}

/**
 * The movement of a spring with this much bounce and damping, both from 0 to 100. Bounce lets it go past its end and
 * makes it quicker, damping holds it back; without bounce or fully damped it goes straight to its end.
 */
export function springCurve(bounce: number, damping: number): SpringCurve {
  const [loose, held] = [share(bounce), share(damping)];
  const past = FURTHEST * loose * (1 - held);
  const at = springAt(past, 17 + 4 * loose - 5 * held);
  let ms = 1200;
  while (ms > 200 && Math.abs(at((ms - 1) / 1000) - 1) < REST) ms -= 1;

  // Looked at on every whole percent of its time; a point that lies on the line between its neighbours is left out.
  const values = Array.from({ length: 101 }, (_, i) => (i === 0 ? 0 : i === 100 ? 1 : at((i / 100) * (ms / 1000))));
  const furthest = values.indexOf(Math.max(...values));
  const kept = [...new Set([0, furthest, 100])].sort((a, b) => a - b);
  const text = (): string => `linear(${kept.map((i) => (i === 0 || i === 100 ? short(values[i]!) : `${short(values[i]!)} ${i}%`)).join(',')})`;
  let curve = text();
  while (kept.length < MOST_POINTS) {
    let [worst, off] = [0, 0.001];
    for (let k = 0; k + 1 < kept.length; k += 1) {
      const [from, to] = [kept[k]!, kept[k + 1]!];
      for (let i = from + 1; i < to; i += 1) {
        const own = Math.abs(values[i]! - (values[from]! + ((values[to]! - values[from]!) * (i - from)) / (to - from)));
        if (own > off) [worst, off] = [i, own];
      }
    }
    if (worst === 0) break;
    kept.push(worst);
    kept.sort((a, b) => a - b);
    const longer = text();
    if (longer.length > MOST_SIGNS) break;
    curve = longer;
  }
  return { ms, curve, plain: Number(values[furthest]!.toFixed(3)) > SEEN ? rustigExpressive.system['easing-spatial']! : CALM };
}

/** Whether this browser knows a curve of points, `linear()`. */
export const knowsLinear = (): boolean => typeof CSS !== 'undefined' && typeof CSS?.supports === 'function' && CSS.supports('transition-timing-function', 'linear(0, 1)');
