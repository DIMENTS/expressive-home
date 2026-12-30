import { rustigExpressive } from '../theme/rustig-expressive';

/** Both layers together, once: a tile asks for a size each time it is measured. */
const VALUES: Record<string, string | undefined> = { ...rustigExpressive.system, ...rustigExpressive.components };

/**
 * A size of layer 2 or 3 as a number of pixels, for geometry that code works out itself (the waves are SVG paths in
 * pixel units, a menu keeps its distance from the edge of the window). The theme stays the one place for the value; a name that holds no pixel size is a mistake.
 */
export function themePixels(name: string): number {
  const value = VALUES[name];
  const match = value === undefined ? null : /^(-?\d*\.?\d+)px$/.exec(value.trim());
  if (!match) throw new Error(`The theme has no size in pixels called ${name}`);
  return Number(match[1]);
}
