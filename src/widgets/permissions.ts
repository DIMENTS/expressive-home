import type { MessageKey, Translate } from '../i18n/index';
import type { IconName } from '../ui/icons/icons';
import type { SettingType } from './settings';
import type { WidgetFile, WidgetFile1, WidgetFile2, WidgetFileKind, WidgetKind, WidgetSettingFile } from './widget-file';

/** What a widget can ask for, in the words of its file: a file with any other word is for a newer version. */
export const WIDGET_PERMISSIONS = ['devices', 'control', 'flows', 'zones', 'history', 'storage', 'storage-away', 'weather', 'energy', 'boards', 'assets'] as const;
export type WidgetPermission = (typeof WIDGET_PERMISSIONS)[number];

/** What a file may name and the dashboard cannot give yet: a widget that wants it is still for a newer version. */
export const NOT_YET: ReadonlySet<WidgetPermission> = new Set();

/** How many devices and flows a widget asks for when it is placed: what it may use, before it is taken in. */
export function chosenKinds(widget: WidgetFile): { devices: number; flows: number } {
  return { devices: widget.settings.filter((s) => s.type === 'device').length, flows: widget.settings.filter((s) => s.type === 'flow').length };
}

/** What a widget may do. A file of version 1 names no permissions: its devices it reads and controls, its flows it starts. */
export function permissionsOf(widget: WidgetFile): ReadonlySet<WidgetPermission> {
  if (widget.version === 2) return new Set(widget.permissions);
  const { devices, flows } = chosenKinds(widget);
  return new Set<WidgetPermission>([...(devices > 0 ? ['devices', 'control'] as const : []), ...(flows > 0 ? ['flows'] as const : [])]);
}

/** One that draws a tile asks for nothing: it hears of the device of that tile. */
const drawsTile = (widget: WidgetFile): boolean => widget.version === 2 && widget.draws !== undefined;

/** What a newer version of a widget may do that the one before may not. */
export function morePermissions(was: WidgetFile, now: WidgetFile): (WidgetPermission | 'ownDevice')[] {
  const [before, after] = [permissionsOf(was), permissionsOf(now)];
  return [...(drawsTile(now) && !drawsTile(was) ? ['ownDevice'] as const : []), ...WIDGET_PERMISSIONS.filter((one) => after.has(one) && !before.has(one))];
}

/** What a widget is, in a word or two for a card: a tile, a whole dashboard, or what draws the tiles of some kinds. */
export const SORT_BADGES = { tile: 'ownWidgets.badge.tile', full: 'ownWidgets.badge.full', draws: 'ownWidgets.badge.draws' } as const satisfies Record<string, MessageKey>;

/** One thing a widget wants. `help` says more, or is empty; `badge` is the same in a word or two; `marked`: it can make something happen in the house. */
export interface PermissionLine { id: WidgetPermission | 'ownDevice' | 'nothing'; icon: IconName; text: string; help: string; badge: string; marked?: true }
/** What a widget wants, what it never gets, and the badges of a card: each badge once. */
export interface PermissionView { wants: PermissionLine[]; never: string[]; badges: { text: string; marked?: true }[] }

/** The settings a widget gets devices with. */
const DEVICE_SETTINGS: readonly SettingType[] = ['device', 'devices', 'zone', 'class'];

/** Settings by what they have in common, in the order they first come. */
function grouped<K>(settings: readonly WidgetSettingFile[], keyOf: (setting: WidgetSettingFile) => K): Map<K, WidgetSettingFile[]> {
  const groups = new Map<K, WidgetSettingFile[]>();
  for (const setting of settings) {
    const key = keyOf(setting);
    groups.set(key, [...(groups.get(key) ?? []), setting]);
  }
  return groups;
}

