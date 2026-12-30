/** What the own CSS on the page asks of the window and the device (`@media`), as long as it does. */
let lists: MediaQueryList[] = [];
let asked = '';
/** What it asks of a part itself: whether that is pointed at, pressed, or has the focus. */
let states: string[] = [];
const asking = new Set<() => void>();

const hear = (): void => { for (const again of [...asking]) again(); };

/** The conditions in the sheets that are on the page now; those of before are let go. */
export function watchConditions(sheets: readonly string[]): void {
  states = [...new Set(sheets.flatMap((text) => [...text.matchAll(/\)(:(?:hover|active|focus-visible))/g)].map(([, own]) => own!)))];
  const conditions = [...new Set(sheets.flatMap((text) => [...text.matchAll(/@media ([^{]+)\{/g)].map(([, own]) => own!.trim())))];
  if (conditions.join('|') === asked || typeof matchMedia !== 'function') return;
  asked = conditions.join('|');
  for (const list of lists) list.removeEventListener('change', hear);
  lists = conditions.map((own) => matchMedia(own));
  for (const list of lists) list.addEventListener('change', hear);
}

/** Which of them hold: another one when own CSS can put things elsewhere. */
export const conditionsNow = (): string => lists.map(({ matches }) => (matches ? 1 : 0)).join('');

/** Tells when one of them holds, or holds no longer. Returns how to stop. */
export function hearConditions(again: () => void): () => void {
  asking.add(again);
  return () => { asking.delete(again); };
}

/** Whether own CSS puts anything elsewhere, or in other colours, while something points at it or it has the focus. */
export const asksPointing = (): boolean => states.length > 0;

/** Which of the states that own CSS asks for a box is in now; nothing while nobody does anything with it. */
export const pointedNow = (box: Element): string => states.filter((own) => box.matches(own)).join('');
