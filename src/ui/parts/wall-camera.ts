import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { cameraOf } from '../../controls/camera';
import type { Device } from '../../homey/types';
import type { Translate } from '../../i18n';
import { CAMERA_LONGER_S, cameraLeft, type ShownCamera } from '../../wall/camera';
import type { UiContext } from '../app/context';
import './camera-view';
import { keptLetters, sharedStyles } from './shared-styles';
import './button';
import './icon';

/** Where a camera stands: over the dashboard, on the rest screen by day, or on it at night. */
export type CameraLook = 'over' | 'rest' | 'night';

/** What is said of the time a camera still stays: seconds under a minute, otherwise whole minutes; or until Close. */
export function cameraLeftText(left: number | null, t: Translate): string {
  if (left === null) return t('wall.camera.untilClosed');
  return left < 60 ? t('wall.camera.seconds', { n: left }) : t('wall.camera.minutes', { n: Math.ceil(left / 60) });
}

/**
 * A camera that a flow on the hub shows on a wall tablet: what it is and its name, its picture with its lenses, how long
 * it stays with a bar that runs out, Close, and longer. What it is and its name are read out politely, and the focus never
 * goes to it; what is read out is there before any camera comes, and stays the same place, so that one that comes is
 * heard, and the time that is left is outside it. Escape closes it. The picture is live while `live` says so; a touch or
 * a key on it says somebody is there. Nothing of it is for a theme to change: it shows a camera, and is never hidden.
 */
