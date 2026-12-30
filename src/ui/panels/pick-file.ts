import type { FileKind } from '../../files/types';

/** What can be asked for; `picture`: a photo or an icon. */
export type PickKind = FileKind | 'picture';

/** What it is for, where the window has words of its own for that; `ground`: what lies under a floor plan. */
export type PickUse = 'ground';

/** What goes with `pick-file`. Whoever opens a window for it calls preventDefault(), and `done` once: with what was chosen, or null. */
export interface PickFileDetail { kind: PickKind; use?: PickUse; done(ref: string | null): void }

/**
 * Asks for a file of the house, in a window over what is there: "asset:name", or null when nothing was chosen. Also null
 * where there is no such window, so that nobody waits for ever.
 */
export function pickFile(from: HTMLElement, kind: PickKind, use?: PickUse): Promise<string | null> {
  return new Promise((resolve) => {
    const event = new CustomEvent<PickFileDetail>('pick-file', { detail: { kind, ...(use ? { use } : {}), done: resolve }, bubbles: true, composed: true, cancelable: true });
    if (from.dispatchEvent(event)) resolve(null);
  });
}
