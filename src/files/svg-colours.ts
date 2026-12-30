import { coloursIn } from '../theme/css/own-colours';
import type { Points } from './image-shrink';
import { SEEN, mainColours } from './palette';
import { drawIcon, svgAddress, type DrawIcon } from './svg-clean';

// The colours of an icon, as a browser draws it: small, on a canvas of its own. Only for a drawing that was cleaned: nothing
// here looks at what is in it.

const SIDE = 48;
const BLACK = { r: 0, g: 0, b: 0, a: 1 };

/** The drawing with a size of its own, in the place of the one it has: without any, not every browser draws it on a canvas. */
const sized = (svg: string, side: number): string =>
  svg.replace(/^<svg[^>]*>/, (start) => start.replace(/ (?:width|height)="[^"]*"/g, '').replace('<svg', `<svg width="${side}" height="${side}"`));

/** Where an element names a colour, with what says how solid that is; beside that, all of an element can be less solid. */
const NAMING = { fill: 'fill-opacity', stroke: 'stroke-opacity', 'stop-color': 'stop-opacity', color: '' };
const partOf = (text = '1'): number => Math.min(1, Math.max(0, parseFloat(text) / (text.endsWith('%') ? 100 : 1)));

/** Every colour that stands in the text as one point, as often as it stands there, and as solid as its element says. What names none is black. */
function named(svg: string): Points {
  const letters = svg.includes(' color="') ? [] : [BLACK];
  const found = [...svg.matchAll(/<[^>]*>/g)].flatMap(([element]) => {
    const says = new Map([...element.matchAll(/ ([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name!, value!]));
    return Object.entries(NAMING).flatMap(([name, solid]) => coloursIn(says.get(name) ?? '', { valuesOf: () => [], letters })
      .map((colour) => ({ ...colour, a: colour.a * partOf(says.get(solid)) * partOf(says.get('opacity')) })));
  }).filter(({ a }) => a > 0);
  const points = found.length > 0 ? found : [BLACK];
  // one that is hardly there counts too: it can be all there is
  return { data: Uint8ClampedArray.from(points.flatMap(({ r, g, b, a }) => [r * 255, g * 255, b * 255, Math.max(SEEN, a * 255)].map(Math.round))), width: points.length, height: 1 };
}

/** The colours of an icon by what its text says alone, for where nothing can be drawn. */
export const writtenColours = (svg: string): { colours: string[]; average: string } => mainColours(named(svg));

/** What is seen of an icon the most, and the average of it; where it is not drawn, what its text says. */
export async function svgColours(svg: string, draw: DrawIcon = drawIcon): Promise<{ colours: string[]; average: string }> {
  try {
    const seen = mainColours(await draw(svgAddress(sized(svg, SIDE)), SIDE));
    if (seen.colours.length > 0) return seen;
  } catch {
    // not drawn here
  }
  return writtenColours(svg);
}
