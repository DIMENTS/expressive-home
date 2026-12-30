import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { joinValue } from '../../i18n/format';
import type { DrawnBlock, DrawnFace } from '../../templates/draw';
import type { BlockKind } from '../../templates/types';
import { BLOCK_PARTS, FREE_STATE } from '../../theme/css/parts';
import { sharedStyles } from '../parts/shared-styles';
import { deviceIcon, mediaIcon, type MediaFacts, type MediaIcon } from './template-media';
import { templateFaceStyles } from './template-styles';
import '../parts/dial';
import '../parts/icon';

/** What own CSS of the page reaches in here: the names that are the same in every template. What a template calls a block itself is for its own CSS. */
const PASSED_UP = ['tpl', 'block', ...BLOCK_PARTS, FREE_STATE].join(', ');

/** What `align` is said about: what a holder has across, or the block itself. */
const ACROSS: Readonly<Partial<Record<BlockKind, readonly string[]>>> = { stack: ['items', 'across'], row: ['items'], grid: ['across'], layer: ['items', 'across'] };
/** These are as large as a dial of a size; of any other block it is about letters and icons. */
const SIDED: readonly BlockKind[] = ['dial', 'ring', 'image'];
/** A number with nothing around it but its sign or its unit: "100%", "−3,5°", "12m³". What begins with a letter is a word, as "Lamp2" is. */
const FIGURE = /^[^\p{L}\p{N}\s]{0,2}\d+(?:[.,:/’-]\d+)*[%‰°]?(?:[\p{L}µ]{1,3}[²³]?(?:\/\p{L}{1,3}[²³]?)?)?$/u;
/** How many columns a grid has when it says nothing of that. */
const COLUMNS = 2;

/**
 * Whether nothing stands beside a block that a holder has at this place, on the side where a text ends: then a number that has no
 * room there may go on over the edge. `edge`: nothing stands beside the holder. What is in the middle of a round one is within its line.
 */
function endsFree({ kind, own, children }: DrawnBlock, at: number, edge: boolean): boolean {
  if (!edge || kind === 'ring' || kind === 'dial') return false;
  const last = at === children.length - 1;
  if (kind === 'row') return last;
  const columns = Number(own.columns ?? COLUMNS);
  return kind !== 'grid' || last || at % columns === columns - 1;
}

/** Every class of a block: its kind, and what it says of its looks. The words are those of the language, so there is nothing to look up. */
function classesOf({ kind, size, align, role, own, control }: DrawnBlock, more: string): string {
  const side = SIDED.includes(kind) ? control?.size ?? size ?? (kind === 'image' ? undefined : 'm') : undefined;
  const { gap, justify, wrap, columns, lines, ratio, fit } = own;
  return [
    'block', kind, side ? `side-${side}` : SIDED.includes(kind) ? '' : size, role === 'auto' ? '' : role, ...(align ? (ACROSS[kind] ?? ['at']).map((way) => `${way}-${align}`) : []),
    gap && `gap-${gap}`, justify && `to-${justify}`, wrap === 'true' && 'wraps', columns && `columns-${columns}`,
    lines && lines !== '1' && `lines-${lines}`, ratio && ratio !== 'auto' && `ratio-${ratio.replace(':', '-')}`, fit === 'contain' && 'whole', more,
  ].filter(Boolean).join(' ');
}

/**
 * What a template draws on a tile: exactly the blocks that were worked out for it, in a shadow tree of its own, with the CSS
 * of that template in there alone. It is only looked at: nobody hears or touches it. Where something can be set there is an
 * empty place, `data-control` with its key, that the tile lays the control over. A chart, a photo and an icon out of the files
 * ask for themselves, once it is said whose tile this is; without that their number and the icon of the device stand there.
 */
export class MhTemplateFace extends LitElement {
  static override properties = {
    drawn: { attribute: false },
    sheet: { attribute: false },
    on: { type: Boolean, reflect: true },
    living: { attribute: false },
    media: { attribute: false },
  };

  declare drawn: DrawnFace | null;
  /** The CSS of the template, one sheet for all tiles that have it; null without. */
  declare sheet: CSSStyleSheet | null;
  /** It stands on a tile that is on, which has colours of its own. */
  declare on: boolean;
  /** The icon of the device of the tile while that runs, which may move then; any other icon stands still, and so does the same one of another device. */
  declare living: string | null;
  /** Whose tile it is, for what is not worked out beforehand; null: nothing is asked for. */
  declare media: MediaFacts | null;

  /** The sheet that hangs here now, after those of the dashboard. */
  private hung: CSSStyleSheet | null = null;

  constructor() {
    super();
    this.drawn = null;
    this.sheet = null;
    this.on = false;
    this.living = null;
    this.media = null;
  }

