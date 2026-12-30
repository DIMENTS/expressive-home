import { html, type TemplateResult } from 'lit';
import type { MessageKey, Translate } from '../../i18n';
import type { ReadState } from '../../widgets/live-reads';

/** The widgets that read the hub, by the start of their texts. */
export type HubWidget = 'moodWidget' | 'logicWidget' | 'peopleWidget' | 'timelineWidget';

/** What such a widget says instead of what it shows: short on the tile, in full in its window and to a screen reader. */
export interface Said { short: string; long: string }

export const sameSaid = (text: string): Said => ({ short: text, long: text });

/** What a widget says when the hub has none of what it shows, as when there are none yet. */
const NONE: Record<HubWidget, MessageKey> = {
  moodWidget: 'moodWidget.none', logicWidget: 'logicWidget.none', peopleWidget: 'peopleWidget.none', timelineWidget: 'timelineWidget.empty',
};

/**
 * Why a widget that reads the hub has nothing to show; null while nothing went wrong. Without the right, the page of the
 * app on the hub says that the app may not: there is no key there; away, so does a page the app on the hub answers for.
 */
export function readSay(error: ReadState<unknown>['error'], widget: HubWidget, t: Translate, served: boolean): Said | null {
  const appMayNot = { short: t('widget.appMayNot'), long: t('widget.appMayNotLong') };
  switch (error) {
    case 'no-right': return served ? appMayNot : { short: t(`${widget}.noRight`), long: t(`${widget}.noRightLong`) };
    case 'app-may-not': return appMayNot;
    case 'update': return sameSaid(t('widget.updateApp'));
    case 'home-only': return sameSaid(t('widget.homeOnly'));
    case 'none': return sameSaid(t(NONE[widget]));
    case 'failed': return sameSaid(t('chip.offline'));
    default: return null;
  }
}

/** What the settings of such a widget say instead of its list while it is not read, or cannot be; null once it is. */
export function pickWaiting(read: ReadState<unknown> | null, widget: HubWidget, t: Translate, served: boolean): string | null {
  if (read && read.value !== null) return null;
  return readSay(read?.error ?? null, widget, t, served)?.long ?? t('widget.setting.reading');
}

/** Nothing could be read; that there is none of it yet is no fault, and neither is that it is still read. */
export const wentWrong = (read: ReadState<unknown> | null): boolean => read !== null && read.value === null && read.error !== null && read.error !== 'none';

/** What a face of a widget tells its tile: whether it says that something went wrong. */
export function tellFault(face: HTMLElement, fault: boolean): void {
  face.dispatchEvent(new CustomEvent<boolean>('face-fault', { detail: fault, bubbles: true, composed: true }));
}

/** On a tile the short text is seen and the full one heard. */
export const sayFace = (said: Said): TemplateResult => (said.short === said.long
  ? html`<p class="say">${said.short}</p>`
  : html`<p class="say" aria-hidden="true">${said.short}</p><p class="unseen">${said.long}</p>`);
