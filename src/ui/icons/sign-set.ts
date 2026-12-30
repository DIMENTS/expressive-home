/** In which set an icon that says something stands: an alarm, and the sign of a warning, look the same everywhere; anything else follows the page (null). */
export const signSet = (name: string, alarm = false): 'material' | null => (alarm || name === 'warning' ? 'material' : null);