/** Which devices a widget gets: a line for its rooms, for every kind, and for the devices chosen one by one. */
function deviceLines(widget: WidgetFile2, may: ReadonlySet<WidgetPermission>, t: Translate): PermissionLine[] {
  const of = (type: SettingType): WidgetSettingFile[] => widget.settings.filter((setting) => setting.type === type);
  const kindName = (kind: WidgetKind): string => t(`ownWidgets.kind.${kind}`);
  const line = (icon: IconName, text: string, help: MessageKey | null, badge: string): PermissionLine =>
    ({ id: 'devices', icon, text, help: [...(help ? [t(help)] : []), ...(may.has('control') ? [] : [t('ownWidgets.wants.readOnly')])].join(' '), badge });
  const lines: PermissionLine[] = [];

  const rooms = of('zone').length;
  if (rooms > 0) {
    lines.push(line('meeting_room', rooms === 1 ? t('ownWidgets.wants.zone') : t('ownWidgets.wants.zones', { n: rooms }), may.has('zones') ? 'ownWidgets.wants.zoneNamedHelp' : 'ownWidgets.wants.zoneHelp',
      rooms === 1 ? t('ownWidgets.badge.zone') : t('ownWidgets.badge.zones', { n: rooms })));
  }

  for (const [kind, settings] of grouped(of('class'), (setting) => setting.kind)) {
    const n = settings.length;
    const inRoom = settings.some(({ zone }) => zone !== undefined);
    const help = inRoom ? 'ownWidgets.wants.kindHelp' : 'ownWidgets.wants.kindHouseHelp';
    if (kind !== undefined) lines.push(line('category', t(inRoom ? 'ownWidgets.wants.kind' : 'ownWidgets.wants.kindHouse', { kind: kindName(kind) }), help, kindName(kind)));
    else lines.push(line('category', n === 1 ? t('ownWidgets.wants.kindAny') : t('ownWidgets.wants.kindsAny', { n }), help, n === 1 ? t('ownWidgets.badge.kindAny') : t('ownWidgets.badge.kindsAny', { n })));
  }

  // a setting that takes one device at most is the same as one of a single device
  const several = grouped(of('devices').filter(({ max }) => max !== 1), (setting) => setting.kind);
  const most = (settings: readonly WidgetSettingFile[] = []): number => settings.reduce((sum, { max = 0 }) => sum + max, 0);
  // a file that has no setting for a device at all still says that it wants to read one
  const ones = widget.settings.some(({ type }) => DEVICE_SETTINGS.includes(type)) ? of('device').length + of('devices').filter(({ max }) => max === 1).length : 1;
  // the badge counts every device chosen one by one, so that two lines with the same badge never say too little
  const counted = ones + most(several.get(undefined));
  const countBadge = counted === 1 ? t('ownWidgets.badge.device') : t('ownWidgets.badge.devices', { n: counted });
  for (const [kind, settings] of several) {
    const n = most(settings);
    if (kind !== undefined) lines.push(line('devices_other', t('ownWidgets.wants.devicesKind', { n, kind: kindName(kind) }), null, kindName(kind)));
    else lines.push(line('devices_other', t('ownWidgets.wants.devices', { n }), null, countBadge));
  }
  if (ones > 0) lines.push(line('devices_other', ones === 1 ? t('ownWidgets.wants.device') : t('ownWidgets.wants.deviceMany', { n: ones }), null, countBadge));
  return lines;
}

/** The one kind of everything a widget can choose devices with, or null when it can be more than that. */
function onlyKind(widget: WidgetFile2): WidgetKind | null {
  const kinds = new Set(widget.settings.filter(({ type }) => DEVICE_SETTINGS.includes(type)).map(({ kind }) => kind));
  const [kind] = kinds;
  return kinds.size === 1 && kind !== undefined ? kind : null;
}

/** The files a widget can be given: a line for each kind of file it has a setting for. */
function fileLines(widget: WidgetFile2, t: Translate): PermissionLine[] {
  const counts = grouped(widget.settings.filter(({ type }) => type === 'asset'), ({ file }): WidgetFileKind => file ?? 'image');
  if (counts.size === 0) counts.set('image', []);
  return (['image', 'font', 'icon'] as const).filter((kind) => counts.has(kind)).map((kind) => {
    const n = counts.get(kind)!.length;
    return {
      id: 'assets', icon: 'folder', badge: t(`ownWidgets.badge.${kind}`),
      ...(n > 1 ? { text: t(`ownWidgets.wants.${kind}s`, { n }), help: t('ownWidgets.wants.filesHelp') } : { text: t(`ownWidgets.wants.${kind}`), help: t('ownWidgets.wants.fileHelp') }),
    };
  });
}

