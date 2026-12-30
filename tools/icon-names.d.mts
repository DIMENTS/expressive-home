import type { IconName } from '../src/ui/icons/icons';

export const NEVER_ALIKE: readonly (readonly [IconName, IconName])[];
export type SetNames = Readonly<Record<string, string | null>>;
export const SET_NAMES: Readonly<Record<'phosphor' | 'lucide' | 'tabler', SetNames>>;
