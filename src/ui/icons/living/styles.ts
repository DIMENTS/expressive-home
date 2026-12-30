import { css } from 'lit';

/**
 * The motion of the icons that move, for the shadow root they are drawn in: each class of the drawings and no other. All
 * begin as they are drawn, a second and third of the same a little later, and what fades never goes away: wherever it is
 * stopped it is an icon. Only where a part is and how faint it is changes, so nothing is laid out again.
 */
export const livingStyles = css`
  .turn, .roll, .rays { transform-box: fill-box; transform-origin: center; }
  .drop, .flake, .spray, .flame, .gust, .note { transform-box: fill-box; }
  .turn { animation: var(--living-turn) linear infinite turn; animation-play-state: var(--own-play, running); }
  .roll { animation: var(--living-roll) linear infinite turn; animation-play-state: var(--own-play, running); }
  .rays { animation: var(--living-turn) linear infinite eighth; animation-play-state: var(--own-play, running); }
  .glow { animation: var(--living-pulse) var(--easing-pulse) infinite glow; animation-play-state: var(--own-play, running); }
  .flame { animation: var(--living-pulse) var(--easing-pulse) infinite flicker; animation-play-state: var(--own-play, running); }
  .spray { animation: var(--living-fall) linear infinite rise; animation-play-state: var(--own-play, running); }
  .drop { animation: var(--living-fall) linear infinite fall; animation-play-state: var(--own-play, running); }
  .flake { animation: calc(var(--living-fall) * 2) linear infinite drift; animation-play-state: var(--own-play, running); }
  .gust { animation: var(--living-turn) var(--easing-pulse) infinite blow; animation-play-state: var(--own-play, running); }
  .note { animation: var(--living-pulse) var(--easing-pulse) infinite bob; animation-play-state: var(--own-play, running); }
  .drop + .drop, .gust + .gust { animation-delay: calc(var(--living-fall) / 3); }
  .drop + .drop + .drop, .gust + .gust + .gust { animation-delay: calc(var(--living-fall) * 2 / 3); }
  .flake:nth-of-type(even) { animation-delay: var(--living-fall); }
  .note + .note { animation-delay: calc(var(--living-pulse) / 2); }
  @keyframes turn { to { transform: rotate(360deg); } }
  /* eight rays: an eighth of a turn and it looks as it did */
  @keyframes eighth { to { transform: rotate(45deg); } }
  @keyframes glow { 50% { opacity: var(--living-dim); } }
  @keyframes flicker { 30% { transform: translateY(-9%); } 60% { transform: none; opacity: var(--living-dim); } }
  /* down the way it is slanted, faint, and in again from above */
  @keyframes fall {
    45% { transform: translate(-35%, 35%); opacity: var(--living-dim); }
    46% { transform: translate(35%, -35%); opacity: var(--living-dim); }
  }
  @keyframes drift {
    45% { transform: translate(-30%, 60%); opacity: var(--living-dim); }
    46% { transform: translate(30%, -60%); opacity: var(--living-dim); }
  }
  @keyframes rise {
    45% { transform: translateY(-35%); opacity: var(--living-dim); }
    46% { transform: translateY(35%); opacity: var(--living-dim); }
  }
  @keyframes blow { 25% { transform: translateX(-6%); } 75% { transform: translateX(6%); } }
  @keyframes bob { 50% { transform: translateY(-10%); } }
  @media (prefers-reduced-motion: reduce) {
    .turn, .roll, .rays, .glow, .flame, .spray, .drop, .flake, .gust, .note { animation: none !important; }
  }
`;
