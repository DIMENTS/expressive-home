import { LitElement, css, nothing, type PropertyValues } from 'lit';
import type { WidgetFrom } from '../../widgets/widget-library';
import type { InstallWidget, OpenWorkbench } from './own-widgets';
import type { ProofLook } from './widget-proof';
import '../parts/button';
import '../parts/dialog';
import '../parts/radio-list';
import { sharedStyles } from '../parts/shared-styles';
import type { SnackbarMessage } from '../parts/snackbar';
import type { UiContext } from '../app/context';
import { Desk } from './workbench-desk';

/** A short notice for the page to show. */
export type WorkbenchNotice = Pick<SnackbarMessage, 'text' | 'icon'>;
/** Takes a widget that was made here into the house. False when it did not come in: whoever tried that said why, and everything is as it was. */
export type TakeMade = (asked: InstallWidget & { made: true }) => Promise<boolean>;

/**
 * The window of the workbench: nothing until it is asked for, and then the workbench with everything behind it. Reports
 * `close`, `notice` (WorkbenchNotice), and `take-in` { code } right after `close` for the work of somebody else, that comes
 * into the house like any other code.
 */
export class MhWorkbenchHost extends LitElement {
  static override properties = {
    ask: { attribute: false }, ctx: { attribute: false }, from: { attribute: false }, look: { attribute: false }, readonly: { type: Boolean }, atHome: { type: Boolean }, keyOnly: { type: Boolean },
    can: { attribute: false }, install: { attribute: false },
  };

  /** What to open; null: nothing. Another one is a new opening. */
  declare ask: OpenWorkbench | null;
  declare ctx: UiContext;
  /** Who made a widget of the house; null when nobody knows. */
  declare from: (id: string) => WidgetFrom | null;
  /** The look of the dashboard as it is now. */
  declare look: ProofLook | null;
  /** This device may change nothing: there is only code to read. */
  declare readonly: boolean;
  declare atHome: boolean;
  declare keyOnly: boolean;
  /** What the app on the hub can do; null when that does not matter. */
  declare can: readonly string[] | null;
  declare install: TakeMade;

  private desk: Desk | null = null;

  constructor() {
    super();
    this.ask = null;
    this.from = () => null;
    this.look = null;
    this.readonly = false;
    this.atHome = false;
    this.keyOnly = false;
    this.can = null;
    this.install = () => Promise.resolve(false);
  }

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    p { margin: 0; }
    .ask { display: grid; gap: var(--space-12); }
  `];

  override connectedCallback(): void {
    super.connectedCallback();
    // put back on the page it begins anew
    if (this.ask && this.hasUpdated && !this.desk) {
      this.desk = new Desk(this, this.ask);
      this.requestUpdate();
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.leave();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('ask')) return;
    this.leave();
    if (this.ask && this.isConnected) this.desk = new Desk(this, this.ask);
  }

  private leave(): void {
    this.desk?.leave();
    this.desk = null;
  }

  tell(detail: WorkbenchNotice): void {
    this.dispatchEvent(new CustomEvent('notice', { detail, bubbles: true, composed: true }));
  }

  close(): void {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  override render() {
    return this.desk?.render() ?? nothing;
  }
}

if (!customElements.get('mh-workbench-host')) customElements.define('mh-workbench-host', MhWorkbenchHost);

declare global {
  interface HTMLElementTagNameMap { 'mh-workbench-host': MhWorkbenchHost }
}
