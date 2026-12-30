const ID_LENGTH = 16;
const START = 'tpl-start-';
const MADE = /^tpl-[a-z0-9]{16}$/;
const STARTER = /^tpl-start-[a-z0-9-]{1,40}$/;

/** What stands before the id of a widget where a tile names one in the place of a template. */
export const WIDGET_USE = 'widget:';

/** The id of a template someone made, never that of one to start from. From getRandomValues: randomUUID only exists on a secure origin. */
export function newTemplateId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
  return `tpl-${[...bytes].map((byte) => (byte % 36).toString(36)).join('')}`;
}

/** The id of a template: one that was made, or one the app has to start from. */
export const isTemplateId = (raw: unknown): raw is string => typeof raw === 'string' && (MADE.test(raw) || STARTER.test(raw));
/** Whether an id is of a template the app has to start from; one that is added to the library keeps it. */
export const isStarterId = (id: string): boolean => id.startsWith(START);
