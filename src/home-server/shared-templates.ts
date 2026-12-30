import { createKeptTemplates, type KeptTemplates } from '../templates/kept';

export type SharedTemplates = Omit<KeptTemplates, 'reread'>;

/**
 * The templates of the house on the hub, apart from the looks and with a number of their own: an app of before reads
 * neither of the two keys, so it can never drop them.
 */
export const createSharedTemplates = (deps: Parameters<typeof createKeptTemplates>[0]): SharedTemplates => createKeptTemplates(deps);