export class MhWallCamera extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    camera: { attribute: false },
    look: { type: String, reflect: true },
    live: { attribute: false },
    leftNow: { state: true },
  };

  declare ctx: UiContext;
  declare camera: ShownCamera | null;
  declare look: CameraLook;
  /** Whether the picture is live; otherwise the last one stays, with how old it is. */
  declare live: boolean;
  /** The seconds that are left, now; null: until Close. */
  declare leftNow: number | null;
  private ticking: ReturnType<typeof setTimeout> | null = null;
  /** Hears of its device: a new name or other lenses are drawn at once. */
  private heard: { deviceId: string; stop: () => void } | null = null;

  constructor() {
    super();
    this.camera = null;
    this.look = 'over';
    this.live = true;
    this.leftNow = null;
  }

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    :host([look='rest']), :host([look='night']) { position: absolute; inset: 0; display: grid; place-items: center; padding: var(--space-16); pointer-events: none; }
    .card {
      box-sizing: border-box; display: grid; gap: var(--space-12); padding: var(--space-16) var(--space-20) var(--space-20);
      width: min(var(--wall-camera-width), calc(100vw - var(--space-32))); max-height: calc(100dvh - var(--space-32)); overflow: auto;
      border-radius: var(--wall-message-radius); background: var(--wall-message-bg); color: var(--wall-message-fg); box-shadow: var(--shadow-overlay);
      pointer-events: auto; cursor: default; --camera-view-max-height: var(--wall-camera-picture-max-height); ${keptLetters}
    }
    :host([look='over']) .card {
      position: fixed; z-index: var(--layer-wall-camera); top: 50%; left: 50%; transform: translate(-50%, -50%); animation: come var(--motion-spatial);
    }
    @keyframes come { from { opacity: 0; } }
    :host([look='night']) .card {
      background: var(--rest-night-message-bg); color: var(--rest-night-message-fg); box-shadow: none; border: var(--rest-night-message-line-width) solid var(--rest-night-message-line); forced-color-adjust: none;
    }
    :host([look='night']) mh-camera-view {
      --camera-picture-filter: brightness(var(--wall-camera-night-brightness));
      --camera-lens-bg: var(--rest-night-message-icon-bg); --camera-lens-fg: var(--rest-night-message-fg);
      --camera-lens-on-bg: var(--rest-night-message-fg); --camera-lens-on-fg: var(--rest-night-message-bg);
    }
    .head { display: flex; align-items: center; gap: var(--space-12); min-width: 0; }
    .said { display: flex; align-items: center; gap: var(--space-12); min-width: 0; flex: 1 1 auto; }
    .kind {
      display: inline-flex; align-items: center; gap: var(--space-6); flex: none; padding: var(--space-6) var(--space-12); border-radius: var(--shape-full);
      background: var(--wall-message-icon-bg); color: var(--wall-message-icon-fg); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong);
      --icon-size: var(--icon-m);
    }
    :host([look='night']) .kind { background: var(--rest-night-message-icon-bg); color: var(--rest-night-message-fg); }
    .name { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--type-title-size); line-height: var(--type-title-line); font-weight: var(--weight-strong); }
    .left { flex: none; margin-inline-start: auto; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--wall-message-muted); font-variant-numeric: tabular-nums; }
    :host([look='night']) .left { color: var(--rest-night-message-muted); }
    .bar { height: var(--wall-camera-bar-height); border-radius: var(--shape-full); background: var(--wall-camera-bar-bg); overflow: hidden; }
    .fill { height: 100%; background: var(--wall-camera-bar-fg); transform-origin: left center; transform: scaleX(var(--_left, 1)); transition: transform var(--wall-camera-bar-motion); }
    :host([look='night']) .bar { background: var(--rest-night-message-line); }
    :host([look='night']) .fill { background: var(--rest-night-message-muted); }
    .buttons { display: flex; flex-wrap: wrap; gap: var(--space-8); }
    :host([look='night']) mh-button { --button-text-fg: var(--rest-night-message-fg); }
    @media (prefers-reduced-motion: reduce) {
      :host([look='over']) .card { animation: none; }
      .fill { transition: none; }
    }
  `];

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop();
    this.hear(null);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) {
      this.tick();
      this.hear(this.camera?.deviceId ?? null);
    }
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('camera')) this.tick();
    if (changed.has('camera') || changed.has('ctx')) this.hear(this.camera?.deviceId ?? null);
  }

  private hear(deviceId: string | null): void {
    if (this.heard?.deviceId === deviceId && deviceId !== null) return;
    this.heard?.stop();
    this.heard = deviceId === null || !this.ctx ? null : { deviceId, stop: this.ctx.store.subscribeDevice(deviceId, () => this.requestUpdate()) };
  }

  protected override updated(): void {
    const fill = this.renderRoot.querySelector<HTMLElement>('.fill');
    const { camera } = this;
    if (!fill || !camera || camera.until === null) return;
    const whole = Math.max(1, Math.ceil((camera.until - camera.at) / 1000));
    fill.style.setProperty('--_left', String(Math.min(1, (this.leftNow ?? whole) / whole)));
  }

  private stop(): void {
    if (this.ticking !== null) clearTimeout(this.ticking);
    this.ticking = null;
  }

  /** The seconds that are left, anew at each whole second of them. */
  private readonly tick = (): void => {
    this.stop();
    const { camera } = this;
    if (!camera) return;
    const now = Date.now();
    const left = cameraLeft(camera, now);
    this.leftNow = left;
    if (left === null || left === 0 || !this.isConnected) return;
    this.ticking = setTimeout(this.tick, (camera.until! - now) % 1000 || 1000);
  };

  private ask(type: 'camera-close' | 'camera-longer' | 'camera-touched'): void {
    this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));
  }

  private onKeydown(event: KeyboardEvent): void {
    this.ask('camera-touched');
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.ask('camera-close');
  }

  private readonly onTouch = (): void => { this.ask('camera-touched'); };

  override render() {
    const { ctx, camera } = this;
    const found = camera && ctx ? ctx.store.getDevice(camera.deviceId) : undefined;
    const shown = ctx && camera && found && cameraOf(found) !== null ? { ctx, camera, device: found } : null;
    const name = shown ? shown.device.name.trim() || shown.ctx.t('tile.unnamed') : '';
    const doorbell = shown?.device.deviceClass === 'doorbell';
    // without a camera nothing is seen, but what is read out is there already, and stays the same place
    return html`<div class=${shown ? 'card' : 'unseen'} @keydown=${this.onKeydown} @pointerdown=${this.onTouch}>
      <div class="head">
        <div class="said" role="status">${shown ? html`<span class="kind"><mh-icon name=${doorbell ? 'doorbell' : 'videocam'} aria-hidden="true"></mh-icon>${shown.ctx.t(doorbell ? 'wall.camera.doorbell' : 'wall.camera.camera')}</span>
          <p class="name">${name}</p>` : nothing}</div>
        ${shown ? html`<span class="left">${cameraLeftText(this.leftNow, shown.ctx.t)}</span>` : nothing}
      </div>
      ${shown ? this.renderShown(shown.ctx, shown.camera, shown.device) : nothing}
    </div>`;
  }

  /** The picture, the bar and the buttons of a camera that stands here. */
  private renderShown(ctx: UiContext, camera: ShownCamera, device: Device) {
    const { t } = ctx;
    const night = this.look === 'night';
    return html`<mh-camera-view plain .ctx=${ctx} .device=${device} .cameraTile=${null} .active=${this.live}></mh-camera-view>
      ${camera.until === null ? nothing : html`<div class="bar" aria-hidden="true"><div class="fill"></div></div>`}
      <div class="buttons">
        <mh-button class="close" variant=${night ? 'text' : 'filled'} @click=${() => this.ask('camera-close')}>${t('wall.camera.close')}</mh-button>
        ${camera.until === null ? nothing : html`<mh-button class="longer" variant=${night ? 'text' : 'tonal'} @click=${() => this.ask('camera-longer')}>${t('wall.camera.longer', { n: CAMERA_LONGER_S })}</mh-button>`}
      </div>`;
  }
}

if (!customElements.get('mh-wall-camera')) customElements.define('mh-wall-camera', MhWallCamera);

declare global {
  interface HTMLElementTagNameMap { 'mh-wall-camera': MhWallCamera }
}
