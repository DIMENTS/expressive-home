import { mayBeFree, realStateOf } from '../../controls/real-state';
import type { TileSpec } from '../../dashboard/types';
import type { SeenFile } from '../../files/types';
import type { Device } from '../../homey/types';
import { canIconFile } from '../../layout/tiles';
import type { TileLayout } from '../../layout/types';
import type { StyleContext, UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import type { TileState } from './tile-view';

/** `kept`: the drawing of the app itself, whatever set of icons the page has and whatever was chosen. */
export interface TileIcon { name: IconName; file: { address: string; colours: boolean } | null; kept: boolean }

/** Whether this tile says a real state somewhere: of its one value, or of one among several. What was a lock stays one while it is gone. */
export function saysReal(spec: TileSpec, device: Device | undefined): boolean {
  if (spec.kind === 'flow' || spec.kind === 'widget') return false;
  if (spec.kind === 'guard') return true;
  if (!device) return false;
  return spec.kind === 'multi' ? !mayBeFree(spec, device) : realStateOf(spec, device) !== null;
}

/** Whether an icon came from somebody else, however this page was told. */
export const ofOther = (file: SeenFile): boolean => file.other === true || file.from === 'package';

/** Whether an icon of the files has colours of its own to show, where nobody chose. One in a single colour takes that of where it stands, as any icon. */
export const inOwnColours = ({ colours = [] }: { colours?: readonly string[] | undefined }): boolean => colours.length > 1;

/**
 * What stands for the icon `name` on a tile: the file that was chosen for this tile, else the one the theme has for this
 * very icon, else the icon itself, in the set of the page. A file that is not there, or may not be here, is passed over. In
 * alarm it is always the icon that everybody knows. Where a real state is said a file has one colour, so it tells nothing by
 * itself, and is never of somebody else: a lock that is drawn open while it is shut would be believed.
 */
export function tileIcon({ spec, tile, device, name, danger, ctx }: {
  spec: TileSpec; tile?: TileLayout; device?: Device; name: IconName; danger: boolean; ctx: UiContext;
}): TileIcon {
  if (danger) return { name, file: null, kept: true };
  if (ctx.style?.plain) return { name, file: null, kept: false };
  const real = saysReal(spec, device);
  const themed = ctx.style?.iconFiles;
  for (const wanted of [canIconFile(spec) ? (tile ?? spec).iconFile : undefined, themed && Object.hasOwn(themed, name) ? themed[name] : undefined]) {
    const file = wanted && ctx.files?.find(wanted.file, 'icon');
    if (!file || file.info.noTile || (real && ofOther(file.info))) continue;
    const address = file.address('small');
    if (address !== null) return { name, file: { address, colours: wanted.colours === true && !real }, kept: false };
  }
  return { name, file: null, kept: false };
}

/**
 * The drawing that what lies behind an icon is cut to, where the theme has one of the house for on or for off. In alarm, with
 * attention and out of reach it is always the shape it is known by. It cuts the icon as well, so with `real`, where a real
 * state is said, one of somebody else is passed over, as `tileIcon` does.
 */
export function iconCut(style: StyleContext | undefined, state: TileState, real = false): string | null {
  const which = state === 'on' ? 'on' : state === 'off' || state === 'neutral' ? 'off' : null;
  if (!which || (real && style?.iconOther?.[which])) return null;
  return style?.iconShape?.[which] ?? null;
}
