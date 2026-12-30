import { css } from 'lit';

/**
 * What lies behind an icon, cut to a drawing of the house instead of to a shape that can be written down. From one drawing to
 * another nothing moves. After the rules that give `.icon` its shape: it is as strong as those.
 */
export const iconCutStyles = css`
  :host([icon-cut]) .icon {
    clip-path: none; -webkit-mask: var(--_icon-cut) center / 100% 100% no-repeat; mask: var(--_icon-cut) center / 100% 100% no-repeat;
    transition: background-color var(--motion-effects), color var(--motion-effects);
  }
`;

/** Lets an element with those rules cut to the drawing at an address, or no longer. */
export function cutIcon(host: HTMLElement, address: string | null): void {
  if (address === null && !host.hasAttribute('icon-cut')) return;
  host.toggleAttribute('icon-cut', address !== null);
  if (address === null) host.style.removeProperty('--_icon-cut');
  else host.style.setProperty('--_icon-cut', `url("${address.replace(/["\\\n]/g, encodeURIComponent)}")`);
}