/** What a widget of version 1 says: the texts it always had, each of them the whole line. */
function firstLines(widget: WidgetFile1, t: Translate): PermissionLine[] {
  const { devices: n, flows } = chosenKinds(widget);
  const lines: PermissionLine[] = [];
  if (n > 0) {
    lines.push(
      { id: 'devices', icon: 'devices_other', text: t('ownWidgets.mayRead', { n }), help: '', badge: n === 1 ? t('ownWidgets.badge.device') : t('ownWidgets.badge.devices', { n }) },
      { id: 'control', icon: 'toggle_on', text: t('ownWidgets.mayControl'), help: '', badge: t('ownWidgets.badge.control'), marked: true },
    );
  } else lines.push({ id: 'nothing', icon: 'widgets', text: t('ownWidgets.mayNothing'), help: '', badge: t('ownWidgets.badge.readsNothing') });
  if (flows > 0) lines.push({ id: 'flows', icon: 'play_circle', text: t('ownWidgets.mayFlows', { n: flows }), help: '', badge: t('ownWidgets.badge.flows'), marked: true });
  return lines;
}

/** The lines of one permission of version 2. */
function linesOf(id: WidgetPermission, widget: WidgetFile2, may: ReadonlySet<WidgetPermission>, t: Translate): PermissionLine[] {
  const line = (icon: IconName, name: 'control' | 'flows' | 'zoneNames' | 'history' | 'storage' | 'storageAway' | 'weather' | 'energy' | 'boards'): PermissionLine =>
    ({ id, icon, text: t(`ownWidgets.wants.${name}`), help: t(`ownWidgets.wants.${name}Help`), badge: t(`ownWidgets.badge.${name}`) });
  switch (id) {
    case 'devices': return deviceLines(widget, may, t);
    case 'control': {
      const kind = onlyKind(widget);
      return [{ ...line('toggle_on', 'control'), ...(kind ? { badge: t('ownWidgets.badge.controlKind', { kind: t(`ownWidgets.kind.${kind}`) }) } : {}), marked: true }];
    }
    case 'flows': return [{ ...line('play_circle', 'flows'), marked: true }];
    case 'zones': return [line('meeting_room', 'zoneNames')];
    case 'history': return [line('history', 'history')];
    case 'storage': return [line('sticky_note_2', 'storage')];
    case 'storage-away': return [line('cloud', 'storageAway')];
    case 'weather': return [line('partly_cloudy_day', 'weather')];
    case 'energy': return [line('bolt', 'energy')];
    case 'boards': return [line('dashboard', 'boards')];
    case 'assets': return fileLines(widget, t);
  }
}

/**
 * What a widget wants, in plain words, for everybody who shows it: before it is taken in, on a card, and for its maker.
 * The lines have an order of their own, not that of the file, and never say less than the widget can read.
 */
export function describePermissions(widget: WidgetFile, t: Translate): PermissionView {
  const may = permissionsOf(widget);
  const calm = !may.has('control') && !may.has('flows');
  const draws = drawsTile(widget);
  const wants = widget.version === 1 ? firstLines(widget, t) : WIDGET_PERMISSIONS.filter((id) => may.has(id)).flatMap((id) => linesOf(id, widget, may, t));
  if (draws) wants.unshift({ id: 'ownDevice', icon: 'devices_other', text: t('ownWidgets.wants.ownDevice'), help: t('ownWidgets.wants.ownDeviceHelp'), badge: t('ownWidgets.badge.ownDevice') });
  if (wants.length === 0) wants.push({ id: 'nothing', icon: 'widgets', text: t('ownWidgets.wants.nothing'), help: t('ownWidgets.wants.nothingHelp'), badge: t('ownWidgets.badge.readsNothing') });
  const badges = new Map(wants.map(({ badge, marked }) => [badge, { text: badge, ...(marked ? { marked } : {}) }]));
  return {
    wants,
    never: widget.version === 1 ? [t('ownWidgets.mayNot')] : [...(calm ? [t('ownWidgets.wants.controlsNothing')] : []), t(draws ? 'ownWidgets.wants.neverDraws' : 'ownWidgets.wants.never')],
    badges: [...badges.values(), ...(calm ? [{ text: t('ownWidgets.badge.controlsNothing') }] : [])],
  };
}
