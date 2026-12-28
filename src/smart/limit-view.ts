import { TANK_LEVEL, type DeviceTileSpec, type LimitRange } from '../dashboard/types';
import type { Device } from '../homey/types';
import type { Translate } from '../i18n';
import type { TileView } from '../ui/model/tile-view';
import type { TileSmart } from './clock';
import { limitText, plainNumber } from './describe';
import { limitValue, type Level } from './limits';

/**
 * Which limit of a range a value is past: the one it is past now, or, while its colour stays a minute after it came
 * back, the one it lies nearest to.
 */
function sideOf(range: LimitRange, value: number | null): { side: 'above' | 'below'; limit: number } | null {
  const { above, below } = range;
  if (above !== undefined && (below === undefined || (value !== null && (value > above || Math.abs(value - above) <= Math.abs(value - below))))) {
    return { side: 'above', limit: above };
  }
  return below === undefined ? null : { side: 'below', limit: below };
}

/** The value a limit is about and what it is past: "CO₂" and "boven 1.000 ppm", "Niveau" and "onder 30%". */
export function limitWords(spec: DeviceTileSpec, device: Device, key: string, level: Level, t: Translate): { title: string; past: string } | null {
  const range = spec.limits?.[key]?.[level];
  const past = range ? sideOf(range, limitValue(spec, device, key)) : null;
  if (!past) return null;
  const tank = spec.kind === 'tank' && key === TANK_LEVEL;
  const cap = Object.hasOwn(device.capabilities, key) ? device.capabilities[key] : undefined;
  const limit = tank ? `${plainNumber(past.limit, t)}%` : limitText(cap, past.limit, t);
  const title = tank ? t('smart.limit.level') : cap?.title ?? key;
  return { title, past: t(past.side === 'above' ? 'smart.limit.above' : 'smart.limit.below', { limit }) };
}

/** "CO₂ · boven 1.000 ppm", "Niveau · onder 30%": what a value is past, in a few words; and the limit alone. */
function reason(spec: DeviceTileSpec, device: Device, key: string, level: Level, t: Translate): { text: string; past: string } | null {
  const words = limitWords(spec, device, key, level, t);
  return words ? { text: t('tile.join', { a: words.title, b: words.past }), past: words.past } : null;
}

/**
 * A tile's view with the colours of its limits on top: alarm makes it red, attention amber (on a tile of three values
 * only the cell), and the state line says why. A tile that is red already or unavailable keeps its own words.
 */
export function limitView(view: TileView, spec: DeviceTileSpec, device: Device | undefined, smart: TileSmart | undefined, t: Translate): TileView {
  if (!smart || !device || view.state === 'unavailable') return view;
  const notes = Object.entries(smart.levels).flatMap(([key, level]) => {
    const why = level === null ? null : reason(spec, device, key, level, t);
    return level === null || why === null ? [] : [{ key, level, ...why }];
  });
  if (notes.length === 0) return view;
  const shown: TileView = { ...view, ariaLabel: [view.ariaLabel, ...notes.map((note) => t(note.level === 'alarm' ? 'smart.aria.alarm' : 'smart.aria.warn', { why: note.text }))].join(', ') };
  if (spec.kind === 'multi') shown.cells = view.cells.map((cell, index) => ({ ...cell, level: smart.levels[spec.capabilityIds[index]!] ?? null }));
  const worst = smart.level === null ? undefined : notes.find((note) => note.level === smart.level);
  if (!worst || view.state === 'danger') return shown;
  return { ...shown, state: worst.level === 'alarm' ? 'danger' : 'warn', limit: { level: worst.level, text: worst.text, past: worst.past } };
}
