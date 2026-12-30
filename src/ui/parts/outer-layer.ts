import { css } from 'lit';

/**
 * The outer layer of an inside that own CSS draws: it fills its box, under everything of the box, and cuts off what falls
 * outside it. Own CSS puts its own grid on it and moves what is in it, never the layer itself. The check on that CSS
 * refuses it already; this is the second lock, for from inside a shadow tree `!important` wins over `::part()`.
 * What is asked and reckoned with the height of the box counts from here: the box around it only knows its width.
 */
export const outerLayerStyles = css`
  .outer {
    position: absolute !important; inset: 0 !important; margin: 0 !important; z-index: var(--layer-box-inside) !important;
    display: grid !important; width: auto !important; height: auto !important;
    min-width: 0 !important; min-height: 0 !important; max-width: none !important; max-height: none !important;
    isolation: isolate !important; overflow: clip !important; contain: paint !important; container-type: size !important;
    pointer-events: none !important; visibility: visible !important; opacity: 1 !important;
    transform: none !important; translate: none !important; rotate: none !important; scale: none !important;
    filter: none !important; clip-path: none !important;
  }
`;
