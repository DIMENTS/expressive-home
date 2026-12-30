import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { cameraOf, cameraState, type Camera } from '../../controls/camera';
import { isDangerous, isGuarded } from '../../controls/danger';
import { find } from '../../controls/find';
import type { CameraQuickAction, TileSpec } from '../../dashboard/types';
import type { CapabilityValue, Device } from '../../homey/types';
import type { UiContext } from '../app/context';
import {
  CAMERA_BACKOFF_MS,
  CAMERA_COOLDOWN_MS,
  CAMERA_DETAIL_INTERVAL_MS,
  cameraAgeText,
  cameraAltText,
  cameraImagePath,
  isBudgetError,
  resolveCameraImage,
} from '../model/camera-view';
import { askDanger } from './ask-danger';
import type { MhHoldButton } from './hold-button';
import { keptLetters, sharedStyles } from './shared-styles';
import './button';
import './hold-button';
import './icon';

type CameraTile = Extract<TileSpec, { kind: 'camera' }>;

/**
 * The picture of a camera or doorbell, in the window of the device and in what a flow puts on a wall tablet. Contains no
 * `part` attributes: windows are left out of the parts that own CSS can reach.
 */
export class MhCameraView extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    device: { attribute: false },
    cameraTile: { attribute: false },
    enabled: { type: Boolean },
    active: { type: Boolean },
    plain: { type: Boolean },
    selectedImageId: { state: true },
    shownUrl: { state: true },
    pendingUrl: { state: true },
    updatedAt: { state: true },
    errorKind: { state: true },
    cooling: { state: true },
    fullscreen: { type: Boolean, reflect: true },
  };

  declare ctx: UiContext;
  declare device: Device | null;
  declare cameraTile: CameraTile | null;
  declare enabled: boolean;
  declare active: boolean;
  /** Only the picture and its lenses: whoever shows it has buttons of their own. */
  declare plain: boolean;
  private declare selectedImageId: string | null;
  private declare shownUrl: string | null;
  private declare pendingUrl: string | null;
  private declare updatedAt: string | number | null;
  private declare errorKind: 'none' | 'error' | 'budget';
  private declare cooling: boolean;
  declare fullscreen: boolean;

  private shownIsBlob = false;
  private pendingIsBlob = false;
  private version = 0;
  private stopAllowed: (() => void) | null = null;
  private fetchController: AbortController | null = null;
  private intervalTimer: ReturnType<typeof setTimeout> | null = null;
  private cooldownTimer: ReturnType<typeof setTimeout> | null = null;
  private lastManualAt = 0;
  private lastImageKey = '';
  private lastDeviceId: string | null = null;
  /** The tile it was last opened from, also after it closed. */
  private lastTileId: string | null = null;
  private loadedOnce = false;

  constructor() {
    super();
    this.device = null;
    this.cameraTile = null;
    this.enabled = true;
    this.active = true;
    this.plain = false;
    this.selectedImageId = null;
    this.shownUrl = null;
    this.pendingUrl = null;
    this.updatedAt = null;
    this.errorKind = 'none';
    this.cooling = false;
    this.fullscreen = false;
  }

  static override styles = [sharedStyles, css`
    :host {
      display: grid;
      ${keptLetters}
      gap: var(--space-12);
    }
    :host([fullscreen]) {
      position: fixed;
      inset: 0;
      z-index: var(--layer-camera-fullscreen);
      background: var(--c-scrim);
      padding: var(--space-16);
      align-content: center;
    }
    .stage {
      position: relative;
      width: 100%;
      aspect-ratio: var(--camera-ratio);
      max-height: var(--camera-view-max-height);
      background: var(--camera-bg);
      color: var(--camera-fg);
      border-radius: var(--camera-radius);
      overflow: hidden;
      /* whoever shows it may dim the picture, and only the picture */
      filter: var(--camera-picture-filter, none);
    }
    :host([fullscreen]) .stage {
      max-height: 100%;
    }
    .layer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
      opacity: 0;
      transition: opacity var(--motion-effects);
    }
    .layer.shown { opacity: 1; }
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
    .lenses, .actions, .quick {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-8);
    }
    .lens, .action {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-6);
      min-height: var(--target-min);
      padding: 0 var(--space-16);
      border: 0;
      border-radius: var(--shape-full);
      background: var(--c-surface-container-high);
      color: var(--c-on-surface);
      font: inherit;
      font-size: var(--type-label-m-size);
      line-height: var(--type-label-m-line);
      cursor: pointer;
      --icon-size: var(--icon-m);
    }
    /* whoever shows it may give the lenses colours of its own, such as those of the night */
    .lens {
      background: var(--camera-lens-bg, var(--c-surface-container-high));
      color: var(--camera-lens-fg, var(--c-on-surface));
    }
    .lens[aria-pressed="true"] {
      background: var(--camera-lens-on-bg, var(--c-secondary-container));
      color: var(--camera-lens-on-fg, var(--c-on-secondary-container));
    }
    .action {
      flex: 1 1 0;
    }
    .action:disabled, .lens:disabled {
      cursor: default;
      opacity: var(--state-disabled-content);
    }
    .lens:focus-visible, .action:focus-visible {
      outline: var(--focus-width) solid var(--focus-color);
      outline-offset: var(--focus-offset);
    }
    .quick {
      flex-direction: column;
    }
    .quick > * {
      width: 100%;
    }
    .quick mh-hold-button {
      display: block;
    }
    .exit-fullscreen {
      position: absolute;
      top: var(--space-8);
      inset-inline-end: var(--space-8);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: var(--target-min);
      min-height: var(--target-min);
      padding: 0 var(--space-12);
      border: 0;
      border-radius: var(--shape-full);
      background: var(--camera-badge-bg);
      color: var(--camera-badge-fg);
      font: inherit;
      font-size: var(--type-label-m-size);
      line-height: var(--type-label-m-line);
      cursor: pointer;
      --icon-size: var(--icon-m);
    }
    .exit-fullscreen:focus-visible {
      outline: var(--focus-width) solid var(--focus-color);
      outline-offset: var(--focus-offset);
    }
    @media (prefers-reduced-motion: reduce) {
      .layer { transition: none; }
    }
  `];

  private readonly onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.fullscreen) {
      event.preventDefault();
      event.stopPropagation();
      this.exitFullscreen();
    }
  };

  private readonly onFullscreenChange = (): void => {
    const stage = this.shadowRoot?.querySelector('.stage');
    const active = this.shadowRoot?.fullscreenElement ?? null;
    if (active !== stage && !document.fullscreenElement && this.fullscreen && !this.fallbackFullscreen) {
      this.setFullscreen(false);
    }
  };

  private fallbackFullscreen = false;
  private backoffTimer: ReturnType<typeof setTimeout> | null = null;
  private errorCount = 0;

  private setFullscreen(next: boolean): void {
    if (this.fullscreen === next) return;
    this.fullscreen = next;
    this.dispatchEvent(new CustomEvent('camera-fullscreen', { detail: { fullscreen: next }, bubbles: true, composed: true }));
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener('keydown', this.onKeydown, true);
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    this.bindAllowed();
    // back on the page it has no picture any more, and asks for one at once
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener('keydown', this.onKeydown, true);
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    this.stopAllowed?.();
    this.stopAllowed = null;
    this.exitFullscreen();
    this.letGoAll();
    this.stopTimers();
    this.clearMedia();
    this.loadedOnce = false;
  }

  public letGoAll(): void {
    for (const button of this.renderRoot.querySelectorAll<MhHoldButton>('mh-hold-button')) {
      button.letGo();
    }
  }

  private bindAllowed(): void {
    this.stopAllowed?.();
    this.stopAllowed = this.ctx?.camera?.onAllowed((allowed) => {
      if (!allowed) {
        this.exitFullscreen();
        this.letGoAll();
        this.stopTimers();
        this.clearMedia();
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
    if (this.cooldownTimer !== null) clearTimeout(this.cooldownTimer);
    if (this.backoffTimer !== null) clearTimeout(this.backoffTimer);
    this.intervalTimer = null;
    this.cooldownTimer = null;
    this.backoffTimer = null;
    this.cooling = false;
  }

  private stopPolling(): void {
    if (this.intervalTimer !== null) clearTimeout(this.intervalTimer);
    if (this.backoffTimer !== null) clearTimeout(this.backoffTimer);
    this.intervalTimer = null;
    this.backoffTimer = null;
    this.fetchController?.abort();
    this.fetchController = null;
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
    if (!this.device) return null;
    const camera = cameraOf(this.device);
    if (!camera) return null;
    const preferred = this.selectedImageId ?? this.cameraTile?.imageId;
    const image = resolveCameraImage(camera, preferred);
    return { camera, imageId: image?.id ?? null, lastUpdated: image?.lastUpdated ?? null };
  }

  private isAllowed(): boolean {
    return this.ctx?.camera ? this.ctx.camera.allowed() : false;
  }

  /** Never off the page: it is drawn once more just after it left, and would ask for picture after picture for as long as the page is open. */
  private canFetch(): boolean {
    return Boolean(this.isConnected && this.active && this.device && this.isAllowed() && this.ctx?.status().route !== null);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has('ctx') && this.isConnected) this.bindAllowed();
    const deviceId = this.device?.id ?? null;
    if (deviceId !== this.lastDeviceId) {
      this.exitFullscreen();
      this.letGoAll();
      this.lastDeviceId = deviceId;
      this.selectedImageId = this.cameraTile?.imageId ?? null;
      this.clearMedia();
      this.stopPolling();
      this.errorCount = 0;
      this.errorKind = 'none';
      this.loadedOnce = false;
    } else if (this.cameraTile && this.lastTileId !== null && this.cameraTile.id !== this.lastTileId) {
      // another tile of the same camera can have another lens
      this.selectedImageId = this.cameraTile.imageId ?? null;
    }
    this.lastTileId = this.cameraTile?.id ?? this.lastTileId;
    if (!this.active || !this.isAllowed()) {
      this.exitFullscreen();
      this.letGoAll();
      this.stopPolling();
      if (!this.isAllowed()) this.clearMedia();
      this.loadedOnce = false;
      return;
    }
    const info = this.cameraData();
    const imageKey = info?.imageId && this.device ? `${this.device.id}:${info.imageId}` : '';
    if (imageKey !== this.lastImageKey) {
      this.lastImageKey = imageKey;
      this.clearMedia();
      this.stopPolling();
      this.errorCount = 0;
      this.errorKind = 'none';
      this.loadedOnce = false;
    }
    if (
      info?.imageId
      && this.ctx?.camera?.mode === 'served'
      && this.canFetch()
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
    if (!info || !info.imageId || !this.canFetch()) {
      this.stopPolling();
      return;
    }
    if (!this.loadedOnce && !this.fetchController && this.pendingUrl === null && this.backoffTimer === null) {
      this.loadedOnce = true;
      this.requestFrame(false);
    }
    if (
      !info.camera.isBattery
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

  private scheduleInterval(): void {
    if (this.intervalTimer !== null) clearTimeout(this.intervalTimer);
    this.intervalTimer = setTimeout(() => {
      this.intervalTimer = null;
      const info = this.cameraData();
      if (!info || info.camera.isBattery || !this.canFetch()) return;
      // live is a new picture each time, not one the hub still keeps
      this.requestFrame(true);
    }, CAMERA_DETAIL_INTERVAL_MS);
  }

  private scheduleBackoff(): void {
    if (this.intervalTimer !== null) { clearTimeout(this.intervalTimer); this.intervalTimer = null; }
    if (this.backoffTimer !== null) clearTimeout(this.backoffTimer);
    const info = this.cameraData();
    if (!info || info.camera.isBattery || !this.canFetch()) return;
    const delay = CAMERA_BACKOFF_MS[Math.min(this.errorCount, CAMERA_BACKOFF_MS.length - 1)]!;
    this.errorCount += 1;
    this.backoffTimer = setTimeout(() => {
      this.backoffTimer = null;
      if (this.canFetch()) this.requestFrame(false);
    }, delay);
  }

  private requestFrame(fresh: boolean): void {
    const access = this.ctx?.camera;
    const info = this.cameraData();
    if (!access || !this.device || !info || !info.imageId || !this.canFetch()) return;

    this.version += 1;
    const version = this.version;
    if (access.mode === 'served') {
      this.revokeUrl(this.pendingUrl, this.pendingIsBlob);
      this.pendingIsBlob = false;
      this.pendingUrl = cameraImagePath(this.device.id, info.imageId, { fresh, priority: 'high', version });
      return;
    }
    if (!access.fetchBlob) return;
    this.fetchController?.abort();
    const controller = new AbortController();
    this.fetchController = controller;
    void access.fetchBlob(this.device.id, info.imageId, { fresh, priority: 'high', signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted || this.fetchController !== controller || !this.canFetch()) return;
        this.fetchController = null;
        this.errorCount = 0;
        this.errorKind = 'none';
        this.updatedAt = data.updatedAt ?? Date.now();
        this.revokeUrl(this.pendingUrl, this.pendingIsBlob);
        this.pendingUrl = URL.createObjectURL(new Blob([data.bytes as BlobPart], { type: data.type }));
        this.pendingIsBlob = true;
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
    if (!this.shownIsBlob) this.updatedAt = this.cameraData()?.lastUpdated ?? Date.now();
    this.revokeUrl(oldUrl, oldIsBlob);
    const info = this.cameraData();
    if (info && !info.camera.isBattery && this.canFetch() && this.intervalTimer === null) {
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

  private manualRefresh = (): void => {
    const now = Date.now();
    if (!this.canFetch() || now - this.lastManualAt < CAMERA_COOLDOWN_MS) return;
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

  private selectLens(imageId: string): void {
    if (this.selectedImageId === imageId) return;
    this.letGoAll();
    this.selectedImageId = imageId;
  }

  private toggleFullscreen = (): void => {
    if (this.fullscreen) {
      this.exitFullscreen();
      return;
    }
    const stage = this.shadowRoot?.querySelector<HTMLElement>('.stage');
    if (stage && typeof stage.requestFullscreen === 'function') {
      this.fallbackFullscreen = false;
      void stage.requestFullscreen()
        .then(() => { this.setFullscreen(true); })
        .catch(() => {
          this.fallbackFullscreen = true;
          this.setFullscreen(true);
        });
      return;
    }
    this.fallbackFullscreen = true;
    this.setFullscreen(true);
  };

  private exitFullscreen(): void {
    const hadFallback = this.fallbackFullscreen;
    this.fallbackFullscreen = false;
    this.setFullscreen(false);
    if (!hadFallback && document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      void document.exitFullscreen().catch(() => {});
    }
  }

  private quickCapability(target: Device, preferred?: string) {
    if (preferred) {
      const cap = target.capabilities[preferred];
      return cap && cap.type === 'boolean' && cap.setable ? cap : undefined;
    }
    return find(target, 'locked', { type: 'boolean', setable: true })
      ?? find(target, 'garagedoor_closed', { type: 'boolean', setable: true })
      ?? find(target, 'onoff', { type: 'boolean', setable: true })
      ?? target.capabilityOrder.map((id) => target.capabilities[id]).find((cap) => cap?.type === 'boolean' && cap.setable);
  }

  private renderQuickAction(action: CameraQuickAction) {
    const { ctx } = this;
    const { t } = ctx;
    if (action.kind === 'flow') {
      const flow = ctx.store.getSnapshot()?.flows.find((item) => item.id === action.flowId);
      if (!flow) return nothing;
      return html`<button class="action" type="button" ?disabled=${!this.enabled}
        @click=${() => { void ctx.actions.startFlow(action.flowId, action.flowKind); }}>
        <mh-icon name="play_arrow"></mh-icon><span>${flow.name}</span>
      </button>`;
    }
    const target = ctx.store.getDevice(action.deviceId);
    if (!target) return nothing;
    const cap = this.quickCapability(target, action.capabilityId);
    if (!cap) return nothing;
    const actionDisabled = !this.enabled || !target.available;
    const nextValue: CapabilityValue = cap.getable ? cap.value !== true : true;
    if (isGuarded(target, cap.id)) {
      const dangerous = isDangerous(target, cap.id, nextValue);
      const stateWord = cap.getable ? t(cap.value === true ? 'panel.turnOff' : 'panel.turnOn') : t('panel.run');
      const label = `${target.name} · ${stateWord}`;
      return html`<mh-hold-button
        text=${label}
        label=${label}
        ?guarded=${dangerous}
        ?busy=${ctx.busy(target.id) !== null}
        ?disabled=${actionDisabled}
        @go=${() => ctx.actions.guard(target.id, cap.id, nextValue)}
        @ask=${() => askDanger(this, ctx, target.id, cap.id, nextValue)}
      ></mh-hold-button>`;
    }
    return html`<button class="action" type="button" ?disabled=${actionDisabled}
      @click=${() => {
        if (!cap.getable) ctx.actions.press(target.id, cap.id);
        else ctx.actions.setCapability(target.id, cap.id, nextValue);
      }}>
      <mh-icon name=${cap.value === true ? 'power_settings_new' : 'bolt'}></mh-icon>
      <span>${target.name}</span>
    </button>`;
  }

  override render() {
    if (!this.ctx || !this.device) return nothing;
    const { t } = this.ctx;
    const info = this.cameraData();
    const allowed = this.isAllowed();
    const offline = this.ctx.status().route === null;
    const st = info ? cameraState(info.camera) : null;
    const name = this.device.name.trim() || t('tile.unnamed');
    const age = cameraAgeText(this.updatedAt ?? info?.lastUpdated ?? null, Date.now(), t);
    const alt = cameraAltText(name, this.updatedAt ?? info?.lastUpdated ?? null, Date.now(), t);
    const quickActions = this.cameraTile?.quickActions ?? [];
    const showLive = allowed && info && !info.camera.isBattery && !offline;

    return html`
      <div class="stage" aria-live="off">
        ${allowed && this.shownUrl ? html`<img class="layer shown" src=${this.shownUrl} alt=${alt} />` : nothing}
        ${allowed && this.pendingUrl ? html`<img class="layer pending" src=${this.pendingUrl} alt="" aria-hidden="true" @load=${this.onPendingLoad} @error=${this.onPendingError} />` : nothing}
        ${!allowed
          ? html`<div class="placeholder"><mh-icon name="lock"></mh-icon><span class="placeholder-text">${t('camera.locked')}</span></div>`
          : !info?.imageId && !this.shownUrl
            ? html`<div class="placeholder"><mh-icon name="videocam_off"></mh-icon><span class="placeholder-text">${t('camera.noImage')}</span></div>`
            : this.errorKind === 'error' && !this.shownUrl
              ? html`<div class="placeholder"><mh-icon name="videocam_off"></mh-icon><span class="placeholder-text">${t('camera.unavailable')}</span></div>`
              : nothing}
        <div class="badges">
          ${st?.tamper ? html`<span class="badge tamper"><mh-icon name="error" filled></mh-icon><span>${t('camera.tamper')}</span></span>`
            : st?.motion ? html`<span class="badge motion"><mh-icon name="sensors" filled></mh-icon><span>${t('camera.motion')}</span></span>` : nothing}
          ${this.errorKind === 'budget' ? html`<span class="badge"><span>${t('camera.budget')}</span></span>`
            : age ? html`<span class="badge"><span>${age}</span></span>`
              : showLive ? html`<span class="badge"><span>${t('camera.liveRefresh', { n: CAMERA_DETAIL_INTERVAL_MS / 1000 })}</span></span>` : nothing}
        </div>
        ${this.fullscreen ? html`<button class="exit-fullscreen" type="button" aria-label=${t('camera.exitFullscreen')} @click=${() => this.exitFullscreen()}>
          <mh-icon name="close_fullscreen"></mh-icon>
        </button>` : nothing}
      </div>
      ${info && info.camera.images.length > 1 ? html`<div class="lenses" role="group" aria-label=${t('camera.lens')}>
        ${info.camera.images.map((image) => html`<button class="lens" type="button"
          aria-pressed=${String(info.imageId === image.id)}
          @click=${() => this.selectLens(image.id)}>${image.title || image.id}</button>`)}
      </div>` : nothing}
      ${this.plain ? nothing : html`<div class="actions">
        <button class="action refresh" type="button" ?disabled=${!allowed || offline || !info?.imageId || this.cooling}
          @click=${this.manualRefresh}>
          <mh-icon name="refresh"></mh-icon><span>${t(this.cooling ? 'camera.cooldown' : 'camera.refresh')}</span>
        </button>
        <button class="action fullscreen" type="button" ?disabled=${!allowed || !info?.imageId}
          @click=${this.toggleFullscreen}>
          <mh-icon name=${this.fullscreen ? 'close_fullscreen' : 'open_in_full'}></mh-icon>
          <span>${t(this.fullscreen ? 'camera.exitFullscreen' : 'camera.fullscreen')}</span>
        </button>
      </div>`}
      ${quickActions.length > 0 && !this.plain ? html`<div class="quick" role="group" aria-label=${t('camera.quickActions')}>
        ${quickActions.map((action) => this.renderQuickAction(action))}
      </div>` : nothing}
    `;
  }
}

if (!customElements.get('mh-camera-view')) customElements.define('mh-camera-view', MhCameraView);

declare global {
  interface HTMLElementTagNameMap { 'mh-camera-view': MhCameraView }
}
