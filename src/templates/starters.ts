import { assetName } from '../files/resolve';
import type { MessageKey, Translate } from '../i18n/index';
import type { ForKind } from './types';

// The templates the app has to start from. One of them is a text like any other, in the language of the house at the moment
// it is added; from then on it is of the house. Their ids never change: a theme can name one, and means the same everywhere.

/** `photo`: what stands for the photo that was chosen, as a text of tags names it. */
type Write = (t: Translate, photo: string | null) => string;
interface Starter { id: string; name: MessageKey; kinds: readonly ForKind[]; write: Write }

const written = (name: string, kinds: readonly ForKind[], faces: string): string => `<template name="${name}" for="${kinds.join(' ')}">\n${faces}\n</template>`;

const dimmer: Write = (t) => {
  const [on, off, was] = [t('templateStart.word.on'), t('templateStart.word.off'), t('templateStart.word.was')];
  return `  <face size="wide">
    <row gap="m">
      <dial of="dim" size="l"><icon/></dial>
      <stack gap="none">
        <text size="xl">{if active}{dim}{else}${off}{end}</text>
        <name/>
        <text size="s">{if active}${on}{else}${was} {dim}{end}</text>
      </stack>
    </row>
  </face>
  <face size="small">
    <stack gap="s">
      <row gap="s"><dial of="dim" size="s"><icon size="s"/></dial><text size="l">{if active}{dim}{else}${off}{end}</text></row>
      <name/>
    </stack>
  </face>`;
};

const chart: Write = () => `  <face size="small wide">
    <stack gap="s">
      <row gap="s" align="center"><icon size="s"/><name size="s"/></row>
      <value size="xl" unit="small"/>
      <chart fill="true" range="24h"/>
    </stack>
  </face>`;

/**
 * What a thermostat does, one pill at a time. They ask by themselves whether there is a mode, for many have none: without one
 * it heats. "Not active" is a tile that is off; one that is on and has nothing to do is neither. `small`: only the words, for
 * on a single tile of a phone there is no room for a pill beside a ring, nor under it.
 */
function doing(t: Translate, indent: string, small = false): string {
  const pill = (when: string, icon: string, text: string): string => (small ? `<text size="s" when="${when}">${text}</text>` : `<chip when="${when}" icon="${icon}">${text}</chip>`);
  const [heating, cooling, idle, off] = [t('templateStart.word.heating'), t('templateStart.word.cooling'), t('templateStart.word.idle'), t('templateStart.word.off')];
  return [
    pill('active', 'local_fire_department', `{if thermostat_mode and thermostat_mode != "heat"}{else}${heating}{end}`),
    pill('active', 'ac_unit', `{if thermostat_mode and thermostat_mode = "cool"}${cooling}{end}`),
    pill('active', 'tune', '{if thermostat_mode and thermostat_mode != "heat" and thermostat_mode != "cool"}{thermostat_mode}{end}'),
    pill('not active', 'power_settings_new', off),
    pill('not unavailable', 'spa', `{if active or not active}{else}${idle}{end}`),
  ].map((line) => `${indent}${line}`).join('\n');
}

const ring: Write = (t) => {
  const [now, goal, to] = [t('templateStart.word.now'), t('templateStart.word.goal'), t('templateStart.word.to')];
  /** Whether it measures; nought is not nothing. */
  const measures = 'measure_temperature or measure_temperature = 0';
  /** What does not measure has where it goes to in the middle. */
  const number = `{if ${measures}}{measure_temperature:number}°{else}{target_temperature:number}°{end}`;
  const large = `<dial of="target_temperature" size="l">
        <stack gap="none" align="center">
          <text size="l">${number}</text>
          <text size="s">{if ${measures}}${now}{else}${goal}{end}</text>
        </stack>
      </dial>`;
  const toward = (size: 's' | 'm'): string => `<text size="${size}" when="not unavailable">${to} {target_temperature:number}°</text>`;
  // on a phone a single tile is that much higher than its row and no more; the knob is mostly at the top, where a second line in the middle would be
  return `  <face size="small">
    <stack gap="s">
      <name/>
      <row gap="s" align="center" wrap="true">
        <dial of="target_temperature" size="s">
          <text size="s">${number}</text>
        </dial>
        <stack gap="none">
          ${toward('s')}
${doing(t, '          ', true)}
        </stack>
      </row>
    </stack>
  </face>
  <face size="wide">
    <row gap="m" align="center">
      ${large}
      <stack gap="s">
        <name/>
        ${toward('m')}
${doing(t, '        ')}
      </stack>
    </row>
  </face>`;
};

