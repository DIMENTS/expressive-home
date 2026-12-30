import { expect, test } from 'vitest';
import { sniff } from '../../src/files/sniff';
import { busyFor } from '../helpers/busy-for';
import { bytesOf, gifOf, high, jpegOf, pngOf, webpLossy, woff2Of, type Part } from '../helpers/file-bytes';

const text = (words: string): Uint8Array => new TextEncoder().encode(words);
const film = (brand: string, ...more: string[]): Uint8Array => { const inside = bytesOf('ftyp', brand, [0, 0, 0, 0], ...more); return bytesOf(high(inside.length + 4, 4), inside, new Uint8Array(20)); };
const start = (...parts: Part[]): Uint8Array => bytesOf(...parts, new Uint8Array(40));
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"/>';

test.each<[string, Uint8Array]>([
  ['jpeg', jpegOf(4, 3)], ['png', pngOf(4, 3)], ['webp', webpLossy(4, 3)], ['gif', gifOf(4, 3)], ['gif', start('GIF87a')],
  ['heic', film('heic', 'mif1', 'heic')], ['heic', film('mif1', 'heic')], ['heic', film('hevc')], ['heic', film('avif', 'mif1')], ['heic', film('msf1', 'hevc')],
  ['woff2', woff2Of([0, 1])], ['font', start([0, 1, 0, 0], [0, 12])], ['font', start('OTTO')], ['font', start('true')], ['font', start('wOFF')], ['font', start('ttcf')],
])('by its first bytes: %s', (kind, bytes) => { expect(sniff(bytes)).toBe(kind); });

test.each([
  SVG, `\ufeff${SVG}`, `<?xml version="1.0" encoding="UTF-8"?>\n${SVG}`, `\n\t <?xml version="1.0"?>${SVG}`, `<!-- Made with a program --> \n<!-- and another -->${SVG}`,
  `<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">${SVG}`, `<!doctype svg>${SVG}`, '<svg>', '<svg:svg xmlns:svg="http://www.w3.org/2000/svg"/>', '<svg\nwidth="24"/>',
  `<!-- ${'a long licence '.repeat(1000)} -->${SVG}`, `${' '.repeat(1500)}${SVG}`, `<?xml version="1.0"?>${'\n'.repeat(1200)}${SVG}`, `<?xml version="1.0"?>${'\r\n\t '.repeat(5000)}<!-- made -->${' '.repeat(20_000)}${SVG}`,
])('a drawing, whatever comes before it: %#', (words) => { expect(sniff(text(words))).toBe('svg'); });

test.each<[string, Uint8Array]>([
  ['nothing', new Uint8Array()], ['one byte', Uint8Array.of(0xff)], ['too few of a photo', jpegOf(4, 3).slice(0, 8)], ['a page', text(`<!doctype html><html><body>${SVG}</body></html>`)], ['words', text('svg')], ['words about it', text(`This is ${SVG}`)],
  ['another drawing', text('<svgz/>')], ['a remark without an end', text(`<!-- ${SVG}`)], ['a film', film('isom', 'mp42', 'avc1')], ['a sound', film('M4A ')], ['a pdf', text('%PDF-1.7')], ['a zip', start('PK\x03\x04')],
  ['a riff that is no picture', start('RIFF', [0, 0, 0, 0], 'WAVE')], ['a brand after the list of brands', bytesOf(film('isom'), 'heic')], ['a brand between two others', film('isom', '\0hei', 'c\0\0\0')],
])('anything else is something else: %s', (_, bytes) => { expect(sniff(bytes)).toBe('other'); });

test.each([' ', '\n', '<!---->', '<?a?>', '<!----> '])('only the start is looked at: %j', (piece) => {
  const large = text(piece.repeat(Math.floor(25 * 1024 * 1024 / piece.length)));
  large.set(text(SVG), large.length - 200);
  expect(sniff(large)).toBe('other');
  expect(busyFor(() => sniff(large), 50)).toBeLessThan(50);
});
