import { css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { cameraOf, cameraState, type Camera } from '../../controls/camera';
import type { TileSpec } from '../../dashboard/types';
import type { Device } from '../../homey/types';
import { FREES_FROM } from '../../theme/css/free-places';
import { cornersOf, leastHigh, placePicture, roomBeside, type Sides } from '../model/camera-frame';
import {
  CAMERA_BACKOFF_MS,
  CAMERA_COOLDOWN_MS,
  CAMERA_DEBOUNCE_MS,
  CAMERA_INTERVAL_MS,
  cameraAgeText,
  cameraAltText,
  cameraImagePath,
  effectiveRefreshMode,
  isBudgetError,
  resolveCameraImage,
} from '../model/camera-view';
import { measureTexts, placesIn, unfinished, type Lettered } from '../parts/inside-measure';
import { sectionOf } from '../parts/inside-watch';
import { hearConditions } from '../parts/own-conditions';
import { keptLetters } from '../parts/shared-styles';
import { tileStatePart } from '../part-names';
import { pixels } from '../pixels';
import { keepTheme } from './keep-theme';
import { DeviceTileElement } from './tile-base';
import '../parts/icon';

type CameraSpec = Extract<TileSpec, { kind: 'camera' }>;

/** For the styles: how far the frame of the picture is from each side of the tile, how round it is, and how far the picture stays from its sides. */
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const PLACED = [...SIDES, 'round', 'beside', 'over'].map((name) => `--_${name}`);

/**
 * Displays a still snapshot tile for a camera or doorbell with images. Supports served same-origin
 * `<img>` loading (no `blob:` URLs) and API-key blob loading with strict `URL.revokeObjectURL` cleanup.
 * Own CSS can draw what is around the picture, and put its name and its time beside it. The picture stays the same element,
 * straight, whole and in its own colours, and no rule of that CSS comes to it or to what the dashboard says over it.
 */
export class MhCameraTile extends DeviceTileElement<CameraSpec> {
  static override styles = [DeviceTileElement.styles, css`
    :host { display: block; min-width: 0; }
    .tile.camera {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
      justify-content: stretch;
      align-content: stretch;
      align-items: stretch;
      padding: 0;
      gap: 0;
      overflow: hidden;
      background: var(--camera-bg);
      color: var(--camera-fg);
      border-radius: var(--camera-radius);
      min-height: var(--camera-min-height);
      aspect-ratio: var(--camera-ratio);
    }
    .tile.camera.motion {
      outline: var(--camera-outline-width) solid var(--camera-motion-outline);
      outline-offset: calc(var(--camera-outline-width) * -1);
    }
    .tile.camera.tamper {
      outline: var(--camera-outline-width) solid var(--c-error);
      outline-offset: calc(var(--camera-outline-width) * -1);
    }
    :host([panel]) .tile.camera {
      height: 100%;
      aspect-ratio: auto;
    }
    :host([data-rows]) .tile.camera {
      aspect-ratio: auto;
      height: 100%;
      justify-content: stretch;
      align-items: stretch;
    }
    :host([density="compact"]) .tile.camera,
    :host([density="phone"]) .tile.camera {
      display: grid;
      justify-content: stretch;
      align-items: stretch;
    }
    .face,
    :host([wide]) .tile.camera .face,
    :host([density="compact"]) .tile.camera .face,
    :host([density="phone"]) .tile.camera .face {
      position: relative;
      display: block;
      width: 100%;
      height: 100%;
      padding: 0;
      border-radius: var(--camera-radius);
      overflow: hidden;
    }
    .frame {
      position: relative;
      width: 100%;
      height: 100%;
      min-height: var(--camera-min-height);
      background: var(--camera-bg);
      overflow: hidden;
    }
    img.layer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
      opacity: 0;
      transition: opacity var(--motion-effects);
    }
    img.layer.shown { opacity: 1; }
    .tile.camera.fit-contain img.layer,
    :host([panel]) img.layer {
      object-fit: contain;
    }
    .scrim {
      position: absolute;
      inset: 0;
      pointer-events: none;
      background: var(--camera-scrim);
    }
    .placeholder {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      align-content: center;
      gap: var(--space-8);
      padding: var(--space-16);
      text-align: center;
      color: var(--c-on-surface-variant);
      --icon-size: var(--icon-l);
    }
    .placeholder-text {
      font-size: var(--type-body-s-size);
      line-height: var(--type-body-s-line);
    }
    .badges {
      position: absolute;
      top: var(--space-8);
      inset-inline-start: var(--space-8);
      inset-inline-end: calc(var(--target-min) + var(--space-12));
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-6);
      pointer-events: none;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: var(--space-4);
      padding: var(--camera-badge-pad);
      border-radius: var(--shape-full);
      background: var(--camera-badge-bg);
      color: var(--camera-badge-fg);
      font-size: var(--type-label-s-size);
      line-height: var(--type-label-s-line);
      --icon-size: var(--icon-xs);
    }
    .badge.motion {
      background: var(--c-primary);
      color: var(--c-on-primary);
    }
    .badge.tamper {
      background: var(--c-error);
      color: var(--c-on-error);
    }
    .meta {
      position: absolute;
      inset-inline: 0;
      bottom: 0;
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: var(--space-8);
      padding: var(--space-12);
      padding-inline-end: calc(var(--target-min) + var(--space-16));
      color: var(--camera-fg);
      pointer-events: none;
    }
    .tile.camera.has-image .meta {
      color: var(--camera-scrim-fg);
    }
    .meta-text {
      display: grid;
      min-width: 0;
      gap: var(--space-2);
    }
    .meta .name {
      font-size: var(--type-label-l-size);
      line-height: var(--type-label-l-line);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .meta .sub {
      font-size: var(--type-label-s-size);
      line-height: var(--type-label-s-line);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .notice {
      position: absolute;
      inset-inline: var(--space-12);
      bottom: calc(var(--target-min) + var(--space-8));
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-6);
      padding: var(--camera-badge-pad);
      border-radius: var(--shape-full);
      background: var(--camera-badge-bg);
      color: var(--camera-badge-fg);
      font-size: var(--type-label-s-size);
      line-height: var(--type-label-s-line);
      pointer-events: none;
    }
    .refresh, .retry {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-6);
      min-width: var(--target-min);
      min-height: var(--target-min);
      border: 0;
      cursor: pointer;
      font: inherit;
      pointer-events: auto;
    }
    .refresh {
      position: absolute;
      inset-inline-end: var(--space-8);
      bottom: var(--space-8);
      width: var(--target-min);
      height: var(--target-min);
      padding: 0;
      border-radius: var(--shape-full);
      background: var(--camera-badge-bg);
      color: var(--camera-badge-fg);
      --icon-size: var(--icon-m);
    }
    .refresh:focus-visible, .retry:focus-visible {
      outline: var(--focus-width) solid var(--focus-color);
      outline-offset: var(--focus-offset);
    }
    .refresh:disabled {
      cursor: default;
      opacity: var(--state-disabled-content);
    }
    .retry {
      position: absolute;
      left: 50%;
      top: 50%;
      transform: translate(-50%, var(--space-16));
      padding: var(--space-8) var(--space-16);
      border-radius: var(--shape-full);
      background: var(--c-secondary-container);
      color: var(--c-on-secondary-container);
      font-size: var(--type-label-m-size);
      line-height: var(--type-label-m-line);
      ${keptLetters}
    }
    .tile.camera .more {
      position: absolute;
      top: var(--space-4);
      inset-inline-end: var(--space-4);
      color: var(--camera-scrim-fg);
      background: var(--camera-badge-bg);
      border-radius: var(--shape-full);
    }
    /* the button lies on the picture, which keeps the whole tile; it is seen as large as that of any camera, and felt as large as a finger */
    :host([gestures][density]) .tile.camera { padding: 0 !important; }
    :host([gestures][density]) .tile.camera .more {
      top: 0; right: 0; transform: none;
      border: calc((var(--target-min) - var(--tile-more-size)) / 2) solid transparent; background-clip: padding-box;
    }
    @media (prefers-reduced-motion: reduce) {
      img.layer { transition: none; }
    }

    /* an inside that own CSS draws: without more of that the picture has the whole tile, as it always has; it is cut off to corners of its own, not to those of the tile */
    .tile.camera.free { --_bg: var(--camera-bg); --_fg: var(--camera-fg); --_state: var(--camera-fg); overflow: visible; contain: none; }
    .tile.camera.free > .inside { border-radius: inherit; }
    .tile.camera.free > .inside > :is(.around, .head) { grid-area: 1 / 1; min-width: 0; min-height: 0; }
    .tile.camera.free > .inside > .head { display: flex; flex-flow: row; align-items: center; justify-content: flex-start; align-self: end; gap: var(--space-8); padding: var(--space-6) var(--space-12); }
    .tile.camera.free > .inside > .head > .icon { display: none; }
    .tile.camera.free > .inside > .head > .text { display: grid; gap: var(--space-2); min-width: 0; }
    .tile.camera.free > .inside .name, .tile.camera.free > .inside .state { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tile.camera.free > .inside .name { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .tile.camera.free > .inside .state { font-size: var(--type-label-s-size); line-height: var(--type-label-s-line); }
    /* its name and its time are there once: beside the picture where own CSS puts them clear of it, and else on it */
    :host(:not([captioned])) .tile.camera.free > .inside > .head { clip-path: inset(50%) !important; }
    :host([captioned]) .tile.camera.free .frame > :is(.scrim, .meta) { display: none; }
    /* as high as the plain one, with the name as that has it */
    .tile.camera.free > .keep { display: block; position: relative; min-height: var(--camera-min-height); }

    .tile.camera.free > .face.touch { position: absolute; width: auto; height: auto; overflow: visible; border-radius: inherit; }
    .tile.camera.free > .face > .frame, .tile.camera.free > .layer > .signs {
      position: absolute; inset: var(--_top, 0px) var(--_right, 0px) var(--_bottom, 0px) var(--_left, 0px); border-radius: var(--_round, inherit);
    }
    .tile.camera.free > .face > .frame { width: auto; height: auto; min-height: 0; }
    /* lower than the tile it is smaller, and no more of it is cut off */
    .tile.camera.free .frame > img.layer { inset: var(--_over, 0px) var(--_beside, 0px); width: calc(100% - 2 * var(--_beside, 0px)); height: calc(100% - 2 * var(--_over, 0px)); }
    .tile.camera.free > .layer > .signs { font-weight: var(--weight-regular); }
    /* never past the end of the picture, however narrow that is */
    .tile.camera.free > .layer .badge { max-width: calc(100% + var(--target-min) + var(--space-4)); }
    .tile.camera.free > .layer .badge > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    /* what is touched, and what the dashboard says, stay where they are on the picture */
    .tile.camera.free > :is(.more, .grip, .refresh, .retry) { z-index: var(--layer-box-controls); margin: var(--_top, 0px) var(--_right, 0px) var(--_bottom, 0px) 0; }
    .tile.camera.free > .retry { margin: calc((var(--_top, 0px) - var(--_bottom, 0px)) / 2) 0 0 calc((var(--_left, 0px) - var(--_right, 0px)) / 2); }
    .tile.camera.free > .more { transform: none; }
    /* while it is arranged, too, only own CSS keeps room beside it */
    :host([editing][density="compact"]) .tile.camera.free { padding-right: 0; }
    .tile.camera.free.motion { outline: none; }
    .tile.camera.free.motion > .layer { outline: var(--camera-outline-width) solid var(--camera-motion-outline); outline-offset: calc(var(--camera-outline-width) * -1); }
    .tile.camera.free:has(> .face:focus-visible) { outline: var(--focus-width) solid var(--focus-color); outline-offset: var(--focus-offset); }
  `];

  static override properties = {
    ...DeviceTileElement.properties,
    shownUrl: { state: true },
    pendingUrl: { state: true },
    updatedAt: { state: true },
    errorKind: { state: true },
    cooling: { state: true },
  };

  private declare shownUrl: string | null;
  private declare pendingUrl: string | null;
  private declare updatedAt: string | number | null;
  private declare errorKind: 'none' | 'error' | 'budget';
  private declare cooling: boolean;

  private shownIsBlob = false;
  private pendingIsBlob = false;
  private version = 0;
  private inView = false;
  private observer: IntersectionObserver | null = null;
  private stopAllowed: (() => void) | null = null;
  private stopStill: (() => void) | null = null;
  private fetchController: AbortController | null = null;
  private intervalTimer: ReturnType<typeof setTimeout> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private cooldownTimer: ReturnType<typeof setTimeout> | null = null;
  private backoffTimer: ReturnType<typeof setTimeout> | null = null;
  private errorCount = 0;
  private lastManualAt = 0;
  private lastImageKey = '';
  private lastImageUpdated: string | null = null;
  /** When the picture last asked for was made. */
  private askedUpdated: string | null = null;
  private loadedOnce = false;
  /** The tile whose inside own CSS draws; null while that is the plain one. */
  private framed: HTMLElement | null = null;
  /** Tells when own CSS leaves another room around the picture, or its name and its time take another. */
  private frameWatch: ResizeObserver | null = null;
  private stopHearing: (() => void) | null = null;
  /** On the picture and in what is said over it the values of the theme are those of the dashboard itself. */
  private stopKeeping: (() => void) | null = null;
  /** Its name and its time stand beside the picture. */
  private captioned = false;

  constructor() {
    super();
    this.shownUrl = null;
    this.pendingUrl = null;
    this.updatedAt = null;
    this.errorKind = 'none';
    this.cooling = false;
  }

  private readonly onVisibility = (): void => {
    this.syncFetching();
    this.requestUpdate();
  };

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener('visibilitychange', this.onVisibility);
    if (typeof IntersectionObserver === 'function') {
      this.observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.target === this) {
            this.inView = entry.isIntersecting;
            this.syncFetching();
            this.requestUpdate();
          }
        }
      });
      this.observer.observe(this);
    } else {
      this.inView = true;
    }
    this.bindAccess();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.observer?.disconnect();
    this.observer = null;
    this.stopAllowed?.();
    this.stopAllowed = null;
    this.stopStill?.();
    this.stopStill = null;
    this.clearMedia();
    this.stopTimers();
    this.watchFrame(null);
    // back on the page it asks for a picture as soon as it is seen
    this.inView = false;
    this.loadedOnce = false;
  }

  private bindAccess(): void {
    this.stopStill?.();
    this.stopStill = this.ctx?.camera?.onStill?.(this.onStill) ?? null;
    this.stopAllowed?.();
    this.stopAllowed = this.ctx?.camera?.onAllowed((allowed) => {
      if (!allowed) {
        this.clearMedia();
        this.stopTimers();
        this.errorKind = 'none';
        this.loadedOnce = false;
      } else {
        this.syncFetching();
      }
      this.requestUpdate();
    }) ?? null;
  }

  /** After standing still it goes on by itself: at once after an error, or for a picture that was missed meanwhile. */
  private readonly onStill = (): void => {
    const info = this.cameraData();
    const missed = info !== null && effectiveRefreshMode(info.camera, this.spec.refreshMode) === 'passive' && info.lastUpdated !== this.askedUpdated;
    if (missed || this.errorCount > 0) {
      this.errorCount = 0;
      this.loadedOnce = false;
    }
    this.syncFetching();
  };

  private stopTimers(): void {
    if (this.intervalTimer !== null) clearTimeout(this.intervalTimer);
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    if (this.cooldownTimer !== null) clearTimeout(this.cooldownTimer);
    if (this.backoffTimer !== null) clearTimeout(this.backoffTimer);
    this.intervalTimer = null;
    this.debounceTimer = null;
    this.cooldownTimer = null;
    this.backoffTimer = null;
    this.cooling = false;
  }

  private revokeUrl(url: string | null, isBlob: boolean): void {
    if (url && isBlob && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }

  private clearMedia(): void {
    this.fetchController?.abort();
    this.fetchController = null;
    this.revokeUrl(this.pendingUrl, this.pendingIsBlob);
    this.revokeUrl(this.shownUrl, this.shownIsBlob);
    this.pendingUrl = null;
    this.shownUrl = null;
    this.pendingIsBlob = false;
    this.shownIsBlob = false;
    this.updatedAt = null;
  }

  private cameraData(): { camera: Camera; imageId: string | null; lastUpdated: string | null } | null {
    const device = this.ctx?.store.getDevice(this.spec.deviceId);
    if (!device) return null;
    const camera = cameraOf(device);
    if (!camera) return null;
    const image = resolveCameraImage(camera, this.spec.imageId);
    return { camera, imageId: image?.id ?? null, lastUpdated: image?.lastUpdated ?? null };
  }

  private isAllowed(): boolean {
    return this.ctx?.camera ? this.ctx.camera.allowed() : false;
  }

  private canAutoFetch(): boolean {
    if (!this.isConnected) return false;
    const access = this.ctx?.camera;
    if (!access || !access.allowed()) return false;
    if (access.paused() || access.still?.()) return false;
    if (this.ctx.status().route === null) return false;
    if (this.editing) return false;
    if (document.visibilityState !== 'visible') return false;
    if (!this.inView) return false;
    return true;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has('ctx') && this.isConnected) this.bindAccess();
    if (!this.isAllowed()) {
      if (this.shownUrl !== null || this.pendingUrl !== null) this.clearMedia();
      this.stopTimers();
      this.loadedOnce = false;
      return;
    }
    const info = this.cameraData();
    const imageKey = info?.imageId ? `${this.spec.deviceId}:${info.imageId}` : '';
    if (imageKey !== this.lastImageKey) {
      this.clearMedia();
      if (this.intervalTimer !== null) { clearTimeout(this.intervalTimer); this.intervalTimer = null; }
      if (this.debounceTimer !== null) { clearTimeout(this.debounceTimer); this.debounceTimer = null; }
      if (this.backoffTimer !== null) { clearTimeout(this.backoffTimer); this.backoffTimer = null; }
      this.lastImageKey = imageKey;
      this.lastImageUpdated = info?.lastUpdated ?? null;
      this.errorCount = 0;
      this.errorKind = 'none';
      this.loadedOnce = false;
    } else if (info && info.lastUpdated !== this.lastImageUpdated) {
      this.lastImageUpdated = info.lastUpdated;
      const mode = effectiveRefreshMode(info.camera, this.spec.refreshMode);
      if (mode === 'passive' && this.canAutoFetch()) this.scheduleDebounce();
    }
    // Assign served pendingUrl before render so image fallback does not trigger a second update cycle.
    if (
      info?.imageId
      && this.ctx?.camera?.mode === 'served'
      && this.canAutoFetch()
      && effectiveRefreshMode(info.camera, this.spec.refreshMode) !== 'manual'
      && !this.loadedOnce
      && this.pendingUrl === null
      && this.backoffTimer === null
    ) {
      this.loadedOnce = true;
      this.requestFrame(false);
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    this.syncFetching();
  }

  protected override firstUpdated(): void {
    super.firstUpdated();
    // where own CSS brings something slowly is known once it is there
    for (const ended of ['animationend', 'transitionend']) this.renderRoot.addEventListener(ended, () => this.place());
  }

  // ----- an inside that own CSS draws -----

  /** A shape of the theme alone is no reason to draw it anew: cut to one it would lose pieces of its picture. */
  protected override mayDraw(device?: Device): boolean {
    return (this.ctx.box?.version ?? 0) >= FREES_FROM && super.mayDraw(device);
  }

  protected override get cut(): null {
    return null;
  }

  /** Somebody tampers with it: an alarm, which it still tells of when it does not answer any more. */
  private get tampered(): boolean {
    const info = this.cameraData();
    return info !== null && cameraState(info.camera).tamper;
  }

  protected override get drawsFree(): boolean {
    return super.drawsFree && !this.tampered;
  }

  protected override get nameless(): boolean {
    return super.nameless || (this.placeFree && this.tampered);
  }

  protected override watchInside(): void {
    const box = this.isConnected && this.drawsFree ? this.renderRoot.querySelector<HTMLElement>('.tile.free') : null;
    this.nameFit.follow(box, box && this.editing ? sectionOf(box) : box);
    this.watchFrame(box);
    this.measureInside();
  }

  /** After every drawing: what own CSS leaves around the picture, and where it puts its name and its time. */
  private watchFrame(box: HTMLElement | null): void {
    if (box !== this.framed) {
      this.frameWatch?.disconnect();
      this.stopHearing?.();
      this.stopKeeping?.();
      for (const name of PLACED) this.framed?.style.removeProperty(name);
      [this.framed, this.stopHearing, this.stopKeeping] = [box, null, null];
      this.removeAttribute('captioned');
    }
    if (!box || typeof ResizeObserver === 'undefined') return;
    this.stopKeeping ??= keepTheme(this, [...box.querySelectorAll<HTMLElement>(':scope > :is(.face, .layer)')]);
    // own CSS can put things elsewhere in a window of another height, or while less movement is asked for
    this.stopHearing ??= hearConditions(() => this.place());
    this.frameWatch ??= new ResizeObserver(() => this.place());
    // it tells of what it begins to watch once that is laid out and before it is seen: so after every drawing it begins again
    for (const own of [box, ...box.querySelectorAll('.inside > .around, .inside .name, .inside .state')]) {
      this.frameWatch.unobserve(own);
      this.frameWatch.observe(own);
    }
  }

  /** Puts the picture, and all that stands on it, in what own CSS leaves free: never further from a side than that may be, and with no more of it cut off. */
  private place(): void {
    const box = this.framed;
    if (!box || box.offsetWidth === 0) return;
    const [around, words] = [box.querySelector<HTMLElement>('.inside > .around')!, [...box.querySelectorAll<HTMLElement>('.inside .name, .inside .state')]];
    type Place = ReturnType<typeof placesIn>[number];
    const [{ width, height }, frame, ...places] = placesIn(box, [box, around, ...words]) as [Place, Place, ...Place[]];
    const [own, style] = [getComputedStyle(around), getComputedStyle(box)];
    const read = (from: CSSStyleDeclaration, name: string): number => Number.parseFloat(from.getPropertyValue(name)) || 0;
    const seen = frame.width > 0 && frame.height > 0;
    const thick = Object.fromEntries(SIDES.map((side) => [side, read(own, `border-${side}-width`) + read(own, `padding-${side}`)])) as unknown as Sides;
    const free: Sides = seen ? { top: frame.top + thick.top, right: width - frame.left - frame.width + thick.right, bottom: height - frame.top - frame.height + thick.bottom, left: frame.left + thick.left } : { top: 0, right: 0, bottom: 0, left: 0 };
    // words that own CSS hides, or that are not whole within the tile, are on the picture too
    const whole = places.every(({ left, top, width: wide, height: high }, at) => (
      wide > 0 && high > 0 && left >= -1 && top >= -1 && left + wide <= width + 1 && top + high <= height + 1 && getComputedStyle(words[at]!).visibility !== 'hidden'));
    const { sides, beside } = placePicture({
      height, around: free, lines: whole ? places.map(({ top, height: high }) => ({ top, bottom: top + high })) : null,
      least: leastHigh({ height, touch: read(style, '--target-min'), again: box.querySelector(':scope > .retry') !== null }),
    });
    // a line around the tile takes room too, and they count from within that
    const line: Sides = { top: box.clientTop, left: box.clientLeft, right: box.offsetWidth - box.clientWidth - box.clientLeft, bottom: box.offsetHeight - box.clientHeight - box.clientTop };
    const inset = Object.fromEntries(SIDES.map((side) => [side, Math.max(0, sides[side] - line[side])])) as unknown as Sides;
    const size = {
      width: width - line.left - inset.left - inset.right - line.right, height: height - line.top - inset.top - inset.bottom - line.bottom,
    };
    const corner = (from: CSSStyleDeclaration): number => read(from, 'border-top-left-radius') * (from.getPropertyValue('border-top-left-radius').includes('%') ? Math.min(width, height) / 100 : 1);
    const inFrame = seen && corner(own) > 0;
    const round = cornersOf({ size, own: corner(inFrame ? own : style), theme: read(style, '--camera-radius'), room: Math.min(...Object.values(inFrame ? thick : sides)) });
    const image = box.querySelector<HTMLImageElement>('img.shown');
    const picture = image?.naturalWidth && image.naturalHeight ? { width: image.naturalWidth, height: image.naturalHeight } : null;
    // one that is asked to be whole is that by itself, whatever it stands in
    const { beside: aside, over } = this.panel || this.spec.fit === 'contain' ? { beside: 0, over: 0 } : roomBeside({ tile: { width, height }, frame: size, picture });
    for (const [name, far] of Object.entries({ ...inset, round, beside: aside, over })) box.style.setProperty(`--_${name}`, pixels(far));
    if (this.toggleAttribute('captioned', beside) !== this.captioned) {
      this.captioned = beside;
      this.measureInside();
    }
  }

  /**
   * Whether its name and its time can be read where own CSS puts them. On the picture they are those of the dashboard, and what is
   * touched is out of the reach of that CSS. While it is arranged nothing is measured.
   */
  private measureInside(): void {
    const { framed: box, captioned } = this;
    if (!box || this.editing) {
      this.insideWatch.stop();
      return;
    }
    const { report, house } = this.ctx.box!;
    const inside = box.querySelector<HTMLElement>('.inside')!;
    // on one that does not answer the dashboard veils them
    const texts = (): Lettered[] => (captioned && this.view.state !== 'unavailable' ? [...inside.querySelectorAll('.name, .state')].map((text) => ({ text, plain: null })) : []);
    this.insideWatch.follow({
      box, place: null, strip: null, key: this.insideKey, kind: this.spec.kind, state: `${tileStatePart(this.view.state)} ${captioned ? 'beside' : 'on it'}`, report,
      measure: { controls: () => 'ok', texts: () => measureTexts({ box, inside, texts: texts(), house }), moving: () => unfinished({ box, inside, texts: texts() }) },
    });
  }

  private syncFetching(): void {
    const info = this.cameraData();
    if (!info || !info.imageId || !this.canAutoFetch()) {
      if (this.intervalTimer !== null) { clearTimeout(this.intervalTimer); this.intervalTimer = null; }
      if (this.debounceTimer !== null) { clearTimeout(this.debounceTimer); this.debounceTimer = null; }
      if (this.backoffTimer !== null) { clearTimeout(this.backoffTimer); this.backoffTimer = null; }
      return;
    }
    const mode = effectiveRefreshMode(info.camera, this.spec.refreshMode);
    if (mode === 'manual') {
      if (this.intervalTimer !== null) { clearTimeout(this.intervalTimer); this.intervalTimer = null; }
      return;
    }
    if (!this.loadedOnce && !this.fetchController && this.pendingUrl === null && this.backoffTimer === null) {
      this.loadedOnce = true;
      this.requestFrame(false);
    }
    if (
      mode === 'interval'
      && this.loadedOnce
      && !this.fetchController
      && this.pendingUrl === null
      && this.intervalTimer === null
      && this.backoffTimer === null
      && this.errorCount === 0
    ) {
      this.scheduleInterval();
    }
  }

  private scheduleDebounce(): void {
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.canAutoFetch()) this.requestFrame(false);
    }, CAMERA_DEBOUNCE_MS);
  }

  private scheduleInterval(): void {
    if (this.intervalTimer !== null) clearTimeout(this.intervalTimer);
    this.intervalTimer = setTimeout(() => {
      this.intervalTimer = null;
      if (!this.canAutoFetch()) return;
      // a camera on mains is asked for a new picture; one on a battery is never woken by the interval
      const info = this.cameraData();
      this.requestFrame(info !== null && !info.camera.isBattery);
    }, CAMERA_INTERVAL_MS);
  }

  private scheduleBackoff(): void {
    if (this.intervalTimer !== null) { clearTimeout(this.intervalTimer); this.intervalTimer = null; }
    if (this.backoffTimer !== null) clearTimeout(this.backoffTimer);
    const delay = CAMERA_BACKOFF_MS[Math.min(this.errorCount, CAMERA_BACKOFF_MS.length - 1)]!;
    this.errorCount += 1;
    this.backoffTimer = setTimeout(() => {
      this.backoffTimer = null;
      if (this.canAutoFetch()) this.requestFrame(false);
    }, delay);
  }

  private manualRefresh = (event: Event): void => {
    event.stopPropagation();
    const now = Date.now();
    if (!this.isAllowed() || this.ctx.status().route === null) return;
    if (now - this.lastManualAt < CAMERA_COOLDOWN_MS) return;
    this.lastManualAt = now;
    this.cooling = true;
    if (this.cooldownTimer !== null) clearTimeout(this.cooldownTimer);
    this.cooldownTimer = setTimeout(() => {
      this.cooldownTimer = null;
      this.cooling = false;
    }, CAMERA_COOLDOWN_MS);
    if (this.backoffTimer !== null) { clearTimeout(this.backoffTimer); this.backoffTimer = null; }
    this.errorCount = 0;
    this.loadedOnce = true;
    this.requestFrame(true);
  };

  private requestFrame(fresh: boolean): void {
    const access = this.ctx?.camera;
    const info = this.cameraData();
    if (!access || !access.allowed() || !info || !info.imageId) return;
    if (this.ctx.status().route === null) return;

    const imageId = info.imageId;
    this.askedUpdated = info.lastUpdated;
    this.version += 1;
    const version = this.version;

    if (access.mode === 'served') {
      this.revokeUrl(this.pendingUrl, this.pendingIsBlob);
      this.pendingIsBlob = false;
      this.pendingUrl = cameraImagePath(this.spec.deviceId, imageId, { fresh, version });
      return;
    }

    if (!access.fetchBlob) return;
    this.fetchController?.abort();
    const controller = new AbortController();
    this.fetchController = controller;
    void access.fetchBlob(this.spec.deviceId, imageId, { fresh, priority: 'normal', signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted || this.fetchController !== controller || !this.isAllowed() || !this.isConnected) return;
        this.fetchController = null;
        this.errorCount = 0;
        this.errorKind = 'none';
        if (data.updatedAt) this.updatedAt = data.updatedAt;
        else this.updatedAt = Date.now();
        this.revokeUrl(this.pendingUrl, this.pendingIsBlob);
        const blob = new Blob([data.bytes as BlobPart], { type: data.type });
        this.pendingUrl = URL.createObjectURL(blob);
        this.pendingIsBlob = true;
        const current = this.cameraData();
        if (current && effectiveRefreshMode(current.camera, this.spec.refreshMode) === 'interval' && this.canAutoFetch() && this.intervalTimer === null) {
          this.scheduleInterval();
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || this.fetchController !== controller || !this.isConnected) return;
        this.fetchController = null;
        if (isBudgetError(error)) {
          this.errorKind = 'budget';
          return;
        }
        this.errorKind = 'error';
        this.scheduleBackoff();
      });
  }

  /** Now it is known how large the picture is itself. */
  private onShownLoad = (): void => this.place();

  private onPendingLoad = (): void => {
    if (!this.pendingUrl) return;
    const oldUrl = this.shownUrl;
    const oldIsBlob = this.shownIsBlob;
    this.shownUrl = this.pendingUrl;
    this.shownIsBlob = this.pendingIsBlob;
    this.pendingUrl = null;
    this.pendingIsBlob = false;
    this.errorCount = 0;
    this.errorKind = 'none';
    if (!this.shownIsBlob) {
      this.updatedAt = this.cameraData()?.lastUpdated ?? Date.now();
    }
    this.revokeUrl(oldUrl, oldIsBlob);
    const info = this.cameraData();
    if (info && effectiveRefreshMode(info.camera, this.spec.refreshMode) === 'interval' && this.canAutoFetch() && this.intervalTimer === null) {
      this.scheduleInterval();
    }
  };

  private onPendingError = (): void => {
    this.revokeUrl(this.pendingUrl, this.pendingIsBlob);
    this.pendingUrl = null;
    this.pendingIsBlob = false;
    this.errorKind = 'error';
    this.scheduleBackoff();
  };

  private renderBadges(info: { camera: Camera; imageId: string | null }, paused: boolean) {
    const { t } = this.ctx;
    const st = cameraState(info.camera);
    const mode = effectiveRefreshMode(info.camera, this.spec.refreshMode);
    const part = this.onPicture('camera-badge');
    const badges = [];
    if (!this.isAllowed()) {
      badges.push(html`<span class="badge" part=${part}><mh-icon name="lock"></mh-icon><span>${t('camera.lockedShort')}</span></span>`);
      return badges;
    }
    if (st.tamper) {
      badges.push(html`<span class="badge tamper" part=${part}><mh-icon name="error" .set=${'material'} filled></mh-icon><span>${t('camera.tamper')}</span></span>`);
    } else if (st.motion) {
      badges.push(html`<span class="badge motion" part=${part}><mh-icon name="sensors" filled></mh-icon><span>${t('camera.motion')}</span></span>`);
    }
    if (paused) {
      badges.push(html`<span class="badge" part=${part}><mh-icon name="pause"></mh-icon><span>${t('camera.paused')}</span></span>`);
    } else if (mode === 'passive') {
      badges.push(html`<span class="badge" part=${part}><mh-icon name="eco"></mh-icon><span>${t('camera.batterySaverShort')}</span></span>`);
    }
    if (st.battery !== null) {
      badges.push(html`<span class="badge" part=${part}><mh-icon name="battery_full"></mh-icon><span>${Math.round(st.battery)}%</span></span>`);
    }
    if (st.lightOn === true) {
      badges.push(html`<span class="badge" part=${part}><mh-icon name="lightbulb" filled></mh-icon><span>${t('tile.on')}</span></span>`);
    }
    return badges;
  }

  private renderPlaceholder(icon: 'lock' | 'videocam_off', text: string) {
    return html`<div class="placeholder">
      <mh-icon name=${icon}></mh-icon>
      <span class="placeholder-text">${text}</span>
    </div>`;
  }

  /** A name for something on the picture, which only the plain tile gives it. */
  private onPicture(name: string): string | typeof nothing {
    return this.reach === 'plain' ? name : nothing;
  }

  /** What lies around the picture, for own CSS to draw: a frame, and its name and its time, which stand on it without more of that. */
  private renderAround(sub: string): TemplateResult {
    return html`<div class="outer inside" part=${this.inner('tile-inside')} aria-hidden="true">
      <div class="backdrop" part=${this.inner('tile-backdrop')}></div>
      <div class="around" part=${this.inner('camera-frame')}></div>
      <div class="head" part=${this.inner('tile-head')}>
        <span class="icon" part=${this.inner('tile-icon')}>${this.renderIcon(false)}</span>
        <span class="text" part=${this.inner('tile-text')}><span class="name" part=${this.inner('tile-name')}>${this.view.name}</span>${sub ? html`<span class="state" part=${this.inner('tile-state')}>${sub}</span>` : nothing}</span>
      </div>
    </div>`;
  }

  /** The box, what is touched and the picture are the same elements in either drawing: no picture is asked for anew, and the focus stays. */
  protected override renderBox(free: boolean): TemplateResult {
    const { t } = this.ctx;
    const { view } = this;
    const info = this.cameraData();
    const allowed = this.isAllowed();
    const paused = this.ctx.camera?.paused() ?? false;
    const offline = this.ctx.status().route === null;
    const st = info ? cameraState(info.camera) : null;
    const hasImage = Boolean(this.shownUrl);
    const nameless = this.reach === 'none';
    const classes = [
      'tile',
      'camera',
      free ? 'free' : '',
      nameless ? 'nameless' : '',
      hasImage && allowed ? 'has-image' : '',
      st?.tamper ? 'tamper' : st?.motion ? 'motion' : '',
      this.spec.fit === 'contain' ? 'fit-contain' : '',
      this.waitingClass.trim(),
    ].filter(Boolean).join(' ');
    const age = cameraAgeText(this.updatedAt ?? info?.lastUpdated ?? null, Date.now(), t);
    const alt = cameraAltText(view.name, this.updatedAt ?? info?.lastUpdated ?? null, Date.now(), t);
    const showRetry = allowed && !offline && Boolean(info?.imageId) && this.errorKind === 'error' && !hasImage && !this.editing;
    const mode = info ? effectiveRefreshMode(info.camera, this.spec.refreshMode) : 'manual';
    const sub = !allowed
      ? t('camera.lockedShort')
      : this.errorKind === 'budget'
        ? t('camera.budget')
        : age ?? (mode === 'passive' ? t('camera.batterySaver') : '');
    const placeholder = !allowed
      ? this.renderPlaceholder('lock', t('camera.locked'))
      : !info?.imageId && !hasImage
        ? this.renderPlaceholder('videocam_off', t('camera.noImage'))
        : (this.errorKind === 'error' || (offline && !hasImage)) && !hasImage
          ? this.renderPlaceholder('videocam_off', t('camera.unavailable'))
          : nothing;
    const badges = info ? html`<div class="badges">${this.renderBadges(info, paused)}</div>` : nothing;
    const notice = hasImage && allowed && this.errorKind === 'budget' ? html`<div class="notice">${t('camera.budget')}</div>` : nothing;
    const meta = html`<div class="meta" part=${this.onPicture('camera-meta')}>
            <span class="meta-text">
              <span class="name" part=${this.onPicture('tile-name')}>${view.name}</span>
              ${sub ? html`<span class="sub" part=${this.onPicture('tile-state')}>${sub}</span>` : nothing}
            </span>
          </div>`;

    return html`<div class=${classes} part=${nameless ? nothing : this.partNames('camera')} @click=${(event: MouseEvent) => this.tapped(event)}>
      ${free ? this.renderAround(sub) : nothing}
      <div class=${free ? 'face touch' : 'face'} role="button" tabindex="0"
        aria-label=${this.editing ? this.editLabel(view.name) : alt} aria-describedby=${this.helpId}
        @keydown=${(event: KeyboardEvent) => this.onKey(event)}>
        <div class="frame" aria-live="off">
          ${allowed && this.shownUrl ? html`<img class="layer shown" src=${this.shownUrl} alt=${alt} @load=${this.onShownLoad} />` : nothing}
          ${allowed && this.pendingUrl ? html`<img class="layer pending" src=${this.pendingUrl} alt="" aria-hidden="true" @load=${this.onPendingLoad} @error=${this.onPendingError} />` : nothing}
          ${free ? nothing : placeholder}
          ${hasImage && allowed ? html`<div class="scrim" aria-hidden="true"></div>` : nothing}
          ${free ? nothing : badges}
          ${free ? nothing : notice}
          ${meta}
        </div>
      </div>
      ${free ? html`<div class="keep" inert aria-hidden="true">${meta}</div>` : nothing}
      ${showRetry ? html`<button class="retry" type="button" @pointerdown=${(event: Event) => event.stopPropagation()} @click=${this.manualRefresh}>${t('camera.retry')}</button>` : nothing}
      ${allowed && info?.imageId && !this.editing ? html`<button class="refresh" type="button"
        aria-label=${t('camera.refresh')}
        ?disabled=${offline || this.cooling}
        @pointerdown=${(event: Event) => event.stopPropagation()}
        @click=${this.manualRefresh}><mh-icon name="refresh"></mh-icon></button>` : nothing}
      ${this.editing ? (this.sizing || this.panel ? nothing : html`<span class="grip hit" data-grip><mh-icon name="drag_indicator"></mh-icon></span>`) : this.renderMore('button')}
      ${free
        ? html`<div class="layer"><div class="signs" aria-hidden="true">${placeholder}${badges}${notice}</div>${this.renderResizeHandle()}</div>`
        : this.renderResizeHandle()}${this.renderHelp()}
    </div>`;
  }
}

if (!customElements.get('mh-camera-tile')) customElements.define('mh-camera-tile', MhCameraTile);

declare global {
  interface HTMLElementTagNameMap { 'mh-camera-tile': MhCameraTile }
}
