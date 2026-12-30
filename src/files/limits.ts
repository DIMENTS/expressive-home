// How much is kept, and how large a file may be: every number about that stands here, and only here. How much there may be
// inside one file stands with what reads it.

/** Of the library: what one piece of a file holds, how large each may be, and how much there may be of all together. */
export const FILE_LIMITS = {
  // every piece is sealed and sent on its own; as base64 it is exactly 512 kB
  piece: 384 * 1024,
  photo: 1024 * 1024, font: 1536 * 1024, icon: 256 * 1024, small: 200 * 1024, light: 8 * 1024,
  photoSide: 1920, smallSide: 480,
  bytes: 50 * 1024 * 1024, files: 500, aliases: 5, name: 40, trashDays: 7, addsPerMinute: 60,
  // what a browser may be asked to open; WebKit can hold less
  input: 25 * 1024 * 1024, pixels: 40_000_000, pixelsWebkit: 24_000_000, canvas: 16_000_000,
} as const;

/** Of what one package of somebody else brings with it, as it comes in. */
export const INCOMING_LIMITS = { bytes: 8 * 1024 * 1024, files: 200 } as const;

/** Of all stores of widgets in the house together. */
export const STORE_LIMITS = { bytes: 1024 * 1024, files: 50 } as const;

/** Of the folder on the hub that holds both; `spare` is what has to stay free on the hub itself. */
export const USERDATA_LIMITS = { bytes: 52 * 1024 * 1024, files: 600, spare: 50 * 1024 * 1024 } as const;

/** Of a browser with a library of its own: what has to stay free in it beside a file. */
export const BROWSER_LIMITS = { spare: 10 * 1024 * 1024 } as const;

/** How many pieces the hub reads at the same time, and how much of the small versions it keeps at hand. */
export const FILE_READS = { readers: 4, smallCache: 4 * 1024 * 1024 } as const;

/** How much of a photo a phone away from home gets. */
export const AWAY_PHOTOS: 'whole' | 'small' = 'whole';
