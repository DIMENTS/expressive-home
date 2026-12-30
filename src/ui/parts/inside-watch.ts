import { worstOf, type InsideFound } from '../model/inside-check';
import { onPhotoGround, photoGround } from '../model/photo-ground';
import { roomTaken } from './inside-measure';
import { asksPointing, conditionsNow, hearConditions, pointedNow } from './own-conditions';

/** An inside that own CSS draws, and under what is told what measuring it found. */
export interface Measurable {
  box: HTMLElement;
  /** Where its controls stand, and what the dashboard says itself: each can get another size by itself. */
  place: HTMLElement | null; strip: HTMLElement | null;
  /** Its words, where those have to fit in a shape: of two as large, one can have a longer value. */
  words?: readonly HTMLElement[];
  /** Of all with the same key one is told of, and what is told of it counts for all (`checkKey`). */
  key: string; kind: string;
  /** What makes it look or lie another way under the same key, such as whether it is on. */
  state: string;
  measure: { controls(): InsideFound; texts(): InsideFound; /** What `texts` has to wait for. */ moving(): readonly Animation[] };
  report(key: string, kind: string, found: InsideFound): void;
}

/** What this page measured already, apart for each that hears of it. */
interface Measured { looked: Set<string>; told: Map<string, InsideFound> }
const measured = new WeakMap<Measurable['report'], Measured>();
/** Past this it begins anew: measuring once more does no harm. */
const MOST = 1000;

function measuredFor(report: Measurable['report']): Measured {
  let own = measured.get(report);
  if (!own || own.looked.size > MOST) measured.set(report, own = { looked: new Set(), told: new Map() });
  return own;
}

// ----- colours: of the page, of a section with its own, and of the photos behind them -----

const COLOURED = ['data-own-seed', 'frameless'];
/** Who asks, with the section it is in. */
const asking = new Map<() => void, Element | null>();
let observer: MutationObserver | null = null;
let stopPhotos = (): void => {};
/** The values of the theme on the page, and how often those or the photos behind the texts became others. */
let theme = '';
let photos = '';
let times = 0;

const themeNow = (): string => document.documentElement.style.cssText.split(';').filter((own) => own.trim().startsWith('--')).join(';');

/** Whether the page has other values of the theme than it had: it holds more than those. */
function themeChanged(): boolean {
  const now = themeNow();
  if (now === theme) return false;
  theme = now;
  times += 1;
  return true;
}

/** The same of the photos. */
function photosChanged(): boolean {
  const now = photoGround();
  if (now === photos) return false;
  photos = now;
  times += 1;
  return true;
}

function hear(records: readonly MutationRecord[]): void {
  const all = records.some(({ target }) => target === document.documentElement) && themeChanged();
  for (const [again, section] of [...asking]) if (all || (section && records.some(({ target }) => target === section))) again();
}

function hearPhotos(): void {
  if (photosChanged()) for (const again of [...asking.keys()]) again();
}

/** Tells when the colours of the page or of a section, or a photo behind them, become others. Returns how to stop. */
function watchColours(section: Element | null, again: () => void): () => void {
  if (!observer) {
    observer = new MutationObserver(hear);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    themeChanged();
    photosChanged();
    stopPhotos = onPhotoGround(hearPhotos);
  }
  if (section) observer.observe(section, { attributes: true, attributeFilter: COLOURED });
  asking.set(again, section);
  return () => {
    asking.delete(again);
    if (asking.size > 0) return;
    observer?.disconnect();
    observer = null;
    stopPhotos();
  };
}

const hostOf = (element: Element | null): Element | null => (element?.getRootNode() as Partial<ShadowRoot> | undefined)?.host ?? null;
/** What the thing itself is in: a section, for a tile. */
export const sectionOf = (box: Element): Element | null => hostOf(hostOf(box));

const numbers = new WeakMap<Element, number>();
let last = 0;
/** One for every section, and another when it has other colours. */
function groundOf(box: Element): string {
  const section = sectionOf(box);
  if (!section) return '';
  if (!numbers.has(section)) numbers.set(section, last += 1);
  return [numbers.get(section), ...COLOURED.map((name) => section.getAttribute(name))].join(' ');
}

// ----- sizes and pictures -----

/** How large it is, however large it is shown while it is pressed or comes in. */
const sizeOf = (element: HTMLElement | null): string => (element ? `${element.offsetWidth}x${element.offsetHeight}` : '');

