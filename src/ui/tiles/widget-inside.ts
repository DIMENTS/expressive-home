import { css, html, type LitElement, type TemplateResult } from 'lit';
import type { BoxContext } from '../app/context';
import { cutOff, linesUnder, measureTexts, sticksOut, unfinished, type Lettered } from '../parts/inside-measure';
import { InsideWatch, sectionOf } from '../parts/inside-watch';
import { drawnHeadStyles, pieceStyles } from '../parts/drawn-head-copy';
import { NameFit } from '../parts/name-fit';
import { outerLayerStyles } from '../parts/outer-layer';
import { freeBoxStyles, saidStyles, wholeNameStyles } from './tile-base';

/** What own CSS calls the pieces of a widget: the first that is there of each line. What it cannot name keeps the colours of the tile. */
const PIECES: readonly (readonly [selector: string, part: string])[] = [
  ['.face > .head, .weather > .main, .weather .top > .main, .energy > .main, .energy .top > .main, .care > .top', 'tile-head'],
  ['.icon, .now > mh-icon, .line > mh-icon, .calendar > mh-icon, .care > .top > mh-icon', 'tile-icon'],
  ['.head .name, .link .name, .gauge > .date, .care-name, .calendar .what, .calendar > .day', 'tile-name'],
  ['.clock .time, .countdown .time, .gauge .reading, .temp, .kwh, .care .count', 'tile-value'],
  ['.state, .clock .date, .clock .weekday, .countdown .date, .note > .text, .sky, .energy .used, .none, .calendar .when, .care .fine > span', 'tile-state'],
  ['.head > .text, .link .text, .clock .days', 'tile-text'],
];
/** The widgets that have their face in a shadow tree of its own. */
const FACES = 'mh-people-face, mh-timeline-face, mh-chart-face, mh-mood-face, mh-logic-face, mh-list-face';
/** So many of the texts on a widget are measured at most: past those they are more of the same. */
const MOST_TEXTS = 40;
/** The texts of a drawing in the order they are in, also those in such a face, but for what is only heard. */
function textsIn(root: ParentNode): Element[] {
  return [...root.querySelectorAll('*')].flatMap((own) => {
    if (own.shadowRoot && own.matches(FACES)) return textsIn(own.shadowRoot);
    return own.closest('.unseen, .drawn, style') === null && [...own.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '') ? [own] : [];
  });
}

/** What a widget knows of itself while own CSS draws it. `whole`: all of it, or only what lies behind it and its head; `states`: what the parts of its inside can be told apart by; `key`: under what is kept what measuring found. */
export interface InsideFacts { box: BoxContext; whole: boolean; editing: boolean; states: string; state: string; key: string; kind: string }
/** What the dashboard says itself over that: the widget that says it once more, or a veil when nothing can be done with it now. */
export interface InsideSays { warned: TemplateResult | null; veiled: boolean }

export const widgetInsideStyles = css`
  ${outerLayerStyles}
  /*
   * What own CSS draws of it. The plain widget is still there over that, not seen: it gives the tile its size, and it is what
   * is touched and what is heard. Cut away and not hidden, for what is hidden nobody hears either.
   */
  ${freeBoxStyles}
  ${saidStyles}
  ${wholeNameStyles}
  ${pieceStyles}
  .free > .keep { display: contents; }
  .keep > .face > * { clip-path: inset(50%); }
  .free > :not(.inside, .keep, .layer, .grip, .resize, .resize-badge), .keep > * { z-index: var(--layer-box-hit); }
  .free > .grip { z-index: var(--layer-box-controls); }
  .free > :is(.resize, .resize-badge) { z-index: var(--layer-box-top); }
  .inside { padding: inherit; gap: inherit; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
  /* however own CSS divides the inside, the widget has all of it */
  .inside > .face { grid-area: 1 / 1 / -1 / -1; }
  /* one that is a button has its pieces as that has them */
  :host(:not([editing])) :is(.inside, .layer) > :is(.care:not(.line), .link) { gap: normal; }
  :host(:not([editing], [wide])) :is(.inside, .layer) > :is(.care:not(.line), .link) { justify-content: normal; }
  :host([density="compact"]) .inside > .face, :host([density="phone"]:not([wide])) .inside > .face, :host([density="compact"]) .layer > .face, :host([density="phone"]:not([wide])) .layer > .face { align-self: center; }
  /* nothing can be done with it now */
  .layer.veiled { background: var(--box-veil-bg); }
  .free button.face:disabled { opacity: 1; }
  /* that something asks for attention the dashboard says itself: where the plain widget says it, over what own CSS makes of that */
  .free > .layer.warned { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); padding: var(--tile-pad); }
  .layer.warned::before { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 var(--box-warn-width) var(--box-warn-color); }
  .layer > .face { visibility: hidden; min-height: 0; }
  .layer > .care :is(.reasons, .need) {
    visibility: visible; align-self: flex-start; justify-self: start; box-sizing: border-box; max-width: 100%; margin-block: calc(-1 * var(--box-state-bleed)); padding: var(--box-state-pad);
    border-radius: var(--box-state-radius); background: var(--tile-warn-bg); color: var(--tile-warn-fg); font-size: inherit; line-height: inherit;
  }
  .layer > .care.line .need { align-self: center; }
  .inside .care :is(.reasons, .need) { visibility: hidden; }
`;

