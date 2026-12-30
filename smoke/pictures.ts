import { crc32, deflateSync } from 'node:zlib';
import { expect, type Locator, type Page } from '@playwright/test';
import type { FileSource } from '../src/files/source';
import { cameraNote, exifSegment, segment } from '../tests/helpers/file-bytes';

// The pictures of the smoke tests, drawn by the browser itself: nobody's photo has to lie among the tests.

export interface Picture {
  width: number;
  height: number;
  type?: 'image/webp' | 'image/jpeg' | 'image/png';
  /** As a browser takes it: how sharp, up to 1. */
  quality?: number;
  /** The colours it goes over in, from the top to the bottom, as far from each other. */
  colours?: readonly [string, string, ...string[]];
  /** How much its points differ from each other, up to 255: a photo with more of it takes more room. */
  grain?: number;
  /** Nothing is drawn on its right half. */
  half?: boolean;
  /** From how far to its right side it has one other colour, 0–1. */
  right?: readonly [from: number, colour: string];
}

/** A picture as a file, always the same one for the same question; null when this browser makes no pictures of that kind. */
export async function picture(page: Page, of: Picture): Promise<Buffer | null> {
  const text = await page.evaluate(async ({ width, height, type = 'image/png', quality = 0.86, colours = ['#1d3f6e', '#f2b36b'], grain = 0, half = false, right }) => {
    const sheet = document.createElement('canvas');
    [sheet.width, sheet.height] = [width, height];
    const pen = sheet.getContext('2d')!;
    const sky = pen.createLinearGradient(0, 0, 0, height);
    colours.forEach((colour, at) => sky.addColorStop(at / (colours.length - 1), colour));
    pen.fillStyle = sky;
    pen.fillRect(0, 0, half ? width / 2 : width, height);
    if (right !== undefined) {
      pen.fillStyle = right[1];
      pen.fillRect(right[0] * width, 0, width, height);
    }
    if (grain > 0) {
      const points = pen.getImageData(0, 0, width, height);
      let last = 1;
      for (let at = 0; at < points.data.length; at += 1) {
        last = (last * 48271) % 2147483647;
        if (at % 4 < 3) points.data[at]! += (last % (2 * grain + 1)) - grain;
      }
      pen.putImageData(points, 0, 0);
    }
    const made = await new Promise<Blob | null>((done) => { sheet.toBlob(done, type, quality); });
    if (made?.type !== type) return null;
    const bytes = new Uint8Array(await made.arrayBuffer());
    let letters = '';
    for (let at = 0; at < bytes.length; at += 8192) letters += String.fromCharCode(...bytes.subarray(at, at + 8192));
    return btoa(letters);
  }, of);
  return text === null ? null : Buffer.from(text, 'base64');
}

/** What only a camera or a program for photos writes into a file: the names of its two notes, and what stands in them. */
export const NOTES = ['Exif', 'EXIF', 'http://ns.adobe.com/xap', 'XMP ', 'GPS 52.1', 'GPSLatitude'] as const;

/**
 * A JPEG as a phone that was held on its side saves it: in its notes stand the camera, the place, and that it has to be turned a
 * quarter to the right, so that what is its top here is seen on the right.
 */
