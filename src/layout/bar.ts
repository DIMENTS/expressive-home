import { OVERVIEW_ID, type DashboardLayout } from './types';

/** Whether a dashboard stands in the bar. The Overzicht always does, so there is always one. */
export const inBar = (board: DashboardLayout): boolean => board.id === OVERVIEW_ID || board.inBar !== false;
