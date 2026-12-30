import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from 'lit';
import type { WidgetTileSpec } from '../../dashboard/types';
import { widgetName } from '../../widgets/catalog';
import type { ReadState } from '../../widgets/live-reads';
import { homeCount, initials, peopleLabel, personName, personState, shownPeople, stateWord, type Person, type PersonState } from '../../widgets/people';
import type { UiContext } from '../app/context';
import { pulseStyles, sharedStyles } from '../parts/shared-styles';
import '../parts/icon';
import { drawnPart } from '../parts/drawn-head';
import { readSay, sameSaid, sayFace, tellFault, wentWrong, type Said } from './read-say';

/** How many fit on a tile as a name with a word: narrow one under the other, wide in two columns. */
export const PEOPLE_NARROW = 2;
export const PEOPLE_WIDE = 4;
/** How many circles fit in a row under "3 of 5 home". */
const CIRCLES_NARROW = 3;
const CIRCLES_WIDE = 8;

const BADGES: Partial<Record<PersonState, 'home' | 'bedtime'>> = { home: 'home', asleep: 'bedtime' };

/**
 * Someone's circle: their letters, filled when home, with a little house when home and a moon when asleep; an empty ring
 * when away and a dashed one when unknown, so it reads without colour too.
 */
export function personCircle(person: Person, state: PersonState, locale: string): TemplateResult {
  const badge = BADGES[state];
  return html`<span class="avatar" data-state=${state}><span class="letters">${initials(person.name, locale)}</span>${badge ? html`<mh-icon class="badge" name=${badge} filled></mh-icon>` : nothing}</span>`;
}

export const personStyles = css`
  .avatar {
    position: relative; flex: none; display: grid; place-items: center; box-sizing: border-box;
    width: var(--widget-person-size); height: var(--widget-person-size); border-radius: var(--shape-full);
    font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong);
  }
  .avatar[data-state="home"] { background: var(--widget-person-bg); color: var(--widget-person-fg); }
  .avatar[data-state="asleep"] { background: var(--tile-cell-bg); }
  .avatar[data-state="away"] { border: var(--widget-person-ring-width) solid var(--widget-person-away-ring); }
  .avatar[data-state="unknown"] { border: var(--widget-person-ring-width) dashed var(--widget-person-away-ring); }
  /* the little house or moon on the edge, cut out of what is behind it */
  .badge {
    position: absolute; right: calc(var(--widget-person-badge-size) / -4); bottom: calc(var(--widget-person-badge-size) / -4);
    display: grid; place-items: center; width: var(--widget-person-badge-size); height: var(--widget-person-badge-size); border-radius: var(--shape-full);
    background: var(--person-cut, var(--_bg, var(--tile-bg))); color: var(--tile-fg, currentColor); --icon-size: calc(var(--widget-person-badge-size) * .75);
  }
`;

/**
 * Who is home: narrow two and wide four, each a circle, their name and a word; more than fit, how many are home and a row
 * of circles. The tile around it is one button that opens the window with everyone; a screen reader hears one sentence,
 * and no change is announced. It reads the users while it is on the page.
 */
export class MhPeopleFace extends LitElement {
  static override properties = {
    ctx: { attribute: false }, spec: { attribute: false }, ownStates: { attribute: false },
    wide: { type: Boolean, reflect: true }, compact: { type: Boolean, reflect: true },
    read: { state: true },
  };
  declare ctx: UiContext;
  declare spec: WidgetTileSpec;
  declare wide: boolean;
  declare compact: boolean;
  /** With which states own CSS draws its inside, after the name of each part; empty when it does not. */
  declare ownStates: string;
  declare read: ReadState<Person[]> | null;

  private stops: (() => void)[] = [];

  static override styles = [sharedStyles, pulseStyles, personStyles, css`
    :host { display: flex; flex-direction: column; gap: var(--space-8); flex: 1; min-width: 0; height: 100%; text-align: start; }
    .head { display: flex; align-items: center; gap: var(--space-8); min-width: 0; --icon-size: var(--icon-m); }
    .head mh-icon { flex: none; }
    .head .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: var(--weight-strong); }
    .say { margin: 0; color: var(--tile-state-fg); font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
    .loading { height: var(--widget-person-size); border-radius: var(--tile-cell-radius); background: var(--chart-area); animation: pulse var(--motion-pulse) var(--easing-pulse) infinite; }
    .stale { opacity: var(--state-disabled-content); }
    /* each with their name and word */
    .people { display: grid; gap: var(--space-4); margin-top: auto; }
    .people.columns { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: var(--space-12); }
    .person { display: flex; align-items: center; gap: var(--space-8); min-width: 0; }
    .person .text { display: grid; min-width: 0; }
    .person .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); font-weight: var(--weight-strong); }
    .person .word { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tile-state-fg); font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
    /* more than fit */
    .summary { display: grid; gap: var(--space-2); margin-top: auto; min-width: 0; }
    .count { font-size: var(--tile-value-small); line-height: var(--type-value-line); }
    .circles { display: flex; gap: var(--space-4); min-width: 0; overflow: hidden; padding-bottom: calc(var(--widget-person-badge-size) / 4); }
    .circles .more {
      flex: none; display: grid; place-items: center; width: var(--widget-person-size); height: var(--widget-person-size); border-radius: var(--shape-full);
      background: var(--tile-cell-bg); font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); font-weight: var(--weight-strong); font-variant-numeric: tabular-nums;
    }
    :host([compact]) .summary { display: flex; align-items: center; gap: var(--space-12); margin-block: auto; }
    :host([compact]) .count { flex: none; font-size: var(--type-label-l-size); line-height: var(--type-label-l-line); }
  `];