/** When something begins or ends to point at it, press it, or have the focus in it. */
const POINTING = ['pointerenter', 'pointerleave', 'pointerdown', 'pointerup', 'pointercancel', 'focusin', 'focusout'] as const;

/**
 * When an inside is measured: in the picture after it was drawn, and again when it is another drawing, gets another size or
 * other colours, or when a condition of own CSS holds, or holds no longer. While something points at it only what is touched
 * is measured: its letters are judged as it stands there by itself. What this page measured before, of another one like it,
 * is not measured again. What it finds is told once for every key, and once more when it is worse. Never without
 * a size, and never off the page: `stop` ends it all.
 */
export class InsideWatch {
  private own: Measurable | null = null;
  private frame = 0;
  /** Another one for every time it is asked for: what came of an earlier one is let go. */
  private asked = 0;
  private sizes: ResizeObserver | null = null;
  private sized: readonly Element[] = [];
  private stopHearing: (() => void)[] = [];
  private pointed: HTMLElement | null = null;
  private said = '';

  /** After every drawing: with what there is to measure now. */
  follow(own: Measurable): void {
    const before = this.own;
    this.own = own;
    if (this.stopHearing.length === 0) this.stopHearing = [watchColours(sectionOf(own.box), this.ask), hearConditions(this.ask), this.hearLetters(own.box.ownerDocument.fonts)];
    this.watchSizes([own.box, own.place, own.strip, ...(own.words ?? [])].filter((element) => element !== null));
    this.watchPointing(own.box);
    const said = (own.words ?? []).map((element) => element.textContent).join('|');
    if (before?.key !== own.key || before.state !== own.state || before.report !== own.report || said !== this.said) this.ask();
    this.said = said;
  }

  stop(): void {
    this.own = null;
    this.forget();
    this.watchSizes([]);
    this.watchPointing(null);
    for (const stop of this.stopHearing.splice(0)) stop();
  }

  /** The letters of the page can come in later, and make its words wider without making anything they stand in so. Returns how to stop. */
  private hearLetters(fonts: FontFaceSet | undefined): () => void {
    fonts?.addEventListener('loadingdone', this.ask);
    return () => fonts?.removeEventListener('loadingdone', this.ask);
  }

  private watchSizes(elements: readonly Element[]): void {
    if (typeof ResizeObserver === 'undefined' || (elements.length === this.sized.length && elements.every((element, at) => element === this.sized[at]))) return;
    this.sizes?.disconnect();
    this.sized = elements;
    if (elements.length === 0) return;
    this.sizes ??= new ResizeObserver(() => this.ask());
    for (const element of elements) this.sizes.observe(element);
  }

  private readonly point = (): void => { if (asksPointing()) this.ask(); };

  private watchPointing(box: HTMLElement | null): void {
    if (box === this.pointed) return;
    for (const event of POINTING) {
      this.pointed?.removeEventListener(event, this.point);
      box?.addEventListener(event, this.point);
    }
    this.pointed = box;
  }

  private forget(): void {
    this.asked += 1;
    if (this.frame !== 0) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly ask = (): void => {
    if (!this.own) return;
    this.forget();
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.look(); });
  };

  private look(): void {
    const { own } = this;
    // without a size: it says so itself when it gets one
    if (!own || own.box.offsetWidth === 0 || own.box.offsetHeight === 0) return;
    // of words that have to fit, what is found with other letters in the place of theirs would stay: it is asked for again once those are here
    if (own.words?.length && own.box.ownerDocument.fonts?.status === 'loading') return;
    const { looked, told } = measuredFor(own.report);
    const pointed = pointedNow(own.box);
    const name = [own.key, own.state, groundOf(own.box), times, conditionsNow(), pointed, ...[own.box, own.place, own.strip].map(sizeOf),
      ...(own.words ?? []).map((element) => `${sizeOf(element)} ${roomTaken(element)}`)].join('|');
    if (looked.has(name)) return;
    let found = own.measure.controls();
    if (found === 'ok' && pointed === '') {
      const moving = own.measure.moving();
      if (moving.length > 0) {
        const { asked } = this;
        void Promise.allSettled(moving.map(({ finished }) => finished)).then(() => { if (asked === this.asked) this.ask(); });
        return;
      }
      found = own.measure.texts();
    }
    looked.add(name);
    // in other colours it is told anew: who hears it keeps what it is of text for the colours of now
    const under = `${own.key}|${times}`;
    const before = told.get(under);
    if (before !== undefined && worstOf([before, found]) === before) return;
    told.set(under, found);
    own.report(own.key, own.kind, found);
  }
}
