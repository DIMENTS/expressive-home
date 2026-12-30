import { css, html, nothing, type PropertyValues } from 'lit';
import type { MessageKey } from '../../i18n';
import { assetName } from '../../files/resolve';
import { SHAPE_NAMES, shapeText, tileShapeText, type ShapeName } from '../../theme/shapes';
import type { FilesContext } from '../app/context';
import { ownShapeAddress } from '../own-shape';
import './button';
import { CardChoice, cardStyles } from './card-choice';
import './icon';
import { sharedStyles } from './shared-styles';

/** The two that only change the corners of a tile. */
export const CORNERS = ['round', 'square-corners'] as const;
const FIRST_TILE: readonly string[] = [...CORNERS, 'pill', 'cookie-12', 'clover-4', 'flower'];
const FIRST_ICON: readonly string[] = ['circle', 'cookie-12', 'pill', 'clover-4', 'flower', 'square'];

const isShape = (id: string): id is ShapeName => (SHAPE_NAMES as readonly string[]).includes(id);

/** The address of a drawing of the house that stretches with whatever it is laid over; null when its contents are not here. */
export async function shapeAddress(files: FilesContext | undefined, ref: string): Promise<string | null> {
  const bytes = await files?.find(ref, 'icon')?.bytes().catch(() => null);
  return bytes ? ownShapeAddress(new TextDecoder().decode(bytes)) : null;
}

/**
 * The shapes to choose from, for tiles in the proportions of one or square for an `icon`: six, and all of them when asked.
 * One that is not among the six stands beside them, and so do those of the house that are in `own`. Reports `change` with
 * { value }: a shape, 'round' or 'square-corners', or 'asset:name'; and `pick-own` when one of the house is asked for.
 */
export class MhShapePicker extends CardChoice {
  static override properties = {
    ...CardChoice.properties,
    icon: { type: Boolean },
    own: { attribute: false },
    files: { attribute: false },
    whole: { state: true },
    masks: { state: true },
  };

  /** For what stands behind an icon, and not for a tile. */
  declare icon: boolean;
  /** Drawings of the house, as 'asset:name'. */
  declare own: readonly string[];
  /** The files of the house; without them there is nothing to choose from there. */
  declare files: FilesContext | undefined;
  /** All shapes are to be seen. */
  private declare whole: boolean;
  /** Of each drawing of the house its address, by its name. */
  private declare masks: Readonly<Record<string, string>>;
  /** One that was chosen and is not among the six. */
  private extra = '';

  constructor() {
    super();
    this.icon = false;
    this.own = [];
    this.files = undefined;
    this.whole = false;
    this.masks = {};
  }

  static override styles = [sharedStyles, cardStyles, css`
    .group { grid-template-columns: repeat(var(--_columns, auto-fill), minmax(calc(var(--style-shape-size) * 1.5 + 2 * var(--space-8)), 1fr)); gap: var(--space-4); }
    .option { justify-items: center; gap: var(--space-8); padding: var(--space-10) var(--space-8); background: transparent; }
    .option:hover { background: color-mix(in srgb, currentColor var(--state-hover), transparent); }
    .option[aria-checked="true"] { background: var(--choice-on-bg); }
    .title { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-regular); text-align: center; hyphens: auto; }
    .shape { display: block; width: calc(var(--style-shape-size) * 1.5); height: var(--style-shape-size); background: var(--c-primary); clip-path: var(--_shape, none); }
    .icons .shape { width: var(--style-shape-size); }
    .shape.round { border-radius: var(--shape-lg); }
    .shape.square-corners { border-radius: var(--shape-xs); }
    .shape.own { -webkit-mask: var(--_mask) center / 100% 100% no-repeat; mask: var(--_mask) center / 100% 100% no-repeat; }
    .shape.own.waiting { visibility: hidden; }
    .buttons { display: flex; flex-wrap: wrap; gap: var(--space-4); }
  `];

  protected override willUpdate(changed: PropertyValues): void {
    const first = this.icon ? FIRST_ICON : FIRST_TILE;
    if (changed.has('value') && isShape(this.value) && !first.includes(this.value)) this.extra = this.value;
    const more = this.whole ? SHAPE_NAMES.filter((name) => !first.includes(name)) : this.extra ? [this.extra] : [];
    const ids = [...first, ...more, ...this.own];
    if (changed.has('t') || ids.join() !== this.options.map(({ id }) => id).join()) this.options = ids.map((id) => ({ id, label: assetName(id) ?? this.t(`style.shape.${id}` as MessageKey) }));
    if (changed.has('own') || changed.has('files')) void this.readMasks();
  }

  private async readMasks(): Promise<void> {
    const { own, files } = this;
    const read = await Promise.all(own.map(async (ref) => [ref, await shapeAddress(files, ref)] as const));
    if (own === this.own && files === this.files) this.masks = Object.fromEntries(read.flatMap(([ref, address]) => (address === null ? [] : [[ref, address]])));
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    // through the CSSOM: the page allows no style attributes
    for (const card of this.renderRoot.querySelectorAll<HTMLElement>('.option')) {
      const id = card.dataset['id']!;
      const drawn = card.querySelector<HTMLElement>('.shape')!;
      const mask = this.masks[id];
      drawn.style.setProperty('--_shape', isShape(id) ? (this.icon ? shapeText(id) : tileShapeText(id)) : '');
      drawn.style.setProperty('--_mask', mask ? `url("${mask}")` : '');
    }
  }

  private classOf(id: string): string {
    if (isShape(id)) return 'shape';
    return assetName(id) === null ? `shape ${id}` : this.masks[id] ? 'shape own' : 'shape own waiting';
  }

  override render() {
    const t = this.t;
    return html`<div class=${this.icon ? 'group icons' : 'group'} role="radiogroup" aria-label=${this.label}>${this.options.map((option, index) =>
        this.renderOption(assetName(option.id) === null ? option : { ...option, label: `${option.label}, ${t('style.fromFiles')}` }, index,
          html`<span class=${this.classOf(option.id)}></span><span class="title">${option.label}</span>`))}</div>
      <div class="buttons">
        <mh-button class="more" variant="text" expanded=${this.whole ? 'true' : 'false'} @click=${() => { this.whole = !this.whole; }}>${t('style.moreShapes')}</mh-button>
        ${this.files ? html`<mh-button class="pick-own" variant="text" @click=${() => this.tell('pick-own')}><mh-icon name="add"></mh-icon>${t('style.ownShape')}</mh-button>` : nothing}
      </div>`;
  }
}

if (!customElements.get('mh-shape-picker')) customElements.define('mh-shape-picker', MhShapePicker);

declare global {
  interface HTMLElementTagNameMap { 'mh-shape-picker': MhShapePicker }
}
