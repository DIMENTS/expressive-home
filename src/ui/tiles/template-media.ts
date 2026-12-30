import { css, html, LitElement, nothing, type CSSResultGroup, type PropertyValues, type TemplateResult } from 'lit';
import { heroSourceOf } from '../../charts/hero-charts';
import type { TileSpec } from '../../dashboard/types';
import type { HistorySeries } from '../../homey/client';
import type { Device } from '../../homey/types';
import { formatValue, joinValue } from '../../i18n/format';
import type { DrawnBlock } from '../../templates/draw';
import type { Seat } from '../../templates/room';
import { TEMPLATE_LIMITS } from '../../templates/types';
import type { UiContext } from '../app/context';
import { HISTORY_FRESH_MS } from '../app/history';
import type { IconName } from '../icons/icons';
import { inOwnColours, ofOther, tileIcon } from '../model/tile-icon';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/icon';
import '../parts/photo';

// What a template shows that is not worked out from the values of now: the history of a value and the files of the house. Both
// are asked for the way the rest of the dashboard does, and only for as long as somebody can see them.

/** Whose tile it is, for what a block asks of the dashboard. */
export interface MediaFacts { ctx: UiContext; spec: TileSpec; device?: Device | undefined }

/** What stands for an icon: one of the dashboard, with the file that takes its place. */
export interface MediaIcon { name: string; file: { address: string; colours: boolean } | null }

/** The icon of the device of the tile: that has one of its own, or the theme has one for it. */
export const deviceIcon = (name: string, { ctx, spec, device }: MediaFacts): MediaIcon => tileIcon({ spec, ...(device ? { device } : {}), name: name as IconName, danger: false, ctx });

/**
 * What an icon block shows. A file it names, unless that is not there, may not be on a tile, or is of somebody else where a
 * real state is said: then the icon of the device. One that is called by a name
 * stays that one. A file in a single colour is drawn in that of the block.
 */
export function mediaIcon({ icon = '', asset, oneColour, ofTile, own }: DrawnBlock, facts: MediaFacts): MediaIcon {
  if (asset === undefined) return ofTile && own['name'] === undefined ? deviceIcon(icon, facts) : { name: icon, file: null };
  const file = facts.ctx.files?.find(asset, 'icon');
  const address = file && !file.info.noTile && !(oneColour && ofOther(file.info)) ? file.address('small') : null;
  return address === null ? deviceIcon(icon, facts) : { name: icon, file: { address, colours: !oneColour && inOwnColours(file!.info) } };
}

/** Something that is only there while it is in view, and while there is a place for it among all that are. */
abstract class SeatedMedia extends LitElement {
  static override properties = { ctx: { attribute: false } };
  declare ctx: UiContext;
  protected seen = false;
  protected seat: Seat | null = null;
  private watcher: IntersectionObserver | null = null;

  /** Asks for a place for what it shows now; null: there is nothing to have one for. */
  protected abstract ask(given: () => void): Seat | null;
  /** It came into view with a place, or got one while it was. */
  protected abstract comes(): void;
  protected abstract goes(): void;

  override connectedCallback(): void {
    super.connectedCallback();
    if (typeof IntersectionObserver !== 'function') this.look(true);
    else {
      this.watcher = new IntersectionObserver((entries) => { this.look(entries.at(-1)!.isIntersecting); });
      this.watcher.observe(this);
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.watcher?.disconnect();
    this.watcher = null;
    this.look(false);
  }

  private look(seen: boolean): void {
    if (seen === this.seen) return;
    this.seen = seen;
    if (!seen) {
      this.stand();
      this.goes();
    }
    this.requestUpdate();
  }

  /** Another thing to show asks for a place of its own. */
  protected stand(): void {
    this.seat?.leave();
    this.seat = null;
  }

  protected sit(): void {
    if (!this.seen || this.seat) return;
    this.seat = this.ask(() => {
      this.comes();
      this.requestUpdate();
    });
    if (this.seat?.has()) this.comes();
  }

  protected get placed(): boolean {
    return this.seat?.has() === true;
  }
}

/** Whether there is a line to draw through these, with the value of now at their end. */
const isLine = (series: HistorySeries, live: number | null): boolean => series.points.filter(({ value }) => value !== null).length + Number(live !== null) > 1;

/**
 * The last 24 hours of one value as a line. Until it is known that there is one it keeps the place of it; where there is
 * none, no place for one more, or what draws it cannot be fetched, it is the number of now.
 */
export class MhTemplateChart extends SeatedMedia {
  static override properties = { ...SeatedMedia.properties, chart: { attribute: false }, number: { attribute: false }, drawn: { type: Boolean, reflect: true } };
  declare chart: NonNullable<DrawnBlock['chart']>;
  /** What stands there instead. */
  declare number: string;
  /** It has the height of a chart. */
  declare drawn: boolean;

