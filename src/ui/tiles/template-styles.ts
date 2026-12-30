import { css } from 'lit';
import { keptLetters } from '../parts/shared-styles';

/**
 * How the blocks of a template look, each kind and each of its properties by a class. Only the dashboard writes here, and a
 * template says no more than which class: the sheet with its own CSS comes after this one and names blocks by their part,
 * so nothing here that such CSS can say as well may weigh more than one class. What starts with `--_` it cannot say.
 *
 * What a holder says of a size or a colour is also for the blocks in it that say nothing of that themselves.
 */
export const templateFaceStyles = css`
  :host {
    display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); min-width: 0; pointer-events: none; user-select: none; -webkit-user-select: none;
    color: var(--block-auto-fg);
    --_text: var(--block-text-m); --_line: var(--type-label-m-line); --_icon: var(--block-icon-m); --_by: 1; --_side: var(--dial-size-m);
    --_quiet: var(--block-muted-fg); --_mark: var(--block-primary-fg); --_pill: var(--block-auto-fill); --_on-pill: var(--block-auto-on-fill);
    --_disc: var(--tile-icon-bg); --_on-disc: var(--tile-icon-fg); --_ground: var(--block-muted-fill); --_on-ground: var(--block-muted-on-fill); --_rail: var(--dial-track-off);
  }
  :host([on]) {
    color: var(--block-on-auto-fg);
    --_quiet: var(--block-on-muted-fg); --_mark: currentColor; --_pill: var(--block-on-auto-fill); --_on-pill: var(--block-on-auto-on-fill);
    --_disc: var(--tile-icon-on-bg); --_on-disc: var(--tile-icon-on-fg); --_ground: var(--block-on-muted-fill); --_on-ground: var(--block-on-muted-on-fill); --_rail: var(--dial-track-on);
  }

  /* everything begins small and is cut off: a block never makes its tile wider */
  .tpl { display: flex; flex-direction: column; justify-content: center; gap: var(--block-gap-s); min-width: 0; }
  .block { min-width: 0; max-width: 100%; }

  /* ----- what holds other blocks ----- */
  .stack { display: flex; flex-direction: column; gap: var(--block-gap-s); }
  .row { display: flex; align-items: center; gap: var(--block-gap-s); }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: center; gap: var(--block-gap-s); }
  .layer { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
  :where(.layer) > .block { grid-area: 1 / 1; }
  /* under each other nothing gets lower than it is, or its letters would be cut */
  :where(.tpl, .stack) > .block { flex-shrink: 0; }
  /* one that holds the whole face is as high as that is, with what it holds in the middle until it says otherwise */
  :is(.stack, .row, .grid, .layer):where(.tpl > :only-child) { flex-grow: 1; }
  .stack:where(.tpl > :only-child) { justify-content: center; }
  /* beside each other what holds blocks takes the room that is left, so that a bar in it has a length */
  :where(.row:not(.to-start, .to-center, .to-end, .to-between)) > :is(.stack, .row, .grid, .layer) { flex-grow: 1; }
  .spacer { flex: 1 1 0; }
  .wraps { flex-wrap: wrap; }
  .columns-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .columns-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .columns-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .gap-none { gap: 0; }
  .gap-s { gap: var(--block-gap-s); }
  .gap-m { gap: var(--block-gap-m); }
  .gap-l { gap: var(--block-gap-l); }
  .to-start { justify-content: flex-start; }
  .to-center { justify-content: center; }
  .to-end { justify-content: flex-end; }
  .to-between { justify-content: space-between; }
  /* across: of what holds blocks it is for all of them, of another block for itself */
  .items-start { align-items: start; }
  .items-center { align-items: center; }
  .items-end { align-items: end; }
  .items-stretch { align-items: stretch; }
  .across-start { justify-items: start; text-align: start; }
  .across-center { justify-items: center; text-align: center; }
  .across-end { justify-items: end; text-align: end; }
  .across-stretch { justify-items: stretch; }
  .at-start { align-self: start; justify-self: start; text-align: start; }
  .at-center { align-self: center; justify-self: center; text-align: center; }
  .at-end { align-self: end; justify-self: end; text-align: end; }
  .at-stretch { align-self: stretch; justify-self: stretch; }
  :where(.grid) > .block { align-self: auto; }

  /* ----- sizes and colours ----- */
  .s { --_text: var(--block-text-s); --_line: var(--type-label-s-line); --_icon: var(--block-icon-s); --_by: .5; --_weight: initial; --_tracking: initial; }
  .m { --_text: var(--block-text-m); --_line: var(--type-label-m-line); --_icon: var(--block-icon-m); --_by: 1; --_weight: var(--_middle); --_tracking: initial; }
  .l { --_text: var(--block-text-l); --_line: var(--type-title-line); --_icon: var(--block-icon-l); --_by: 1.5; --_weight: var(--weight-strong); --_tracking: var(--tracking-display); }
  .xl { --_text: var(--block-text-xl); --_line: var(--type-value-line); --_icon: var(--block-icon-xl); --_by: 2; --_weight: var(--weight-strong); --_tracking: var(--tracking-display); }
  .side-s { --_side: var(--dial-size-s); }
  .side-m { --_side: var(--dial-size-m); }
  .side-l { --_side: var(--dial-size-l); }
  .side-xl { --_side: var(--dial-size-xl); }

  .name, .state, .value, .text, .chart, .chip { font-size: var(--_text); line-height: var(--_line); letter-spacing: var(--_tracking, normal); white-space: nowrap; }
  .name, .state, .value, .text, .chart, .words { overflow: hidden; text-overflow: ellipsis; }
  .state, .text { font-weight: var(--_weight, var(--weight-regular)); }
  .name, .chip { font-weight: var(--_weight, var(--weight-medium)); }
  .value, .chart { font-weight: var(--_weight, var(--weight-strong)); }
  .unit { font-size: calc(var(--_text) / 2); font-weight: var(--weight-medium); letter-spacing: 0; margin-left: var(--space-2); }
  /* a number that loses its end reads as another: at the end of a row with nothing beside that it goes on over the edge, into the space around the face */
  .figure:where(.row > :last-child) { overflow: visible; }
  .lines-2, .lines-3 { display: -webkit-box; -webkit-box-orient: vertical; white-space: normal; overflow-wrap: anywhere; }
  .lines-2 { -webkit-line-clamp: 2; }
  .lines-3 { -webkit-line-clamp: 3; }
  .icon { flex: none; display: grid; width: fit-content; --icon-size: var(--_icon); }
  /* small words are as quiet as the line of the state on a tile, unless they have a colour, or stand in what has one */
  .s:where(.icon, .name, .state, .text) { color: var(--_quiet); }

  .primary { --_fg: var(--block-primary-fg); --_pill: var(--block-primary-fill); --_on-pill: var(--block-primary-on-fill); }
  .secondary { --_fg: var(--block-secondary-fg); --_pill: var(--block-secondary-fill); --_on-pill: var(--block-secondary-on-fill); }
  .tertiary { --_fg: var(--block-tertiary-fg); --_pill: var(--block-tertiary-fill); --_on-pill: var(--block-tertiary-on-fill); }
  .surface { --_fg: var(--block-surface-fg); --_pill: var(--block-surface-fill); --_on-pill: var(--block-surface-on-fill); }
  .muted { --_fg: var(--block-muted-fg); --_pill: var(--block-muted-fill); --_on-pill: var(--block-muted-on-fill); }
  :host([on]) .primary { --_fg: var(--block-on-primary-fg); --_pill: var(--block-on-primary-fill); --_on-pill: var(--block-on-primary-on-fill); }
  :host([on]) .secondary { --_fg: var(--block-on-secondary-fg); --_pill: var(--block-on-secondary-fill); --_on-pill: var(--block-on-secondary-on-fill); }
  :host([on]) .tertiary { --_fg: var(--block-on-tertiary-fg); --_pill: var(--block-on-tertiary-fill); --_on-pill: var(--block-on-tertiary-on-fill); }
  :host([on]) .surface { --_fg: var(--block-on-surface-fg); --_pill: var(--block-on-surface-fill); --_on-pill: var(--block-on-surface-on-fill); }
  :host([on]) .muted { --_fg: var(--block-on-muted-fg); --_pill: var(--block-on-muted-fill); --_on-pill: var(--block-on-muted-on-fill); }
  .primary, .secondary, .tertiary, .surface, .muted { color: var(--_fg); --_quiet: currentColor; --_mark: currentColor; --_disc: var(--_pill); --_on-disc: var(--_on-pill); }

  /* what is drawn and not written is in the main colour, unless it has one, stands in what has one, or the tile is on */
  .chart, .bar, .chip > mh-icon { color: var(--_mark); }

  /* ----- pills, bars and photos ----- */
  .chip {
    display: flex; align-items: center; gap: var(--space-4); width: fit-content; min-height: var(--block-chip-height); padding: 0 var(--space-10);
    border-radius: var(--shape-full); background: var(--_pill); color: var(--_on-pill); --icon-size: var(--icon-s);
  }
  .bare { justify-content: center; min-width: var(--block-chip-height); padding: 0; }
  .words { min-width: 0; }
  .bar { width: 100%; height: calc(var(--block-bar-height) * var(--_by)); border-radius: var(--shape-full); background: var(--_rail); overflow: hidden; }
  /* as wide as the bar, and slid out of it for as much as is empty: another width would lay the page out for every picture of the movement */
  .bar > i { display: block; height: 100%; border-radius: inherit; background: currentColor; transform: translateX(calc((var(--_full, 0) - 1) * 100%)); transition: transform var(--motion-effects); }
  .image {
    display: grid; place-items: center; width: 100%; min-height: var(--block-chart-height); border-radius: var(--block-image-radius); background: var(--_ground); color: var(--_on-ground); overflow: hidden;
    --icon-size: var(--block-icon-l);
  }
  .image:where(.side-s, .side-m, .side-l, .side-xl) { flex: none; width: var(--_side); }
  .ratio-1-1 { aspect-ratio: 1; }
  .ratio-4-3 { aspect-ratio: 4 / 3; }
  .ratio-16-9 { aspect-ratio: 16 / 9; }
  .whole { background: none; color: inherit; }

  /* ----- the empty places of what is set, and what is round ----- */
  .chart, .slider, .buttons { width: 100%; }
  .slider { height: max(var(--target-min), var(--slider-height)); }
  .buttons { height: max(var(--target-min), var(--choice-height)); }
  .toggle { flex: none; width: max(var(--target-min), var(--switch-width)); height: max(var(--target-min), var(--switch-height)); }
  /* beside each other these share the room, and none gets narrower than a finger */
  :where(.row) > :is(.bar, .chart, .slider, .buttons, .image:where(:not(.side-s, .side-m, .side-l, .side-xl))) { flex: 1 1 var(--target-min); }
  .dial { display: grid; place-items: center; flex: none; width: var(--_side); aspect-ratio: 1; }
  /* its knob is wider than its line, and must not lie on what stands beside it */
  .dial:where(.row > :not(:last-child)) { margin-inline-end: calc((var(--dial-knob) - var(--dial-track)) / 2); }
  .dial:where(.row > :not(:first-child)) { margin-inline-start: calc((var(--dial-knob) - var(--dial-track)) / 2); }
  /* in the middle: within the line, strong unless small, and an icon there stands on a disc, as on any tile */
  .dial, .ring { --_middle: var(--weight-strong); --_weight: var(--_middle); }
  :where(.dial, .ring) > .block { max-width: calc(var(--_side) - 3 * var(--dial-track)); }
  :where(.dial, .ring) > .icon { place-items: center; width: calc(var(--_side) / 2); aspect-ratio: 1; border-radius: var(--shape-full); background: var(--_disc); color: var(--_on-disc); }
`;

