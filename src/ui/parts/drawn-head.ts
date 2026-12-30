import { nothing, type TemplateResult } from 'lit';

/** What a widget calls a part of what own CSS draws of it: that name with the states it is told (`drawn`), or none without those. */
export const drawnPart = (name: string, drawn: string): string | typeof nothing => (drawn === '' ? nothing : `${name} ${drawn}`);

type Draw = (drawn: string, holder: string, words: TemplateResult) => TemplateResult;
/** How that head is drawn, with its styles, comes with all that own CSS needs to draw a widget (drawn-head-copy.ts): no widget is told states before. */
export const headCopy: { draw: Draw | null } = { draw: null };

/**
 * The head of a widget once more, for own CSS to draw: it lies over the plain one, which keeps the room and what is heard of
 * it, and nothing of it comes out of that room. So it never lies over what is touched or read beside the head.
 */
export const drawnHead = (drawn: string, holder: string, words: TemplateResult): TemplateResult | typeof nothing => (drawn === '' ? nothing : headCopy.draw?.(drawn, holder, words) ?? nothing);
