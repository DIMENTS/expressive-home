import { mayBeFree, realStateOf } from '../../controls/real-state';
import { isDeviceTile, type TileSpec } from '../../dashboard/types';
import type { Device, HomeySnapshot } from '../../homey/types';
import { effectiveCols } from '../../layout/tiles';
import type { HubLayout } from '../../layout/types';
import { ALARM_ACTIVITY } from '../../recognition/table';
import type { TemplateKind } from '../../templates/types';
import { faceOf, widgetOfUse, type FaceAnswer } from '../../widgets/tile-face';
import type { UiContext } from '../app/context';
import { drawnSpecs } from './icons-in-use';

// What the windows say of an own widget that draws tiles.

type FaceContext = Pick<UiContext, 't' | 'widgets' | 'style'>;

/** Who draws a tile as it stands there; null where widgets draw no tiles at all. `here`: also as far as this screen lets it. */
export function faceOfTile({ widgets, style }: FaceContext, spec: TileSpec, device: Device | undefined, panel: boolean, here = true): FaceAnswer | null {
  if (!widgets?.faces) return null;
  return faceOf({
    kind: spec.kind, own: 'template' in spec ? spec.template : undefined, faces: widgets.faces(), widgets: widgets.own?.() ?? [], panel,
    size: { cols: effectiveCols(spec.kind, spec.size, spec.cols), rows: spec.rows ?? 1 }, can: mayBeFree(spec, device),
    safe: here && (widgets.safe?.() ?? false), contrast: here && (style?.plain ?? false), held: here && (widgets.facesHeld?.() ?? false),
    off: (id) => here && (widgets.pool?.off(id) ?? false),
  });
}

/** How many tiles name a widget themselves, also one the house does not have. */
export const tilesNaming = (layout: HubLayout, id: string): number =>
  layout.dashboards.flatMap(({ sections }) => sections ?? []).flatMap(({ tiles }) => tiles).filter(({ template }) => template !== undefined && template.use !== false && widgetOfUse(template.use) === id).length;

/** The tiles of the house a widget draws, chosen for their kind and for each of them. */
const drawnBy = (ctx: FaceContext, layout: HubLayout, snapshot: HomeySnapshot, id: string): TileSpec[] =>
  layout.dashboards.flatMap((board) => drawnSpecs({ ...layout, dashboards: [board] }, snapshot, ctx.t.locale).filter((spec) => {
    const face = faceOfTile(ctx, spec, isDeviceTile(spec) ? snapshot.devices[spec.deviceId] : undefined, board.arrangement?.kind === 'panel', false);
    return face?.by === 'widget' && face.widget.id === id;
  }));

/** The names of the locks, doors and alarms among them, of the kinds that are asked, each device once. */
export function guardsDrawnBy(ctx: FaceContext, layout: HubLayout, snapshot: HomeySnapshot, id: string, kinds: readonly TemplateKind[]): string[] {
  const names = new Map<string, string>();
  for (const spec of drawnBy(ctx, layout, snapshot, id)) {
    const device = isDeviceTile(spec) ? snapshot.devices[spec.deviceId] : undefined;
    if (!device || !isDeviceTile(spec) || !kinds.includes(spec.kind as TemplateKind)) continue;
    const real = realStateOf(spec, device);
    // who walks by is no door and no alarm
    if (real === null || real.why === 'guarded' || (ALARM_ACTIVITY.includes(real.baseId) && real.baseId !== 'alarm_contact')) continue;
    names.set(device.id, device.name.trim() || ctx.t('tile.unnamed'));
  }
  return [...names.values()];
}

/** How many tiles of the house a widget draws, chosen for their kind and for each of them, together; with `kind` only those of that kind. */
export const tilesDrawnBy = (ctx: FaceContext, layout: HubLayout, snapshot: HomeySnapshot, id: string, kind?: TemplateKind): number =>
  drawnBy(ctx, layout, snapshot, id).filter((spec) => kind === undefined || spec.kind === kind).length;

/** Why no widget can be chosen to draw tiles; `fixed`: one that was chosen for the house cannot be taken off here either. Null: it can. */
export function whyNoFace({ t, widgets }: FaceContext): { text: string; fixed: boolean } | null {
  if (widgets?.ownAtHomeOnly?.()) return { text: t('ownWidgets.atHome'), fixed: true };
  if (!widgets?.canDraw?.()) return { text: t('tileWidget.oldApp'), fixed: true };
  if (widgets.safe?.()) return { text: t('tileWidget.safe'), fixed: false };
  return widgets.facesHeld?.() ? { text: t('tileWidget.held'), fixed: false } : null;
}
