import { detectImageMime } from '../../controls/camera-image';
import { browserDrawing, breathe, type Drawing } from '../../files/image-shrink';
import { prepareFile, type FileProblem, type PrepareTools } from '../../files/prepare';

// A picture that is pasted in the code of a widget. It goes the way of every other file that comes in, so nothing of where, when
// and with what it was taken is left; and it is small, as it stands in the widget itself.

/** How many bytes there may be of it; as a text they take a third more. */
const MOST = 30_000;
/** A photo that is larger: smaller first, then less sharp. */
const ROUNDS = [{ side: 640, sharp: 0.75 }, { side: 400, sharp: 0.75 }, { side: 320, sharp: 0.75 }, { side: 320, sharp: 0.5 }] as const;
const TOO_BIG: ReadonlySet<FileProblem> = new Set(['big', 'pixels', 'pixels-here']);

/** `address`: the picture as a text. `none`: there is nothing here to make one of, so it is a paste like every other. */
type Pasted = { ok: true; address: string } | { ok: false; why: 'none' | 'not-a-picture' | 'too-big' };
const no = (why: 'none' | 'not-a-picture' | 'too-big'): Pasted => ({ ok: false, why });

/** The picture that is pasted, or else another file. A table or a text can bring a picture of itself: that is a text. */
function fileIn(data: DataTransfer | null): File | null {
  if (!data || data.getData('text/plain') !== '') return null;
  const files = [...data.items].filter(({ kind }) => kind === 'file');
  return (files.find(({ type }) => type.startsWith('image/')) ?? files[0])?.getAsFile() ?? null;
}

const typeOf = (bytes: Uint8Array): string => detectImageMime(bytes) ?? '';
const longest = ({ width, height }: { width: number; height: number }): number => Math.max(width, height);
const bytesOf = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer());

/** The photo, made until it is small enough; null when it never is. */
async function smaller(photo: Uint8Array, drawing: Drawing): Promise<Uint8Array | null> {
  const sheets: HTMLCanvasElement[] = [];
  const picture = await drawing.open(new Blob([photo as BlobPart], { type: typeOf(photo) }));
  try {
    let last: ImageBitmap | HTMLCanvasElement = picture;
    const draw = (side: number): HTMLCanvasElement => {
      const scale = side / longest(last);
      const sheet = drawing.canvas(Math.max(1, Math.round(last.width * scale)), Math.max(1, Math.round(last.height * scale)));
      sheets.push(sheet);
      const pen = sheet.getContext('2d')!;
      pen.imageSmoothingQuality = 'high';
      pen.drawImage(last, 0, 0, sheet.width, sheet.height);
      last = sheet;
      return sheet;
    };
    const blobOf = (sheet: HTMLCanvasElement, type: string, sharp: number): Promise<Blob | null> => new Promise((done) => { sheet.toBlob(done, type, sharp); });
    let sheet: HTMLCanvasElement | null = null;
    for (const { side, sharp } of ROUNDS) {
      // half of it at a time: much smaller in one go, a browser skips points
      while (longest(last) / 2 > side) draw(longest(last) / 2);
      if (!sheet || longest(sheet) > side) sheet = draw(Math.min(side, longest(last)));
      let made = await blobOf(sheet, 'image/webp', sharp);
      if (made && made.type !== 'image/webp') {
        // this browser makes no WebP. A JPEG shows nothing through, and would be black there
        const pen = sheet.getContext('2d')!;
        pen.globalCompositeOperation = 'destination-over';
        pen.fillStyle = '#ffffff';
        pen.fillRect(0, 0, sheet.width, sheet.height);
        made = await blobOf(sheet, 'image/jpeg', sharp);
      }
      if (made && made.size <= MOST) return await bytesOf(made);
      await breathe();
    }
    return null;
  } finally {
    picture.close();
    for (const sheet of sheets) [sheet.width, sheet.height] = [0, 0];
  }
}

/** Makes a pasted picture into a text for the code. Asked during the paste: afterwards its data can no longer be read. */
export async function pasteImage(data: DataTransfer | null, tools?: PrepareTools): Promise<Pasted> {
  try {
    const file = fileIn(data);
    if (!file) return no('none');
    const prepared = await prepareFile({ name: file.name, size: file.size, bytes: () => bytesOf(file) }, 'picture', undefined, tools);
    if (!prepared.ok) return no(TOO_BIG.has(prepared.why) ? 'too-big' : 'not-a-picture');
    const { file: { kind, whole }, preview } = prepared.made;
    if (kind === 'font') return no('not-a-picture');
    // it can stand between quotes, or in a rule without them
    if (kind === 'icon') return whole.length > MOST ? no('too-big') : { ok: true, address: preview.replace(/['()]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`) };
    const photo = whole.length <= MOST && typeOf(whole) !== 'image/png' ? whole : await smaller(whole, tools?.drawing ?? browserDrawing());
    return photo ? { ok: true, address: `data:${typeOf(photo)};base64,${btoa(Array.from(photo, (byte) => String.fromCharCode(byte)).join(''))}` } : no('too-big');
  } catch {
    // too little memory, or a canvas or a file that is not given
    return no('not-a-picture');
  }
}