  constructor() {
    super();
    this.ctx = undefined as unknown as UiContext;
    this.spec = undefined as unknown as WidgetTileSpec;
    this.wide = false;
    this.compact = false;
    this.ownStates = '';
    this.read = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.listen();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.stops) stop();
    this.stops = [];
  }

  private listen(): void {
    if (!this.ctx || this.stops.length > 0) return;
    const source = this.ctx.widgets?.people;
    if (source) this.stops = [source.listen((state) => { this.read = state; })];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('ctx') && this.isConnected) this.listen();
  }

  protected override updated(): void {
    // a read that has not come yet says neither
    if (this.read && (this.read.value !== null || this.read.error !== null)) tellFault(this, wentWrong(this.read));
  }

  /** What the widget says instead of the people, or null when it shows them (or reads). */
  private message(shown: readonly Person[]): Said | null {
    const { t } = this.ctx;
    const read = this.read;
    if (!read || (read.at === null && read.error === null)) return null;
    if (read.value === null) return readSay(read.error, 'peopleWidget', t, this.ctx.status().served ?? false) ?? sameSaid(t('chip.offline'));
    if (!read.value.some((person) => person.enabled)) return sameSaid(t('peopleWidget.none'));
    return shown.length === 0 ? sameSaid(t('peopleWidget.choose')) : null;
  }

  override render() {
    if (!this.ctx || !this.spec) return nothing;
    const { ownStates: drawn } = this;
    const { t } = this.ctx;
    const name = this.spec.label ?? widgetName(this.spec, t);
    const shown = this.read?.value ? shownPeople(this.read.value, this.spec.settings) : [];
    const message = this.message(shown);
    const quiet = message === null && shown.length > 0;
    const head = this.compact ? nothing : html`<div class="head" part=${drawnPart('tile-head', drawn)} aria-hidden=${quiet ? 'true' : nothing}><mh-icon part=${drawnPart('tile-icon', drawn)} name="group"></mh-icon><span class="name" part=${drawnPart('tile-name', drawn)}>${name}</span></div>`;
    if (message !== null) return html`${head}${sayFace(message)}`;
    if (shown.length === 0) return html`${head}<div class="loading" aria-hidden="true"></div>`;
    const showSleep = this.spec.settings['sleep'] !== false;
    const rows = shown.map((person) => ({ person, state: personState(person, showSleep) }));
    const stale = this.read?.error ? ' stale' : '';
    const most = this.wide ? PEOPLE_WIDE : PEOPLE_NARROW;
    let body: TemplateResult;
    if (!this.compact && rows.length <= most) {
      body = html`<div class="people${this.wide ? ' columns' : ''}${stale}" aria-hidden="true">${rows.map(({ person, state }) => html`<div class="person" part="person">
        ${personCircle(person, state, t.locale)}<span class="text"><span class="name">${personName(person, t)}</span><span class="word">${stateWord(state, t)}</span></span></div>`)}</div>`;
    } else {
      const home = homeCount(rows.map(({ state }) => state));
      const count = home === 0 ? t('peopleWidget.nobody') : t('peopleWidget.count', { home, all: rows.length });
      // compact and narrow there is room for the circles alone
      const said = this.compact && !this.wide ? nothing : html`<span class="count" part=${drawnPart('tile-state', drawn)}>${count}</span>`;
      // without the count, those that do not fit are counted in the last circle
      const others = this.compact && !this.wide && rows.length > CIRCLES_NARROW;
      const circles = rows.slice(0, others ? CIRCLES_NARROW - 1 : this.wide ? CIRCLES_WIDE : CIRCLES_NARROW);
      body = html`<div class="summary${stale}" aria-hidden="true">${said}<span class="circles">${circles.map(({ person, state }) => personCircle(person, state, t.locale))}${others ? html`<span class="more">+${rows.length - circles.length}</span>` : nothing}</span></div>`;
    }
    return html`${head}<span class="unseen">${peopleLabel(rows, t, name)}</span>${body}`;
  }
}

if (!customElements.get('mh-people-face')) customElements.define('mh-people-face', MhPeopleFace);

declare global {
  interface HTMLElementTagNameMap { 'mh-people-face': MhPeopleFace }
}