  /** What was read; undefined until then, null: there is nothing of it. */
  private series: HistorySeries | null | undefined = undefined;
  private asked = 0;
  /** What draws a line did not come. */
  private lacks = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopBack: (() => void) | null = null;

  constructor() {
    super();
    this.number = '';
    this.drawn = true;
  }

  static override styles: CSSResultGroup = [sharedStyles, css`
    :host { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    /* the line is in the colour of the block, like all that a template draws */
    :host([drawn]) {
      height: calc(var(--block-chart-height) * var(--_by, 1)); box-sizing: border-box; padding: calc(var(--block-chart-dot) / 2) calc(var(--block-chart-dot) / 2) calc(var(--block-chart-line) / 2) 0;
      --chart-window-height: 100%; --chart-line: currentColor; --chart-line-width: var(--block-chart-line); --chart-now-size: var(--block-chart-dot); --chart-area: var(--chart-tile-area); --chart-baseline: transparent; --sheet-row-bg: transparent;
    }
    mh-chart { height: 100%; }
  `];

  protected override ask(given: () => void): Seat | null {
    return this.ctx.history ? this.ctx.templates?.room.chart(given) ?? null : null;
  }

  protected override comes(): void {
    this.read();
    this.timer ??= setInterval(() => { if (document.visibilityState !== 'hidden') this.read(); }, HISTORY_FRESH_MS);
    this.stopBack ??= this.ctx.history?.onBack?.(() => { this.read(); }) ?? null;
  }

  protected override goes(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.stopBack?.();
    this.stopBack = null;
  }

  /** The chart itself, only where one is shown; one that did not come is asked for again whenever the line is read. */
  private load(): void {
    const got = (lacks: boolean): void => {
      if (lacks === this.lacks) return;
      this.lacks = lacks;
      this.requestUpdate();
    };
    if (customElements.get('mh-chart')) got(false);
    else import('../parts/chart').then(() => { got(false); }, () => { got(true); });
  }

  private read(): void {
    const { history } = this.ctx;
    if (!history || !this.placed) return;
    this.load();
    const { deviceId, capabilityId } = this.chart;
    const mine = ++this.asked;
    const got = (series: HistorySeries | null): void => {
      // what cannot be had now takes nothing away
      if (mine !== this.asked || (series === null && this.series)) return;
      this.series = series;
      this.requestUpdate();
    };
    history.sources().then((all) => {
      const source = heroSourceOf(all, { deviceId, capabilityId });
      return source ? history.series(source, 'last24Hours') : null;
    }).then(got, () => { got(null); });
  }

  private get cap() {
    return this.ctx.store.getDevice(this.chart.deviceId)?.capabilities[this.chart.capabilityId];
  }

  private get live(): number | null {
    const value = this.cap?.value;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const before = changed.get('chart');
    if (before && (before.deviceId !== this.chart.deviceId || before.capabilityId !== this.chart.capabilityId)) {
      this.series = undefined;
      this.asked += 1;
      this.stand();
    }
    this.sit();
    // out of view it stays as high as it was
    if (this.seen) this.drawn = this.placed && !this.lacks && (this.series === undefined || (this.series !== null && isLine(this.series, this.live)));
    else if (!this.hasUpdated) this.drawn = this.ctx.history !== undefined;
  }

