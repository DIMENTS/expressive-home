import { css, html, nothing, type PropertyValues } from 'lit';
import { cameraOf, cameraState, type Camera } from '../../controls/camera';
import type { TileSpec } from '../../dashboard/types';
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
import { tileStatePart } from '../part-names';
import { DeviceTileElement } from './tile-base';
import '../parts/icon';

type CameraSpec = Extract<TileSpec, { kind: 'camera' }>;

/**
 * Displays a still snapshot tile for a camera or doorbell with images. Supports served same-origin
 * `<img>` loading (no `blob:` URLs) and API-key blob loading with strict `URL.revokeObjectURL` cleanup.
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
    .layer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
      opacity: 0;
      transition: opacity var(--motion-effects);
    }
    .layer.shown { opacity: 1; }
    .tile.camera.fit-contain .layer,
    :host([panel]) .layer {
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
    }
    .tile.camera .more {
      position: absolute;
      top: var(--space-4);
      inset-inline-end: var(--space-4);
      color: var(--camera-scrim-fg);
      background: var(--camera-badge-bg);
      border-radius: var(--shape-full);
    }
    @media (prefers-reduced-motion: reduce) {
      .layer { transition: none; }
    }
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
  private fetchController: AbortController | null = null;
  private intervalTimer: ReturnType<typeof setTimeout> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private cooldownTimer: ReturnType<typeof setTimeout> | null = null;
  private backoffTimer: ReturnType<typeof setTimeout> | null = null;
  private errorCount = 0;
  private lastManualAt = 0;
  private lastImageKey = '';
  private lastImageUpdated: string | null = null;
  private loadedOnce = false;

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
    this.bindAllowed();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.observer?.disconnect();
    this.observer = null;
    this.stopAllowed?.();
    this.stopAllowed = null;
    this.clearMedia();
    this.stopTimers();
  }

  private bindAllowed(): void {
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

  protected override openDevice(): void {
    this.ctx.actions.openDevice(this.spec.deviceId, this.spec.id);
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
    const access = this.ctx?.camera;
    if (!access || !access.allowed()) return false;
    if (access.paused()) return false;
    if (this.ctx.status().route === null) return false;
    if (this.editing) return false;
    if (document.visibilityState !== 'visible') return false;
    if (!this.inView) return false;
    return true;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has('ctx')) this.bindAllowed();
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
    const badges = [];
    if (!this.isAllowed()) {
      badges.push(html`<span class="badge" part="camera-badge"><mh-icon name="lock"></mh-icon><span>${t('camera.lockedShort')}</span></span>`);
      return badges;
    }
    if (st.tamper) {
      badges.push(html`<span class="badge tamper" part="camera-badge"><mh-icon name="error" filled></mh-icon><span>${t('camera.tamper')}</span></span>`);
    } else if (st.motion) {
      badges.push(html`<span class="badge motion" part="camera-badge"><mh-icon name="sensors" filled></mh-icon><span>${t('camera.motion')}</span></span>`);
    }
    if (paused) {
      badges.push(html`<span class="badge" part="camera-badge"><mh-icon name="pause"></mh-icon><span>${t('camera.paused')}</span></span>`);
    } else if (mode === 'passive') {
      badges.push(html`<span class="badge" part="camera-badge"><mh-icon name="eco"></mh-icon><span>${t('camera.batterySaverShort')}</span></span>`);
    }
    if (st.battery !== null) {
      badges.push(html`<span class="badge" part="camera-badge"><mh-icon name="battery_full"></mh-icon><span>${Math.round(st.battery)}%</span></span>`);
    }
    if (st.lightOn === true) {
      badges.push(html`<span class="badge" part="camera-badge"><mh-icon name="lightbulb" filled></mh-icon><span>${t('tile.on')}</span></span>`);
    }
    return badges;
  }

  private renderPlaceholder(icon: 'lock' | 'videocam_off', text: string) {
    return html`<div class="placeholder">
      <mh-icon name=${icon}></mh-icon>
      <span class="placeholder-text">${text}</span>
    </div>`;
  }

  override render() {
    const { t } = this.ctx;
    const { view } = this;
    const info = this.cameraData();
    const allowed = this.isAllowed();
    const paused = this.ctx.camera?.paused() ?? false;
    const offline = this.ctx.status().route === null;
    const st = info ? cameraState(info.camera) : null;
    const hasImage = Boolean(this.shownUrl);
    const classes = [
      'tile',
      'camera',
      hasImage && allowed ? 'has-image' : '',
      st?.tamper ? 'tamper' : st?.motion ? 'motion' : '',
      this.spec.fit === 'contain' ? 'fit-contain' : '',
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

    const outerParts = ['tile', 'camera', tileStatePart(view.state), this.wide ? 'wide' : ''].filter(Boolean).join(' ');
    return html`<div class=${classes} part=${outerParts} @click=${() => this.activate()}>
      <div class="face" role="button" tabindex="0"
        aria-label=${this.editing ? this.editLabel(view.name) : alt}
        @keydown=${(event: KeyboardEvent) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          this.activate();
        }}>
        <div class="frame" aria-live="off">
          ${allowed && this.shownUrl ? html`<img class="layer shown" src=${this.shownUrl} alt=${alt} />` : nothing}
          ${allowed && this.pendingUrl ? html`<img class="layer pending" src=${this.pendingUrl} alt="" aria-hidden="true" @load=${this.onPendingLoad} @error=${this.onPendingError} />` : nothing}
          ${!allowed
            ? this.renderPlaceholder('lock', t('camera.locked'))
            : !info?.imageId && !hasImage
              ? this.renderPlaceholder('videocam_off', t('camera.noImage'))
              : (this.errorKind === 'error' || (offline && !hasImage)) && !hasImage
                ? this.renderPlaceholder('videocam_off', t('camera.unavailable'))
                : nothing}
          ${hasImage && allowed ? html`<div class="scrim" aria-hidden="true"></div>` : nothing}
          ${info ? html`<div class="badges">${this.renderBadges(info, paused)}</div>` : nothing}
          ${hasImage && allowed && this.errorKind === 'budget' ? html`<div class="notice">${t('camera.budget')}</div>` : nothing}
          <div class="meta" part="camera-meta">
            <span class="meta-text">
              <span class="name" part="tile-name">${view.name}</span>
              ${sub ? html`<span class="sub" part="tile-state">${sub}</span>` : nothing}
            </span>
          </div>
        </div>
      </div>
      ${showRetry ? html`<button class="retry" type="button" @pointerdown=${(event: Event) => event.stopPropagation()} @click=${this.manualRefresh}>${t('camera.retry')}</button>` : nothing}
      ${allowed && info?.imageId && !this.editing ? html`<button class="refresh" type="button"
        aria-label=${t('camera.refresh')}
        ?disabled=${offline || this.cooling}
        @pointerdown=${(event: Event) => event.stopPropagation()}
        @click=${this.manualRefresh}><mh-icon name="refresh"></mh-icon></button>` : nothing}
      ${this.editing ? (this.sizing || this.panel ? nothing : html`<span class="grip hit" data-grip><mh-icon name="drag_indicator"></mh-icon></span>`) : html`<button class="more hit" type="button" aria-label=${t('tile.more', { name: view.name })}
        @pointerdown=${(event: Event) => event.stopPropagation()}
        @click=${(event: Event) => { event.stopPropagation(); this.openDevice(); }}><mh-icon name="more_vert"></mh-icon></button>`}
      ${this.renderResizeHandle()}
    </div>`;
  }
}

if (!customElements.get('mh-camera-tile')) customElements.define('mh-camera-tile', MhCameraTile);

declare global {
  interface HTMLElementTagNameMap { 'mh-camera-tile': MhCameraTile }
}