/**
 * What can be set on a tile with a template, for the sheet of the tile itself: each control lies over its empty place in the
 * face, where it is put once that is known. The layer catches nothing, so beside a control the tile is touched; on the place of
 * one it is not, but for the middle of a dial.
 */
export const templateControlStyles = css`
  .laid { position: absolute; inset: 0; z-index: var(--layer-box-controls); pointer-events: none; }
  .laid > * { position: absolute; top: 0; left: 0; display: grid; align-items: center; min-width: 0; pointer-events: auto; visibility: hidden; cursor: default; }
  .laid > .dial { pointer-events: none; }
  .laid > .toggle { justify-items: center; }
  .laid mh-dial, .laid mh-slider { width: 100%; }
  /* on a tile of any colour the choices stand on that, as its other buttons do */
  .laid mh-choice-group { --choice-bg: var(--_control, var(--control-bg)); --choice-fg: currentColor; --choice-on-bg: var(--control-main-bg); --choice-on-fg: var(--control-main-fg); }
  .laid .words {
    position: absolute; visibility: hidden; display: grid; box-sizing: border-box; min-width: calc(var(--target-min) + var(--control-gap)); padding: 0 calc(var(--space-12) + var(--control-gap) / 2);
    font-size: var(--type-label-m-size); font-weight: var(--weight-strong); white-space: nowrap;
  }
  .laid .words > span { grid-area: 1 / 1; }
  .laid .beside { display: flex; gap: var(--control-gap); min-width: 0; }
  .laid mh-hold-button { flex: 1 1 0; min-width: 0; }
  .laid .pick {
    all: unset; box-sizing: border-box; position: relative; display: flex; align-items: center; justify-content: space-between; gap: var(--space-4); width: 100%; min-width: 0; height: var(--control-height);
    padding: 0 var(--space-8) 0 var(--space-16); border-radius: var(--control-radius); background: var(--_control, var(--control-bg)); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-control-edge); color: inherit; cursor: pointer; touch-action: manipulation; user-select: none; -webkit-user-select: none;
    font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); transition: background-color var(--motion-effects), opacity var(--motion-effects);
    --icon-size: var(--icon-m); ${keptLetters}
  }
  .laid .pick.safe { font-family: var(--font-family-safe); }
  .laid .pick > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .laid .pick:hover { background: color-mix(in srgb, currentColor var(--control-hover), var(--_control, transparent)); }
  .laid .pick:focus-visible { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  .laid .pick[aria-disabled="true"] { cursor: default; opacity: var(--state-disabled-content); }
`;
