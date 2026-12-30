import { detectImageMime } from '../../controls/camera-image';
import type { FoundFile } from '../../files/resolve';
import type { FileKind } from '../../files/types';
import { HOST_LIMITS, type WidgetHouse } from '../../widgets/host';
import type { WidgetFileKind } from '../../widgets/widget-file';
import type { UiContext } from '../app/context';

// The files of the house that somebody chose for an own widget: the widget gets the contents, and never where they are or
// what they are called.

/** The kinds of files of the house, by what a widget file calls them. */
export const HOUSE_KINDS: Readonly<Record<WidgetFileKind, FileKind>> = { image: 'photo', font: 'font', icon: 'icon' };

/** Whether it is more than a page away from home can give a widget. */
export const tooLargeAway = (bytes: number): boolean => bytes > HOST_LIMITS.fileAway;

const no = <Reason extends 'none' | 'unavailable' | 'too-big'>(reason: Reason) => ({ ok: false, reason }) as const;

/** What a frame was told of one name: which contents are behind it, or null when there were none, and whether those came. */
interface Told { name: string; kind: WidgetFileKind; id: string | null; came: boolean }

/** Gives the frame of one widget its files, and knows when what it was given is no longer what there is. */
export function createWidgetFiles(ctx: Pick<UiContext, 'files' | 'screen'>) {
  const { files, screen } = ctx;
  const told = new Map<string, Told>();
  const find = (name: string, kind: WidgetFileKind): FoundFile | null => files?.find(`asset:${name}`, HOUSE_KINDS[kind]) ?? null;
  const sizeOf = ({ info }: FoundFile): 'whole' | 'small' => (info.small > 0 && (screen?.phone || files!.source.view().photos === 'small') ? 'small' : 'whole');

  const asset: WidgetHouse['asset'] = async (name, kind) => {
    // what is not known yet can still come, and then the widget starts anew
    const file = find(name, kind);
    const mine: Told = { name, kind, id: file?.info.id ?? null, came: true };
    told.set(`${kind} ${name}`, mine);
    if (!files || files.source.why() !== null) return no('unavailable');
    if (!file) return no('none');
    const size = sizeOf(file);
    if (files.source.where === 'door' && tooLargeAway(size === 'small' ? file.info.small : file.info.bytes)) return no('too-big');
    const bytes = await file.bytes(size);
    mine.came = bytes !== null;
    if (!bytes) return no('unavailable');
    // a small version can be another kind of picture than its photo, and its beginning tells
    const type = (size === 'small' && detectImageMime(bytes)) || file.info.type;
    return { ok: true, value: { bytes: bytes.slice().buffer as ArrayBuffer, type, kind } };
  };

  return {
    asset,
    /** Other contents, or none, are behind a name now than when the widget asked for it. */
    changed: (): boolean => [...told.values()].some(({ name, kind, id }) => (find(name, kind)?.info.id ?? null) !== id),
    /** Asks once more for what did not come; true when any of it is here now. */
    async arrived(): Promise<boolean> {
      const late = [...told.values()].filter(({ came }) => !came).map(async ({ name, kind }) => {
        const file = find(name, kind);
        return file ? await file.bytes(sizeOf(file)) !== null : false;
      });
      return (await Promise.all(late)).includes(true);
    },
  };
}

export type WidgetFiles = ReturnType<typeof createWidgetFiles>;