/** The values a pill is made of, in their order, with the icon the dashboard has for them where one can be chosen. */
const PILLS: readonly (readonly [string, string])[] = [
  ['measure_temperature', 'device_thermostat'], ['target_temperature', 'thermostat'], ['measure_humidity', 'humidity_percentage'], ['measure_co2', 'air'],
  ['measure_pm25', 'air'], ['measure_pressure', 'air'], ['measure_luminance', 'sunny'], ['measure_wind_strength', 'air'], ['measure_rain', 'rainy'],
  ['measure_power', 'bolt'], ['meter_power', 'electric_meter'], ['measure_battery', 'battery_5_bar'],
];
const chips: Write = () => `  <face size="small wide">
    <stack gap="m">
      <row gap="s" align="center"><icon size="s" colour="primary"/><name/></row>
      <row gap="s" wrap="true">
${PILLS.map(([name, icon]) => `        <chip icon="${icon}">{${name}}</chip>`).join('\n')}
      </row>
    </stack>
  </face>`;

const photoBar: Write = (t, photo) => {
  // a photo gets half of the tile, an icon no more than it needs
  const [around, end] = photo ? ['<grid gap="m" columns="2">', '</grid>'] : ['<row gap="m">', '</row>'];
  const face = (size: 'small' | 'wide', ratio: string): string => `  <face size="${size}">
    ${around}
      ${photo ? `<image fit="cover" ratio="${ratio}" src="${photo}"/>` : '<icon size="xl"/>'}
      <stack gap="${size === 'small' ? 'none' : 's'}">
        <name/>
        <value size="l" unit="small"/>
        <value of="measure_power" size="l" unit="small"/>
        <bar/>
        <text size="s">{if measure_distance}{measure_distance}{elif measure_distance.range}{measure_distance.range}{end}</text>
        <text size="s">{if evcharger_charging_state = "plugged_out"}${t('templateStart.word.unplugged')}{elif evcharger_charging_state}${t('templateStart.word.plugged')}{end}</text>
      </stack>
    ${end}
  </face>`;
  return `${face('small', '4:3')}\n${face('wide', '16:9')}`;
};

const plain: Write = () => `  <face size="small">
    <stack gap="s">
      <name size="l"/>
      <value size="l" unit="small"/>
    </stack>
  </face>
  <face size="wide">
    <stack gap="s">
      <name size="l"/>
      <value size="xl" unit="small"/>
    </stack>
  </face>`;

const ALL: readonly Starter[] = [
  { id: 'tpl-start-dimmer', name: 'templateStart.dimmer', kinds: ['light'], write: dimmer },
  { id: 'tpl-start-chart', name: 'templateStart.chart', kinds: ['sensor'], write: chart },
  { id: 'tpl-start-ring', name: 'templateStart.ring', kinds: ['climate'], write: ring },
  { id: 'tpl-start-chips', name: 'templateStart.chips', kinds: ['multi', 'climate'], write: chips },
  { id: 'tpl-start-photo', name: 'templateStart.photo', kinds: ['car', 'charger', 'tank'], write: photoBar },
  { id: 'tpl-start-plain', name: 'templateStart.plain', kinds: ['any'], write: plain },
];

/** What there is to start from, in the order it is offered. */
export const STARTERS: readonly { id: string; name: MessageKey; kinds: readonly ForKind[] }[] = ALL.map(({ id, name, kinds }) => ({ id, name, kinds }));

/** The text of one of them in a language; `photo` is one of the house, as "asset:auto". Null when there is none with this id. */
export function starterText(id: string, t: Translate, photo?: string): string | null {
  const starter = ALL.find((one) => one.id === id);
  if (!starter) return null;
  const { name, kinds, write } = starter;
  return written(t(name), kinds, write(t, photo !== undefined && assetName(photo) !== null ? photo : null));
}