  static override styles = [sharedStyles, templateFaceStyles];

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute('aria-hidden', 'true');
    this.setAttribute('exportparts', PASSED_UP);
  }

  protected override updated(changed: PropertyValues<this>): void {
    // through the CSSOM: the content security policy allows no style attribute
    for (const fill of this.renderRoot.querySelectorAll<HTMLElement>('i[data-full]')) fill.style.setProperty('--_full', fill.dataset['full']!);
    if (changed.has('sheet')) this.hang(this.sheet);
  }

  private hang(sheet: CSSStyleSheet | null): void {
    if (sheet === this.hung) return;
    const root = this.shadowRoot!;
    const others = root.adoptedStyleSheets.filter((one) => one !== this.hung);
    root.adoptedStyleSheets = sheet ? [...others, sheet] : others;
    this.hung = sheet;
  }

  /** By their keys: what goes takes none of the others along, so what lies over a place stays over it. */
  private blocks(blocks: readonly DrawnBlock[], endsAt: (at: number) => boolean = () => true): unknown {
    return repeat(blocks, ({ key }) => key, (block, at) => this.block(block, endsAt(at)));
  }

  private inside(block: DrawnBlock, edge: boolean): unknown {
    return this.blocks(block.children, (at) => endsFree(block, at, edge));
  }

  private block(block: DrawnBlock, edge: boolean): TemplateResult {
    switch (block.kind) {
      case 'ring': return this.ring(block);
      case 'icon': return this.box(block, this.icon(block));
      case 'name': case 'state': return this.box(block, block.text);
      case 'text': case 'value': return this.box(block, block.kind === 'value' ? this.value(block) : block.text, edge && FIGURE.test(joinValue({ text: block.text ?? '', unit: block.unit ?? '' })) ? 'figure' : '');
      case 'chip': return this.chip(block);
      case 'image': return this.box(block, this.image(block));
      case 'chart': return this.box(block, this.chart(block));
      case 'bar': return this.box(block, block.fraction === undefined ? nothing : html`<i data-full=${block.fraction}></i>`);
      default: return this.box(block, this.inside(block, edge));
    }
  }

  private box(block: DrawnBlock, inside: unknown, more = ''): TemplateResult {
    return html`<div class=${classesOf(block, more)} part=${this.named(block)} data-control=${block.control?.key ?? nothing}>${inside}</div>`;
  }

  /** Its names for CSS, with the state that only the dashboard can say: what hides or moves a part waits for that. */
  private named({ parts }: DrawnBlock): string {
    const [any, kind, ...own] = parts;
    return [any, kind, FREE_STATE, ...own].join(' ');
  }

  /** What stands for the icon of a block: with a file for it where that is known. */
  private iconOf(block: DrawnBlock): MediaIcon {
    return this.media ? mediaIcon(block, this.media) : { name: block.icon ?? '', file: null };
  }

  private icon(block: DrawnBlock): TemplateResult {
    const { icon, asset, ofTile } = block;
    const { name, file } = this.iconOf(block);
    return html`<mh-icon name=${name} .file=${file} .living=${ofTile === true && icon !== undefined && icon === this.living && !asset} ?filled=${this.on}></mh-icon>`;
  }

  private value({ text = '', unit = '', own }: DrawnBlock): unknown {
    return own['unit'] === 'small' && unit ? html`${text}<span class="unit">${unit}</span>` : joinValue({ text, unit });
  }

  /** A pill with its icon and its words, or with the icon alone. */
  private chip(block: DrawnBlock): TemplateResult {
    const { icon, text } = block;
    const words = text?.trim() ? html`<span class="words">${text}</span>` : nothing;
    return this.box(block, html`${icon ? html`<mh-icon name=${icon}></mh-icon>` : nothing}${words}`, words === nothing ? 'bare' : '');
  }

  private ring(block: DrawnBlock): TemplateResult {
    const { size = 'm', role, fraction } = block;
    return html`<mh-dial class=${classesOf(block, '')} part=${this.named(block)} variant="ring" .size=${size} .colour=${role} .on=${this.on}
      .fraction=${fraction ?? 0} .dimmed=${fraction === undefined}>${this.inside(block, false)}</mh-dial>`;
  }

  /** A photo, or the icon of the device as long as that cannot be there. */
  private image(block: DrawnBlock): TemplateResult {
    const { media } = this;
    const { asset = '', icon = '', own } = block;
    if (!media) return html`<mh-icon name=${icon}></mh-icon>`;
    return html`<mh-template-photo .ctx=${media.ctx} .asset=${asset} .icon=${deviceIcon(icon, media)} .whole=${own['fit'] === 'contain'}></mh-template-photo>`;
  }

  /** A chart, or its number as long as that cannot be there. */
  private chart({ text = '', unit = '', chart }: DrawnBlock): unknown {
    const number = joinValue({ text, unit });
    return this.media && chart ? html`<mh-template-chart .ctx=${this.media.ctx} .chart=${chart} .number=${number}></mh-template-chart>` : number;
  }

  override render() {
    return html`<div class="tpl" part="tpl ${FREE_STATE}">${this.drawn ? this.blocks(this.drawn.blocks) : nothing}</div>`;
  }
}

if (!customElements.get('mh-template-face')) customElements.define('mh-template-face', MhTemplateFace);

declare global {
  interface HTMLElementTagNameMap { 'mh-template-face': MhTemplateFace }
}
