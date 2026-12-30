import type { MessageKey, Translate } from '../../i18n';
import { applyEdit, type LayoutEdit } from '../../layout/edit';
import { panelSectionId, type HubLayout, type SectionLayout } from '../../layout/types';
import { housePlans, planBytes } from '../../plan/size';
import { PLAN_LIMITS, PLAN_SIDE, type PlanView } from '../../plan/types';

// What comes before a floor plan is drawn on, and after: whether there can be one more, what it begins with, and what it is
// asked with when it goes.

/** What a new plan begins with: one floor, with nothing on it. */
export const firstPlan = (t: Translate): PlanView =>
  ({ floors: [{ id: 'f-1', name: t('plan.floor.first'), w: PLAN_SIDE, h: 640, rooms: [], shapes: [], items: [], doors: [], texts: [] }] });

/** A new section with one, as wide as a flowing grid is. */
export const planSection = (id: string, t: Translate): SectionLayout =>
  ({ id, kind: 'own', column: 'left', name: t('plan.add.name'), icon: 'map', tiles: [], hero: null, span: 'full', plan: firstPlan(t) });

/** A new one takes no more than this, in bytes. */
const NEW_BYTES = 256;

/** Why there cannot be another plan. */
export type NoPlan = Extract<MessageKey, `plan.limit.${string}`>;

/** Weighing the plans of a house takes a while, and it is asked for every section while a dashboard is arranged. */
const weighed = new WeakMap<HubLayout, ReturnType<typeof housePlans>>();

/** Why there is no room in the house for one more plan, such as for a copy of this one; null: there is. */
export function noRoomFor(layout: HubLayout, { plan, tiles }: Pick<SectionLayout, 'plan' | 'tiles'> = { tiles: [] }): NoPlan | null {
  const { plans, bytes } = weighed.get(layout) ?? housePlans(layout);
  weighed.set(layout, { plans, bytes });
  if (plans >= PLAN_LIMITS.plans) return 'plan.limit.plans';
  return bytes + (plan ? planBytes(plan, tiles.map(({ at }) => at ?? [])) : NEW_BYTES) > PLAN_LIMITS.houseBytes ? 'plan.limit.house' : null;
}

const sectionIn = (layout: HubLayout, dashboardId: string, sectionId: string): SectionLayout | undefined =>
  layout.dashboards.find(({ id }) => id === dashboardId)?.sections?.find(({ id }) => id === sectionId);

/** Why this section cannot get a plan; null: it can. */
export const noPlanFor = (layout: HubLayout, dashboardId: string, sectionId: string): NoPlan | null =>
  noRoomFor(layout) ?? ((sectionIn(layout, dashboardId, sectionId)?.tiles.length ?? 0) > PLAN_LIMITS.tiles ? 'plan.limit.tiles' : null);

/** What takes the plan away from a section, and the words that it is asked with first. */
export interface PlanRemoval { edit: LayoutEdit; question: { heading: string; text: string; ok: string } }

export function planRemoval(layout: HubLayout, where: { dashboardId: string; sectionId: string }, t: Translate): PlanRemoval {
  const edit: LayoutEdit = { type: 'set-plan', ...where, plan: null };
  const kindOf = ({ dashboards }: HubLayout) => dashboards.find(({ id }) => id === where.dashboardId)?.arrangement?.kind;
  const opens = kindOf(layout) === 'panel' && kindOf(applyEdit(layout, edit)) !== 'panel';
  return { edit, question: { heading: t('plan.remove.title'), text: [t('plan.remove.text'), ...(opens ? [t('plan.remove.panel')] : [])].join(' '), ok: t('plan.remove.yes') } };
}

/** A plan by the name of its section; one that has no name but that it is a plan is not called that twice. */
export const planTitle = (section: string, t: Translate): string => (section === t('plan.add.name') ? section : t('plan.pick', { name: section }));

/** A plan that is added, and what to open of it: a new one is drawn on at once, a copy is there as it is. */
export interface PlanAdded { edit: LayoutEdit; open: { sectionId: string; start: 'starters' } | null }

/** `newId`: for the section of a new plan, where that does not take the place of a panel. */
export function planAdded({ dashboardId, panel, newId }: { dashboardId: string; panel: boolean; newId: string }, from: SectionLayout | null, t: Translate): PlanAdded {
  const sectionId = panel ? panelSectionId(dashboardId) : newId;
  const section = from ?? planSection(sectionId, t);
  return {
    edit: panel ? { type: 'set-panel-plan', dashboardId, section } : { type: 'add-section', dashboardId, section, index: Infinity },
    open: from ? null : { sectionId, start: 'starters' },
  };
}

const KEEPS_PLAN = 'plan:';

/** The plans of a dashboard that can stay when it becomes a panel, to choose from before its tiles. `alone`: the dashboard is one and nothing else, so there is nothing to ask. */
export function plansToKeep(layout: HubLayout, dashboardId: string, t: Translate): { options: { id: string; label: string }[]; alone: boolean } {
  const sections = layout.dashboards.find(({ id }) => id === dashboardId)?.sections ?? [];
  const options = sections.filter(({ plan }) => plan).map(({ id, name }) => ({ id: `${KEEPS_PLAN}${id}`, label: planTitle(name ?? t('section.own'), t) }));
  return { options, alone: options.length === 1 && sections.length === 1 };
}

/** What `set-arrangement` keeps of what was chosen: a whole plan, or a tile by its id. */
export const keepFor = (chosen: string | null): { keepPlanId: string } | { keepTileId: string | null } =>
  (chosen?.startsWith(KEEPS_PLAN) ? { keepPlanId: chosen.slice(KEEPS_PLAN.length) } : { keepTileId: chosen });