  override render(): TemplateResult | string | typeof nothing {
    if (!this.drawn) return this.number;
    const { series = null, cap } = this;
    if (!this.placed || !cap) return nothing;
    return html`<mh-chart variant="window" .series=${series} .loading=${series === null} .area=${this.chart.fill} .kind=${{ baseId: cap.baseId, units: cap.units }} .t=${this.ctx.t}
      period="last24Hours" .calm=${true} .now=${Date.now()} .nowValue=${this.live} .format=${(value: number) => joinValue(formatValue({ ...cap, value }, 'full', this.ctx.t))} .readable=${false} .times=${false}></mh-chart>`;
  }
}

/**
 * The photos that were seen last, by where they come from. A picture that nobody holds is a new one to the browser each time a
 * dashboard opens: it is decoded once more, and what was decoded before stays in memory as well.
 */
const lastSeen = new Map<string, HTMLImageElement>();
function hold(src: string): void {
  const picture = lastSeen.get(src) ?? new Image();
  if (picture.src === '') picture.src = src;
  lastSeen.delete(src);
  lastSeen.set(src, picture);
  if (lastSeen.size > TEMPLATE_LIMITS.shownImages) lastSeen.delete(lastSeen.keys().next().value!);
}

/**
 * A photo of the house in the small version, for as long as it is in view. What is not there, waits for a yes, cannot be had
 * here or does not load is the icon of the device, and so is one more than there is room for.
 */
export class MhTemplatePhoto extends SeatedMedia {
  static override properties = { ...SeatedMedia.properties, asset: { type: String }, icon: { attribute: false }, whole: { type: Boolean } };
  declare asset: string;
  declare icon: MediaIcon;
  /** All of it, instead of as much as fills the place. */
  declare whole: boolean;

  /** The file it has a place for. */
  private file: string | null = null;
  private src: string | null = null;
  /** What did not load. */
  private missed: string | null = null;
  private stale = false;

  constructor() {
    super();
    this.asset = '';
    this.icon = { name: '', file: null };
    this.whole = false;
  }

  static override styles: CSSResultGroup = [sharedStyles, css`
    :host { position: relative; display: grid; place-items: center; place-self: stretch; min-width: 0; }
  `];

  protected override ask(given: () => void): Seat | null {
    return this.file === null ? null : this.ctx.templates?.room.photo(this.file, given) ?? null;
  }

  protected override comes(): void {}

  protected override goes(): void {
    this.missed = null;
  }

  /** A photo as the files have it now: after a change of them it may be asked for once more. */
  private get asPhoto(): string {
    return `${this.ctx.files?.version()} ${this.src}`;
  }

  protected override willUpdate(): void {
    const stale = this.ctx.status().route === null;
    // the hub answers again: what did not load may do so now
    if (this.stale && !stale) this.missed = null;
    this.stale = stale;
    const found = this.ctx.files?.find(this.asset, 'photo');
    this.src = found && !found.info.noTile ? found.address('small') : null;
    if (this.src !== null && this.missed === this.asPhoto) this.src = null;
    const file = this.src === null ? null : found!.info.id;
    if (file !== this.file) {
      this.file = file;
      this.stand();
    }
    this.sit();
  }

  private readonly arrived = ({ detail: { src } }: CustomEvent<{ src: string }>): void => { hold(src); };

  private readonly failed = ({ detail: { src } }: CustomEvent<{ src: string }>): void => {
    if (src !== this.src) return;
    this.missed = this.asPhoto;
    this.requestUpdate();
  };

  override render(): TemplateResult | typeof nothing {
    const { src, icon } = this;
    if (src === null || (this.seen && !this.placed)) return html`<mh-icon name=${icon.name} .file=${icon.file}></mh-icon>`;
    // nobody has seen it yet
    if (!this.seen && !this.renderRoot.querySelector('mh-photo')) return nothing;
    return html`<mh-photo .src=${src} fit=${this.whole ? 'contain' : 'cover'} eager .away=${!this.seen} @photo-shown=${this.arrived} @photo-failed=${this.failed}></mh-photo>`;
  }
}

if (!customElements.get('mh-template-chart')) customElements.define('mh-template-chart', MhTemplateChart);
if (!customElements.get('mh-template-photo')) customElements.define('mh-template-photo', MhTemplatePhoto);

declare global {
  interface HTMLElementTagNameMap { 'mh-template-chart': MhTemplateChart; 'mh-template-photo': MhTemplatePhoto }
}
