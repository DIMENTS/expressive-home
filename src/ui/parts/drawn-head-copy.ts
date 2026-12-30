import { css, html } from 'lit';
import { drawnPart, headCopy } from './drawn-head';

// What a widget needs of this once own CSS draws its head: src/ui/tiles/widget-inside.ts brings it along.

headCopy.draw = (drawn, holder, words) => html`<div class="drawn" aria-hidden="true"><div class=${holder} part=${drawnPart('tile-head', drawn)}>${words}</div></div>`;

/** An icon by itself has the room of one: made larger, as one with a ground around it can be, it would push away what stands beside it. */
export const pieceStyles = css`
  mh-icon[part] { max-width: var(--icon-size, var(--icon-l)) !important; max-height: var(--icon-size, var(--icon-l)) !important; }
`;

export const drawnHeadStyles = css`
  ${pieceStyles}
  :is(.head, .title):has(> .drawn) { position: relative; }
  :is(.head, .title):has(> .drawn) > :not(.drawn) { clip-path: inset(50%); }
  .drawn { position: absolute; inset: 0; overflow: clip; contain: paint; pointer-events: none; }
  .drawn > * { min-height: 0; height: 100%; }
`;
