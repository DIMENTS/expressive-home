/** A template that uses faces for two sizes, a control with something in it, and texts with choices; written as it is kept. */
export const ROUND_DIMMER = `<template name="Ronde dimmer" for="light">
  <face size="wide">
    <row gap="m">
      <dial of="dim" size="l"><icon/></dial>
      <stack gap="none">
        <text size="xl">{if active}{dim}{else}Uit{end}</text>
        <name/>
        <text size="s">{if active}Aan{else}was {dim}{end}</text>
      </stack>
    </row>
  </face>
  <face size="small">
    <stack gap="s">
      <row gap="s"><dial of="dim" size="s"><icon size="s"/></dial><text size="l">{if active}{dim}{else}Uit{end}</text></row>
      <name/>
    </stack>
  </face>
</template>`;

/** Blocks in the face of a template that is right for the rest. */
export const inFace = (blocks: string, more: { for?: string; size?: string; before?: string } = {}): string =>
  `<template name="Proef" for="${more.for ?? 'any'}">${more.before ?? ''}<face size="${more.size ?? 'small'}">${blocks}</face></template>`;
