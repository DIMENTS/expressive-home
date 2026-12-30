// What a browser has to know to show the app, asked of the browser itself: what one calls itself says little about another.

export interface Asked {
  supports(condition: string): boolean;
  media(query: string): boolean;
  /** Styles as objects, which the app has all of its styles in. */
  sheets: boolean;
}

/** Whether the app can be drawn here at all. All of it is in Chrome 105, Safari 16.4 and Firefox 121. */
export const canShow = (asked: Asked): boolean =>
  asked.sheets && asked.supports('selector(:has(a))') && asked.supports('(container-type: inline-size)') && asked.media('(width >= 0px)');

/** Which version of Chrome, or of Safari, this is; null when it does not say. */
export function versionIn(agent: string): string | null {
  return /(?:Chrome|CriOS|Firefox|FxiOS)\/(\d+)/.exec(agent)?.[1] ?? /Version\/(\d+(?:\.\d+)?)[^]*Safari\//.exec(agent)?.[1] ?? null;
}

export const kindIn = (agent: string): 'android' | 'apple' | 'other' => (/Android/.test(agent) ? 'android' : /iPhone|iPad|Macintosh[^]*Version\//.test(agent) ? 'apple' : 'other');
