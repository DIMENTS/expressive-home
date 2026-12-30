import { createTranslate } from '../src/i18n/index';
import { starterText } from '../src/templates/starters';
import type { Picture } from './pictures';

// Templates for what measures the speed: one to turn, one with a chart, one with words and CSS of its own, and as many with a photo of its own as a dashboard draws.

export const PHOTOS = 12;
const t = createTranslate('nl');
export const face = (inside: string): string => `<face size="small wide">\n${inside}\n</face>`;
export const TEXTS: Record<string, string> = {
  dimmer: starterText('tpl-start-dimmer', t)!,
  chart: starterText('tpl-start-chart', t)!,
  // one with CSS of its own, as somebody makes it who wants another look
  written: `<template name="Geschreven" for="any">
${face('  <stack gap="s"><row gap="s"><icon size="s"/><name/></row><text part="now" size="l">Aan {dim}</text><bar of="dim"/></stack>')}
<css>::part(now) { letter-spacing: 0.04em; text-transform: uppercase; }</css>
</template>`,
  ...Object.fromEntries(Array.from({ length: PHOTOS }, (_, at) => [`photo-${at}`, `<template name="Foto ${at}" for="any">\n${face(`  <grid gap="m" columns="2"><image fit="cover" ratio="4:3" src="asset:foto-${at}"/><stack gap="s"><name/><state/></stack></grid>`)}\n</template>`])),
};
const HUES = ['#182447', '#c9706a', '#9cc9ee', '#7d9a5c', '#cbb98a', '#5b3b5e', '#2f4a2b', '#f2d6c4', '#5c6b7a', '#a9779b', '#d99a78', '#1c1a30'];
export const PICTURES: Record<string, Picture> = Object.fromEntries(HUES.slice(0, PHOTOS).map((hue, at) => [`foto-${at}`, { width: 1280, height: 960, colours: [hue, '#fbf6ea', HUES[(at + 5) % HUES.length]!], grain: 14 }]));
