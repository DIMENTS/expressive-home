import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { ShowRule } from '../../dashboard/types';
import type { HomeySnapshot } from '../../homey/types';
import { t as dutch, type Translate } from '../../i18n';
import type { BoardView } from '../../layout/board';
import { ruleText } from '../../smart/describe';
import type { ScreenKind } from '../../smart/screens';
import { sharedStyles } from '../parts/shared-styles';
import { panelStyles } from './panel-styles';
import { withRule, type MhRulePicker } from './smart-parts';
import '../parts/sheet';
import './smart-parts';

/**
 * "Tonen als…" of a section or a flow button: only the parts Tonen and Tonen op, with the picker of a condition as a second
 * stand. Every change is reported at once, as `set-show` { show } (null: always) or `set-screens` { screens } (null: on all).
 */
export class MhShowPanel extends LitElement {
  static override properties = {
    open: { type: Boolean },
    name: { type: String },
    section: { type: Boolean },
    rules: { attribute: false },
    screens: { attribute: false },
    now: { type: String },
    snapshot: { attribute: false },
    board: { attribute: false },
    names: { attribute: false },
    t: { attribute: false },
    picking: { state: true },
    ruleIndex: { state: true },
  };

  declare open: boolean;
  /** The name of the section or the flow button. */
  declare name: string;
  /** A section, not a flow button: its help speaks of a section. */
  declare section: boolean;
  declare rules: readonly ShowRule[];
  /** The screens it is on; undefined is every screen. */
  declare screens: readonly ScreenKind[] | undefined;
  /** What this device is; without it nothing can be chosen of the screens. */
  declare now: ScreenKind | undefined;
  declare snapshot: HomeySnapshot | null;
  declare board: BoardView | null;
  /** The names kept of devices and values, for a condition on one that is gone. */
  declare names: Readonly<Record<string, string>>;
  declare t: Translate;
  /** The picker of a condition instead of the list. */
  declare picking: boolean;
  /** The condition being changed; null for a new one. */
  declare ruleIndex: number | null;
  /** How often a condition was opened: each time the picker starts afresh. */
  private picks = 0;

  constructor() {
    super();
    this.open = false;
    this.name = '';
    this.section = false;
    this.rules = [];
    this.screens = undefined;
    this.now = undefined;
    this.snapshot = null;
    this.board = null;
    this.names = {};
    this.t = dutch;
    this.picking = false;
    this.ruleIndex = null;
  }

  static override styles = [sharedStyles, panelStyles];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open')) this.picking = false;
  }

  private report(show: readonly ShowRule[] | null): void {
    this.dispatchEvent(new CustomEvent('set-show', { detail: { show: show && show.length > 0 ? [...show] : null }, bubbles: true, composed: true }));
  }

  private back(): void {
    if (this.shadowRoot?.querySelector<MhRulePicker>('mh-rule-picker')?.back()) return;
    this.picking = false;
  }

  private renderBody() {
    const { t, rules } = this;
    if (this.picking) {
      const index = this.ruleIndex !== null && this.ruleIndex < rules.length ? this.ruleIndex : null;
      return keyed(this.picks, html`<mh-rule-picker .t=${t} .snapshot=${this.snapshot} .board=${this.board} .rule=${index === null ? null : rules[index]}
        @rule=${(e: CustomEvent<{ rule: ShowRule }>) => { e.stopPropagation(); this.report(withRule(rules, index, e.detail.rule)); this.picking = false; }}></mh-rule-picker>`);
    }
    const devices = this.snapshot?.devices ?? {};
    return html`<mh-show-rules .t=${t} ?section=${this.section} .rules=${rules} .texts=${rules.map((rule) => ruleText(rule, t, devices, this.names, null))}
      @set-show=${(e: CustomEvent<{ show: ShowRule[] | null }>) => { e.stopPropagation(); this.report(e.detail.show); }}
      @pick-rule=${(e: CustomEvent<{ index: number | null }>) => { e.stopPropagation(); this.picks += 1; this.ruleIndex = e.detail.index; this.picking = true; }}></mh-show-rules>
      ${this.now ? html`<mh-screens-part .t=${t} ?section=${this.section} .screens=${this.screens} now=${this.now}></mh-screens-part>` : nothing}`;
  }

  override render() {
    const { t } = this;
    const heading = !this.picking ? this.name : t(this.ruleIndex === null ? 'smart.pick.title' : 'smart.pick.changeTitle');
    return html`<mh-sheet .t=${t} ?open=${this.open} .back=${this.picking} icon="visibility"
        heading=${heading} subheading=${this.picking ? this.name : t('smart.show.sheet')}
        @back=${(e: Event) => { e.stopPropagation(); this.back(); }}
        @close=${(e: Event) => { e.stopPropagation(); this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true })); }}>
      ${this.open ? this.renderBody() : nothing}
    </mh-sheet>`;
  }
}

if (!customElements.get('mh-show-panel')) customElements.define('mh-show-panel', MhShowPanel);

declare global {
  interface HTMLElementTagNameMap { 'mh-show-panel': MhShowPanel }
}
