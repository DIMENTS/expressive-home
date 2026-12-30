import { groundsOf, type Rgba } from './legible';
import { labOf, type Lab } from './oklab';

// How far a ground lies from an alarm and from a warning as the eye sees it: what colours that live are held to. The plain
// distance of `dangerStandsOut` says that numbers differ; between a dark orange and a dark red that is not enough.

const SIGNALS = ['--tile-alert-bg', '--tile-warn-bg'] as const;
/** The least distance in OKLab, and how much of its own colour a signal asks: the fuller it is, the more looks like it. */
const LEAST = 0.027;
const OF_OWN = 0.38;

const labs = (grounds: readonly Rgba[]): Lab[] =>
  grounds.map(({ r, g, b }) => labOf(`#${[r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`));
const under = (tokens: Record<string, string>, tile: string): Lab[] => labs(groundsOf(tokens, [tile, '--section-bg', '--page-bg']) ?? []);

/** How far each of these grounds of a tile is from an alarm, and from a warning, as part of how far it has to be: from 1 on it is clear of it. */
export function clearOfSignals(tokens: Record<string, string>, tiles: readonly string[]): number[] {
  const signals = SIGNALS.map((name) => under(tokens, name));
  return tiles.flatMap((tile) => {
    const own = under(tokens, tile);
    return signals.map((signal) => Math.min(...signal.flatMap(([light, a, b]) => {
      const asked = Math.max(LEAST, OF_OWN * Math.hypot(a, b));
      return own.map((ground) => Math.hypot(ground[0] - light, ground[1] - a, ground[2] - b) / asked);
    })));
  });
}
