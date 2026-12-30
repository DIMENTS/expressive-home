/** Stands for the browser's own `Image`: it fetches nothing, and a test says how it ends with `onload` or `onerror`. */
export class FakeImage {
  static made: FakeImage[] = [];
  static asked = (): string[] => FakeImage.made.map(({ src }) => src);
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  crossOrigin: string | null = null;
  src = '';
  constructor() { FakeImage.made.push(this); }
}