export function fromCamera(jpeg: Buffer): Buffer {
  const place = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="52,5.5N" exif:GPSLongitude="5,7.2E"/></rdf:RDF></x:xmpmeta>';
  return Buffer.concat([jpeg.subarray(0, 2), exifSegment(cameraNote(6)), segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0', place), jpeg.subarray(2)]);
}

/** A whole PNG of so many points, all black: a few kilobytes that ask for a lot of memory. */
export function blackPng(width: number, height: number): Buffer {
  const number = (value: number): Buffer => { const four = Buffer.alloc(4); four.writeUInt32BE(value); return four; };
  const chunk = (name: string, inside: Buffer): Buffer => { const all = Buffer.concat([Buffer.from(name), inside]); return Buffer.concat([number(inside.length), all, number(crc32(all))]); };
  // one bit for each point, and before each line how it is packed
  const lines = Buffer.alloc((Math.ceil(width / 8) + 1) * height);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.concat([number(width), number(height), Buffer.from([1, 0, 0, 0, 0])])),
    chunk('IDAT', deflateSync(lines)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

interface App extends HTMLElement { ctx: { files: { source: FileSource } } }

/** Puts a photo in the files of the page as it is, and waits until it can be shown. */
export async function put(page: Page, name: string, photo: Buffer): Promise<void> {
  await page.evaluate(async ([name, text]) => {
    await document.querySelector<App>('mh-app')!.ctx.files.source.add({ name, kind: 'photo', whole: Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0)) });
  }, [name, photo.toString('base64')] as const);
  await expect.poll(() => addressOf(page, name)).toMatch(/^blob:/);
}

/**
 * Photos that come into the files of the page as somebody adds them: with a small one of each, and how light it is
 * everywhere. By the name each gets.
 */
export async function addPhotos(page: Page, photos: Record<string, Picture>): Promise<void> {
  await page.evaluate(() => document.querySelector('mh-app')!.dispatchEvent(new CustomEvent('open-files', { detail: { start: 'list' } })));
  const files: { name: string; mimeType: string; buffer: Buffer }[] = [];
  for (const [name, of] of Object.entries(photos)) files.push({ name: `${name}.png`, mimeType: 'image/png', buffer: (await picture(page, of))! });
  const panel = page.locator('mh-files-panel');
  await panel.locator('input[type="file"]').first().setInputFiles(files);
  await expect(panel.locator('mh-files-adding li.done')).toHaveCount(files.length, { timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(panel.locator('mh-sheet[open]')).toHaveCount(0);
}

/** Where the page has one of its photos, by its name; null while it has not. */
export const addressOf = (page: Page, name: string): Promise<string | null> => page.evaluate((name) => {
  const { source } = document.querySelector<App>('mh-app')!.ctx.files;
  const file = source.view().files.find((one) => one.name === name);
  return file ? source.address(file.id) : null;
}, name);

/**
 * How well texts of the page stand out against what is really drawn behind them, each by the point where that is worst: a
 * picture of the page is taken without them, and every point of it under their lines counts. `moving`: as it is at this
 * moment, also what is still on its way; without it that is there already. `close`: only as large as each letter is drawn,
 * as the line of large figures is much higher than they are.
 */
export async function contrast(page: Page, texts: Record<string, Locator>, { moving = false, close = false } = {}): Promise<Record<string, number>> {
  const places: { name: string; colour: string; boxes: Box[] }[] = [];
  for (const [name, text] of Object.entries(texts)) {
    places.push({ name, ...await text.evaluate((element: HTMLElement, close) => {
      const [range, pen] = [document.createRange(), document.createElement('canvas').getContext('2d')!];
      const [boxes, words]: [Box[], TreeWalker] = [[], document.createTreeWalker(element, NodeFilter.SHOW_TEXT)];
      while (words.nextNode()) {
        // an icon beside the letters is no text
        const { currentNode } = words;
        const letters = currentNode.nodeValue!;
        if (letters.trim() === '') continue;
        range.selectNodeContents(currentNode);
        if (!close) boxes.push(...[...range.getClientRects()].map(({ x, y, width, height }) => ({ x, y, width, height })));
        // all in one there is none of figures that are equally wide
        const { fontWeight, fontSize, fontFamily } = getComputedStyle(currentNode.parentElement!);
        pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
        for (let at = 0; close && at < letters.length; at += 1) {
          if (letters[at]!.trim() === '') continue;
          range.setStart(currentNode, at);
          range.setEnd(currentNode, at + 1);
          const [{ x, y }, drawn] = [range.getBoundingClientRect(), pen.measureText(letters[at]!)];
          const [left, top] = [x - drawn.actualBoundingBoxLeft, y + drawn.fontBoundingBoxAscent - drawn.actualBoundingBoxAscent];
          boxes.push({ x: left, y: top, width: drawn.actualBoundingBoxLeft + drawn.actualBoundingBoxRight, height: drawn.actualBoundingBoxAscent + drawn.actualBoundingBoxDescent });
        }
      }
      const { color: colour } = getComputedStyle(element);
      if (boxes.length === 0 || !colour.startsWith('rgb')) throw new Error(`nothing to read, in ${colour}`);
      element.style.setProperty('-webkit-text-fill-color', 'transparent');
      return { colour, boxes };
    }, close) });
  }
  const seen = await page.screenshot({ animations: moving ? 'allow' : 'disabled' });
  for (const text of Object.values(texts)) await text.evaluate((element: HTMLElement) => { element.style.removeProperty('-webkit-text-fill-color'); });
  return page.evaluate(async ([text, places]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
    const pen = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d', { willReadFrequently: true })!;
    pen.drawImage(image, 0, 0);
    const light = (points: ArrayLike<number>, at = 0): number => [0.2126, 0.7152, 0.0722].reduce((sum, part, channel) => {
      const value = points[at + channel]! / 255;
      return sum + part * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    }, 0);
    return Object.fromEntries(places.map(({ name, colour, boxes }) => {
      const own = colour.match(/[\d.]+/g)!.map(Number);
      const part = own[3] ?? 1;
      let worst = 21;
      for (const { x, y, width, height } of boxes) {
        const [left, top] = [Math.floor(x), Math.floor(y)];
        // beside the picture every point is black, on which much can be read
        if (Math.min(left, top) < 0 || x + width > image.width || y + height > image.height) throw new Error(`${name} is not in view`);
        const { data } = pen.getImageData(left, top, Math.ceil(width), Math.ceil(height));
        for (let at = 0; at < data.length; at += 4) {
          const letter = [0, 1, 2].map((channel) => own[channel]! * part + data[at + channel]! * (1 - part));
          const [one, other] = [light(letter), light(data, at)];
          worst = Math.min(worst, (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05));
        }
      }
      return [name, Math.round(worst * 100) / 100];
    }));
  }, [seen.toString('base64'), places] as const);
}

export interface Box { x: number; y: number; width: number; height: number }
/** How many points of two pictures of the page are not the same, in each of these places; -1 for one that is not in the picture. */
export const apart = (page: Page, one: Buffer, other: Buffer, places: Record<string, Box>): Promise<Record<string, number>> => page.evaluate(async ([pictures, places]) => {
  const [a, b] = await Promise.all(pictures.map(async (text) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
    const pen = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d', { willReadFrequently: true })!;
    pen.drawImage(image, 0, 0);
    return pen;
  }));
  return Object.fromEntries(Object.entries(places).map(([name, { x, y, width, height }]) => {
    if (Math.min(x, y, width - 1, height - 1) < 0 || x + width > a!.canvas.width || y + height > a!.canvas.height) return [name, -1];
    const [before, after] = [a!, b!].map((pen) => pen.getImageData(x, y, width, height).data);
    let count = 0;
    for (let at = 0; at < before!.length; at += 4) if ([0, 1, 2].some((channel) => Math.abs(before![at + channel]! - after![at + channel]!) > 2)) count += 1;
    return [name, count];
  }));
}, [[one, other].map((picture) => picture.toString('base64')), places] as const);

/** What is seen of these on the page, between their round ends: beside those lies what is behind them. */
export async function insides(all: Locator): Promise<Box[]> {
  return all.evaluateAll((elements) => elements.map((element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    const round = Math.min(30, (bottom - top) / 2);
    const [x, y] = [Math.ceil(left + round), Math.ceil(top) + 1];
    return { x, y, width: Math.floor(right - round) - x, height: Math.floor(bottom) - 1 - y };
  }));
}

/** The points of a picture, looked at on a page of its own: the greatest difference with another one, and how well what is written on it reads. */
export async function prints(page: Page) {
  const blank = await page.context().newPage();
  await page.bringToFront();
  await blank.evaluate(() => {
    Object.assign(window, { points: async (text: string) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]));
      const pen = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      pen.drawImage(image, 0, 0);
      return pen.getImageData(0, 0, image.width, image.height).data;
    } });
  });
  type Own = { points(text: string): Promise<Uint8ClampedArray> };
  return {
    unalike: (one: Buffer, other: Buffer): Promise<number> => blank.evaluate(async (both) => {
      const [a, b] = await Promise.all(both.map((window as unknown as Own).points)) as [Uint8ClampedArray, Uint8ClampedArray];
      if (a.length !== b.length) return Infinity;
      return a.reduce((most, value, at) => Math.max(most, Math.abs(value - b[at]!)), 0);
    }, [one, other].map((picture) => picture.toString('base64'))),
    /** What there is most of is the ground, and the letters are what stands out against it most. */
    read: (picture: Buffer): Promise<{ ground: string; ratio: number }> => blank.evaluate(async (text) => {
      const data = await (window as unknown as Own).points(text);
      const counts = new Map<string, number>();
      for (let at = 0; at < data.length; at += 4) { const point = data.slice(at, at + 3).join(); counts.set(point, (counts.get(point) ?? 0) + 1); }
      const light = (point: string): number => {
        const [r, g, b] = point.split(',').map((value) => { const share = Number(value) / 255; return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ground = [...counts].reduce((most, own) => (own[1] > most[1] ? own : most))[0];
      const ratios = [...counts.keys()].map((point) => { const [dark, bright] = [light(point), light(ground)].sort((a, b) => a - b) as [number, number]; return (bright + 0.05) / (dark + 0.05); });
      return { ground, ratio: Math.max(...ratios) };
    }, picture.toString('base64')),
  };
}
