import { css, type PropertyValues } from 'lit';
import { t as dutch, type Translate } from '../../i18n';
import { ChoiceBase } from './choice-group';

/** In how many columns so many cards fill their rows best, where at most `most` fit: with the fewest empty places at the end, and then the most beside each other. Never fewer than half of what fits. */
export function evenColumns(count: number, most: number): number {
  let best = Math.min(count, most);
  const empty = (columns: number): number => (columns - (count % columns)) % columns;
  for (let columns = best - 1; columns >= Math.max(2, most / 2); columns -= 1) if (empty(columns) < empty(best)) best = columns;
  return best;
}

/** What the cards share that a theme chooses its letters, icons, shapes and movement with: a radio group in which Home and End go to the first and the last one. */
export class CardChoice extends ChoiceBase {
  static override properties = { ...ChoiceBase.properties, t: { attribute: false } };

  declare t: Translate;
  /** Tells when the cards have more room or less. */
  private room: ResizeObserver | null = null;
  private width = 0;

  constructor() {
    super();
    this.t = dutch;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (typeof ResizeObserver === 'undefined') return;
    this.room = new ResizeObserver(() => {
      if (this.clientWidth === this.width) return;
      this.width = this.clientWidth;
      this.spread();
    });
    this.room.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.room?.disconnect();
    this.room = null;
    this.width = 0;
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (changed.has('options')) this.spread();
  }

  /** Lays the cards in rows that are all as full as can be. */
  protected spread(): void {
    const group = this.renderRoot.querySelector<HTMLElement>('.group');
    if (!group || this.clientWidth === 0) return;
    group.style.removeProperty('--_columns');
    const { display, gridTemplateColumns } = getComputedStyle(group);
    if (display !== 'grid') return;
    const columns = evenColumns(this.options.length, gridTemplateColumns.split(' ').length);
    group.style.setProperty('--_columns', String(columns));
    group.toggleAttribute('data-odd', columns === 2 && this.options.length % 2 === 1);
  }

  protected override onKey(event: KeyboardEvent, index: number): void {
    const to = event.key === 'Home' ? this.options[0] : event.key === 'End' ? this.options.at(-1) : undefined;
    if (!to) { super.onKey(event, index); return; }
    event.preventDefault();
    this.choose(to.id, true);
  }

  protected tell(type: string, detail: unknown = null): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }
}

/** A card: what it looks like, its name, and a line under it. The one that was chosen has a ring and another ground. */
export const cardStyles = css`
  :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-8); }
  .group { display: grid; grid-template-columns: repeat(var(--_columns, auto-fill), minmax(min(100%, var(--style-card-min)), 1fr)); gap: var(--space-10); }
  /* the last one of an odd number in two columns has the row to itself */
  .group[data-odd] > :last-child { grid-column: 1 / -1; }
  .option {
    cursor: pointer; display: grid; align-content: start; gap: var(--space-4); min-width: 0; padding: var(--space-12) var(--space-14);
    border-radius: var(--look-card-radius); background: var(--look-card-bg); color: var(--look-card-fg);
    transition: box-shadow var(--motion-effects), background-color var(--motion-effects);
  }
  .option:hover { background: color-mix(in srgb, currentColor var(--state-hover), var(--look-card-bg)); }
  .option[aria-checked="true"] { background: var(--choice-on-bg); color: var(--choice-on-fg); box-shadow: inset 0 0 0 var(--look-card-ring) var(--c-primary); }
  .title { font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); overflow-wrap: anywhere; }
  .note { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); color: var(--look-card-note-fg); overflow-wrap: anywhere; }
  [aria-checked="true"] .note { color: inherit; }
  mh-button { justify-self: start; }
`;
