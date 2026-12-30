import type { Translate } from '../../i18n';
import type { HubLayout, SectionLayout } from '../../layout/types';
import { boardTitle } from './board-names';
import { noRoomFor, planTitle, type NoPlan } from './new-plan';

// The floor plans to choose from in the window to add something. Apart from what comes of that choice: only this window needs it.

/** A plan that a panel can get a copy of. `on`: the dashboard it stands on, where another one has the same name. */
export interface PlanPick { section: SectionLayout; name: string; on: string | null }

/** The plans in the house, but for those on this dashboard. */
export function plansElsewhere(layout: HubLayout, dashboardId: string, t: Translate): PlanPick[] {
  const found = layout.dashboards.filter(({ id }) => id !== dashboardId).flatMap((dashboard) => (dashboard.sections ?? []).filter(({ plan }) => plan)
    .map((section) => ({ section, name: planTitle(section.name ?? t('section.own'), t), on: boardTitle(dashboard, t) })));
  return found.map((one) => (found.some((other) => other !== one && other.name === one.name) ? one : { ...one, on: null }));
}

/** A plan that can be added: a copy of the one of `from`, or without that a new one. `no`: why it cannot be had now. */
export interface PlanChoice { from: SectionLayout | null; name: string; about: string; no: NoPlan | null }

/** What can be added to a dashboard: a new plan; and to a panel, which has one thing only, also each plan that stands elsewhere. */
export function planChoices(layout: HubLayout, { dashboardId, panel }: { dashboardId: string; panel: boolean }, t: Translate): PlanChoice[] {
  // what is on a panel goes for what comes
  const beside = panel ? { ...layout, dashboards: layout.dashboards.filter(({ id }) => id !== dashboardId) } : layout;
  const picks = panel ? plansElsewhere(layout, dashboardId, t).map(({ section, name, on }): PlanChoice => {
    const about = t('plan.pick.text');
    return { from: section, name, about: on === null ? about : t('tile.join', { a: on, b: about }), no: noRoomFor(beside, section) };
  }) : [];
  return [...picks, { from: null, name: t('plan.add'), about: t('plan.add.text'), no: noRoomFor(beside) }];
}