/** Adds styles to a shadow tree that is there already, once. */
function wear(root: ShadowRoot, { styleSheet }: { styleSheet?: CSSStyleSheet | undefined }): void {
  if (styleSheet && !root.adoptedStyleSheets.includes(styleSheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, styleSheet];
}

/** The inside of a widget that own CSS draws: how it is drawn, what its pieces are called, and what measuring it finds. */
export class WidgetInside {
  private facts: InsideFacts | null = null;
  /** Measures what comes of that inside, and keeps its name whole in the letters of own CSS. */
  private readonly insideWatch = new InsideWatch();
  private readonly nameFit = new NameFit();
  /** Tells when a face with a shadow tree of its own has other words. */
  private faceWatch: MutationObserver | null = null;
  private watchedFaces: readonly ShadowRoot[] = [];

  constructor(private readonly host: LitElement) {
    wear(host.shadowRoot!, widgetInsideStyles);
  }

  /** After every drawing; null when own CSS draws nothing of it now. */
  follow(facts: InsideFacts | null): void {
    this.facts = facts;
    if (facts) {
      for (const { shadowRoot } of this.host.shadowRoot!.querySelectorAll(FACES)) if (shadowRoot) wear(shadowRoot, drawnHeadStyles);
      this.namePieces();
    }
    this.watchInside();
  }

  stop(): void {
    this.nameFit.follow(null);
    this.insideWatch.stop();
    this.watchFaces([]);
  }

  /** All that is in the box with the widget itself, `content`, when own CSS draws all of it: `drawn` is what the widget shows without anything to touch. */
  around(content: TemplateResult, more: unknown, drawn: TemplateResult, states: string, { warned, veiled }: InsideSays): TemplateResult {
    // after the widget: what looks for a piece of that finds the one that is used
    return html`<div class="keep" @scroll=${this.scrolled}>${content}</div>${more}
      <div class="outer inside" part="tile-inside ${states}" aria-hidden="true"><div class="backdrop" part="tile-backdrop ${states}"></div>${drawn}</div>
      ${warned ? html`<div class="layer warned" aria-hidden="true">${warned}</div>` : html`<div class="layer${veiled ? ' veiled' : ''}" aria-hidden="true"></div>`}`;
  }

  /** All that own CSS draws behind a widget that stays what it is, and the ring of the tile over that. */
  behind(states: string): TemplateResult {
    return html`<div class="outer inside" aria-hidden="true"><div class="backdrop" part="tile-backdrop ${states}"></div></div><div class="layer" aria-hidden="true"></div>`;
  }

  /** The names of the pieces of an inside, which is the plain widget once more. */
  private namePieces(): void {
    const face = this.host.shadowRoot!.querySelector('.inside > .face');
    if (!face) return;
    const { states } = this.facts!;
    for (const [selector, part] of PIECES) for (const piece of this.host.shadowRoot!.querySelectorAll(selector)) {
      if (face.contains(piece) && piece.getAttribute('part') !== `${part} ${states}`) piece.setAttribute('part', `${part} ${states}`);
    }
  }

  /** Whether what own CSS draws can be read and lies within the tile, against the plain widget. What is touched is never drawn by it. Nothing on it is used while it is arranged. */
  private watchInside(): void {
    const root = this.host.shadowRoot!;
    const { facts } = this;
    const box = facts && this.host.isConnected ? root.querySelector<HTMLElement>('.tile.free') : null;
    this.nameFit.follow(box, box && facts!.editing ? sectionOf(box) : box);
    this.watchFaces(box && !facts!.editing ? [...box.querySelectorAll(FACES)].flatMap((face) => face.shadowRoot ?? []) : []);
    if (!box || !facts || facts.editing) {
      this.insideWatch.stop();
      return;
    }
    const { box: { report, house }, key, kind, state } = facts;
    const inside = box.querySelector<HTMLElement>('.inside')!;
    const veiled = box.querySelector('.layer.veiled') !== null;
    const { drawn, plain } = this.lettersIn(box, inside);
    // what the dashboard says there itself is not seen in the inside
    const pairs = drawn.slice(0, MOST_TEXTS).map((own, at): Lettered => ({ text: own, plain: plain[at] ?? null, value: own.matches('[part~="tile-value"], [part~="tile-value"] *') }))
      .filter(({ text: own }) => !own.matches('.care :is(.reasons, .need)'));
    const named = pairs.filter(({ text: own }) => own.closest('[part~="free"]') !== null);
    // out of the tile, or of the room of the head it is in; worse than it is without own CSS
    const out = ({ text: own, plain: before }: Lettered): boolean => own.getBoundingClientRect().width > 0 && [box, own.closest('.drawn')].some((room) => room !== null && sticksOut(room, own) && !(before && sticksOut(room, before)));
    const cut = ({ text: own, plain: before, value }: Lettered): boolean => value === true && cutOff(own as HTMLElement) && !(before && cutOff(before as HTMLElement));
    const said = box.querySelector('.layer.warned :is(.reasons, .need)');
    const texts = (): Lettered[] => (veiled ? [] : pairs);
    this.insideWatch.follow({
      box, place: null, strip: null, words: named.map(({ text: own }) => own as HTMLElement), key, kind, state: `${state} ${pairs.length}`, report,
      measure: {
        controls: () => (pairs.some((own) => out(own) || cut(own)) ? 'outside' : said && linesUnder(said, named.map(({ text: own }) => own)) > 0 ? 'over-state' : 'ok'),
        texts: () => measureTexts({ box, inside, texts: texts(), house }),
        moving: () => unfinished({ box, inside, texts: texts() }),
      },
    });
  }

  /** The texts of what own CSS draws, and those of the plain widget at the same places. Of a widget that stays itself those are the same, on what own CSS puts behind it. */
  private lettersIn(box: HTMLElement, inside: HTMLElement): { drawn: Element[]; plain: Element[] } {
    if (this.facts!.whole) return { drawn: textsIn(inside), plain: textsIn(box.querySelector('.keep')!) };
    const face = [...box.querySelectorAll(FACES)].flatMap((own) => own.shadowRoot ?? [])[0];
    if (!face) return { drawn: [], plain: [] };
    const [over, all] = [face.querySelector('.drawn'), textsIn(face)];
    const head = over ? all.filter((own) => over.parentElement!.contains(own)) : [];
    const rest = all.filter((own) => !head.includes(own));
    return { drawn: [...(over ? over.querySelectorAll('[part]') : [])].filter((own) => own.childElementCount === 0 && own.localName === 'span').concat(rest), plain: [...head, ...rest] };
  }

  private watchFaces(faces: readonly ShadowRoot[]): void {
    if (faces.length === this.watchedFaces.length && faces.every((face, at) => face === this.watchedFaces[at])) return;
    this.faceWatch?.disconnect();
    this.watchedFaces = faces;
    if (faces.length === 0) return;
    this.faceWatch ??= new MutationObserver(() => this.watchInside());
    for (const face of faces) this.faceWatch.observe(face, { childList: true, characterData: true, subtree: true });
  }

  /** What is scrolled is the widget over the inside: that goes along. */
  readonly scrolled = { capture: true, handleEvent: (event: Event): void => {
    const from = event.target as HTMLElement;
    const to = from.matches('.keep .text') ? this.host.shadowRoot!.querySelector('.inside .note > .text') : null;
    if (to) to.scrollTop = from.scrollTop * ((to.scrollHeight - to.clientHeight) / Math.max(1, from.scrollHeight - from.clientHeight));
  } };
}
