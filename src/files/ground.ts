import { detectImageMime } from '../controls/camera-image';
import { FILE_LIMITS } from './limits';
import { freeName } from './names';
import { prepareFile, type PrepareTools } from './prepare';
import type { FoundFile } from './resolve';
import { readSvg, svgAddress } from './svg-clean';
import type { NewFile, SeenFile } from './types';

// A picture of the house made into what can lie under a plan: a drawing as a photo, and a photo turned around for the dark.
// Each is a file of its own, so that a plan only ever shows photos as they are. Only in a browser.

interface Size { w: number; h: number }

/** `draw`: the picture on white, over all of that size; `invert`: with light and dark turned around. `prepare`: see prepareFile(). */
export interface GroundTools { draw(source: Blob, size: Size, change: 'none' | 'invert'): Promise<Blob>; prepare?: PrepareTools }

async function drawn(address: string): Promise<HTMLImageElement> {
  const picture = new Image();
  picture.src = address;
  await picture.decode();
  return picture;
}

const browserTools: GroundTools = {
  async draw(source, { w, h }, change) {
    // never by an address of the page: which pictures may come from one is kept strict
    const picture = source.type === 'image/svg+xml' ? await drawn(svgAddress(await source.text())) : await createImageBitmap(source);
    const sheet = Object.assign(document.createElement('canvas'), { width: w, height: h });
    try {
      const pen = sheet.getContext('2d')!;
      pen.fillStyle = '#ffffff';
      // not every browser keeps what can be seen through, and black would come in its place
      pen.fillRect(0, 0, w, h);
      pen.drawImage(picture, 0, 0, w, h);
      if (change === 'invert') {
        // what white differs from a colour is the opposite of it
        pen.globalCompositeOperation = 'difference';
        pen.fillRect(0, 0, w, h);
      }
      return await new Promise<Blob>((done, fail) => { sheet.toBlob((blob) => { if (blob) done(blob); else fail(new Error('no file came out')); }, 'image/png'); });
    } finally {
      if ('close' in picture) picture.close();
      sheet.width = 0;
      sheet.height = 0;
    }
  },
};

/** What something is made of: a file of the house. */
type From = Pick<FoundFile, 'bytes'> & { info: Pick<SeenFile, 'name' | 'type' | 'width' | 'height'> };

/** Named after the file it was made of. The library gives a number to one that means something else already. */
export const madeName = (name: string, ending: string): string => `${name.slice(0, FILE_LIMITS.name - ending.length - 1).replace(/-+$/, '')}-${ending}`;

/** What is drawn of a file as a photo to keep; null where that cannot be done. */
async function made(found: From, ending: string, tools: GroundTools, change: 'none' | 'invert', of: (bytes: Uint8Array) => { source: Blob; size: Size } | null): Promise<NewFile | null> {
  try {
    const bytes = await found.bytes('whole');
    const what = bytes && of(bytes);
    if (!what) return null;
    const blob = await tools.draw(what.source, what.size, change);
    const name = madeName(found.info.name, ending);
    const file = await prepareFile({ name, size: blob.size, bytes: async () => new Uint8Array(await blob.arrayBuffer()) }, name, undefined, tools.prepare);
    return file.ok && file.made.file.kind === 'photo' ? file.made.file : null;
  } catch {
    return null;
  }
}

const START = /^<svg[^>]*>/;
/** A drawing with the size it is drawn at, and that size: as large as a photo may be, in the proportions it says it has. */
function sizedDrawing(text: string): { source: Blob; size: Size } | null {
  const read = readSvg(text);
  if (!read.ok) return null;
  const start = START.exec(read.svg)![0];
  const [width, height] = ['width', 'height'].map((side) => Number(new RegExp(` ${side}="([\\d.]+)(?:px)?"`).exec(start)?.[1]));
  const [, , wide, high] = read.viewBox;
  const [w, h] = width! > 0 && height! > 0 ? [width!, height!] : [wide, high];
  const scale = FILE_LIMITS.photoSide / Math.max(w, h);
  const size = { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
  const sized = start.replace(/ (?:width|height)="[^"]*"/g, '').replace(' viewBox=', ` width="${size.w}" height="${size.h}" viewBox=`);
  return { source: new Blob([read.svg.replace(START, () => sized)], { type: 'image/svg+xml' }), size };
}

/** A drawing as a photo, on white: 'camper-tekening-ondergrond'. `ending`: that last word, itself a name. */
export const photoOfDrawing = (found: FoundFile, ending: string, tools: GroundTools = browserTools): Promise<NewFile | null> =>
  made(found, ending, tools, 'none', (bytes) => sizedDrawing(new TextDecoder().decode(bytes)));

/** The same photo with light and dark turned around: 'camper-tekening-donker'. It can be one that is not kept yet. */
export const darkCopy = (photo: FoundFile | NewFile, ending: string, tools: GroundTools = browserTools): Promise<NewFile | null> => {
  const from: From = 'info' in photo ? photo : { info: { ...photo, type: detectImageMime(photo.whole) ?? 'image/webp' }, bytes: async () => photo.whole };
  return made(from, ending, tools, 'invert', (bytes) => {
    const { width, height, type } = from.info;
    return width && height ? { source: new Blob([bytes as BlobPart], { type }), size: { w: width, h: height } } : null;
  });
};

/** So much of each colour, of 255, the average of a photo can be away from what was drawn: it is never kept exactly as that. */
const AWAY = 6;
const partsOf = (colour: string): number[] => [1, 3, 5].map((from) => parseInt(colour.slice(from, from + 2), 16));

/**
 * The copy of a photo for the dark that is there already. The library knows the same contents again, but no two browsers make
 * the same bytes of one photo; so it is the one with that name, or that name with a number, that is as large and has the
 * opposite colour on average. Somebody's own photo of the night can have that name too.
 */
export function darkCopyThere({ name, width, height, average }: SeenFile, ending: string, files: readonly SeenFile[]): SeenFile | undefined {
  if (!width || !height || average === undefined) return undefined;
  const light = partsOf(average);
  const turned = (file: SeenFile): boolean => file.kind === 'photo' && !file.lost && file.width === width && file.height === height
    && file.average !== undefined && partsOf(file.average).every((part, at) => Math.abs(part + light[at]! - 255) <= AWAY);
  const wanted = madeName(name, ending);
  const tried = new Set<string>();
  for (let next = wanted; ; next = freeName(wanted, tried)) {
    const file = files.find((one) => one.name === next || one.aliases.includes(next));
    if (!file || turned(file)) return file;
    tried.add(next);
  }
}
