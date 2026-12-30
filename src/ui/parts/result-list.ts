import { css } from 'lit';

/** The list of results, shared by the connect screen, the settings and what is taken in: a tick or a cross, a bold line and an explanation. */
export const resultListStyles = css`
  .results { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-8); }
  .results li {
    display: flex; gap: var(--space-12); align-items: flex-start; padding: var(--space-12) var(--space-16);
    border-radius: var(--sheet-cell-radius); background: var(--sheet-row-bg);
    font-size: var(--type-label-m-size); line-height: var(--type-body-l-line); --icon-size: var(--icon-m);
  }
  .results mh-icon { color: var(--c-primary); margin-top: var(--space-2); }
  .results li.missing mh-icon { color: var(--c-error); }
  .results b { display: block; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
`;
