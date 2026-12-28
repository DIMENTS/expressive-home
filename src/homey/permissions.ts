export type Feature = 'readDevices' | 'controlDevices' | 'readZones' | 'readFlows' | 'startFlows' | 'readInsights' | 'readSystem';

export const FEATURE_SCOPES: Record<Feature, string> = {
  readDevices: 'homey.device.readonly', controlDevices: 'homey.device.control', readZones: 'homey.zone.readonly',
  readFlows: 'homey.flow.readonly', startFlows: 'homey.flow.start', readInsights: 'homey.insights.readonly', readSystem: 'homey.system.readonly',
};

/** A granted scope covers the required one when it is equal to it or a prefix of it at a dot boundary. */
export function can(scopes: string[], required: string): boolean {
  return scopes.some((granted) => granted === required || required.startsWith(`${granted}.`));
}

export function missingFeatures(scopes: string[]): Feature[] {
  return (Object.keys(FEATURE_SCOPES) as Feature[]).filter((feature) => !can(scopes, FEATURE_SCOPES[feature]));
}

/**
 * Rights only some widgets need. They stand apart from the seven: a key without them still may do everything the
 * dashboard asks for, and only the widget itself looks at them.
 */
export type WidgetRight = 'readMoods' | 'setMood' | 'readLogic' | 'changeLogic' | 'readUsers' | 'readNotifications';

export const WIDGET_SCOPES: Record<WidgetRight, string> = {
  readMoods: 'homey.mood.readonly', setMood: 'homey.mood.set', readLogic: 'homey.logic.readonly', changeLogic: 'homey.logic',
  readUsers: 'homey.user.readonly', readNotifications: 'homey.notifications.readonly',
};

export function missingWidgetRights(scopes: string[]): WidgetRight[] {
  return (Object.keys(WIDGET_SCOPES) as WidgetRight[]).filter((right) => !can(scopes, WIDGET_SCOPES[right]));
}

/** A right to read what a widget shows. */
export type WidgetReadRight = Extract<WidgetRight, 'readMoods' | 'readLogic' | 'readUsers' | 'readNotifications'>;

const READS: Readonly<Record<string, WidgetReadRight>> = { mood: 'readMoods', logic: 'readLogic', people: 'readUsers', timeline: 'readNotifications' };

/** The right a widget of the app needs beyond the seven to show anything; null when the seven are enough. */
export const widgetRight = (widget: string): WidgetReadRight | null => (Object.hasOwn(READS, widget) ? READS[widget]! : null);
