/** A part, a property, what is just allowed there and what is just not: for what turns, filters, cuts and reckons inside a free place. */
export type Bound = readonly [part: string, name: string, allowed: readonly string[], refused: readonly string[]];

export const PIXEL = 'url(data:image/png;base64,AAAA)';

/** A shape of so many points. */
export const polygon = (points: number): string => `polygon(${Array.from({ length: points }, (_, at) => `${at}px ${at % 2 === 0 ? 0 : 100}%`).join(',')})`;

/** A shape of 64 points whose text is exactly this long. */
export function polygonOf(size: number): string {
  const points = Array.from({ length: 64 }, () => '10.1px 10.1px');
  let left = size - `polygon(${points.join(',')})`.length;
  return `polygon(${points.map((point) => {
    const more = Math.min(left, 6);
    left -= more;
    return point.replace('.1px', `.1${'1'.repeat(more)}px`);
  }).join(',')})`;
}

const shadows = (count: number): string => Array.from({ length: count }, (_, at) => `drop-shadow(0 ${at}px 4px #123456)`).join(' ');
/** A gradient whose text is exactly this long: 84 colours, and a last place with as many decimals as it takes. */
const gradientOf = (size: number): string => `linear-gradient(${Array.from({ length: 83 }, () => '#123456 10.5%').join(',')},#123456 10.${'5'.repeat(size - 1191)}%)`;

/** What a filter may be, and what it may not for another reason than its colours. */
const FILTER: readonly [readonly string[], readonly string[]] = [
  ['none', 'blur(0)', 'blur(40px)', 'blur(2.5em)', 'blur(calc(20px + 20px))', 'blur(min(40px, 1em))', 'brightness(.5)', 'brightness(1.5)', 'brightness(50%)', 'brightness(150%)', 'contrast(.5)', 'contrast(1.5)', 'contrast(150%)',
    'saturate(0)', 'saturate(1)', 'saturate(100%)', 'grayscale(0)', 'grayscale(1)', 'grayscale(100%)', 'drop-shadow(0 2px 4px #123456)', 'drop-shadow(16px -16px 64px var(--c-primary))', 'drop-shadow(rgb(0 0 0 / 40%) 0 2px)',
    'blur(4px) brightness(1.2) contrast(1.1) saturate(.5) grayscale(.2) drop-shadow(0 1px #123456)', shadows(4)],
  ['blur(41px)', 'blur(2.6em)', 'blur(-1px)', 'blur(10%)', 'blur(10cqw)', 'blur()', 'blur(4px 4px)', 'blur(calc(20px + 21px))', 'blur(calc(40px * 2))', 'brightness(.49)', 'brightness(1.51)', 'brightness(49%)', 'brightness(151%)', 'contrast(.49)', 'contrast(1.51)', 'contrast(151%)',
    'saturate(-.1)', 'grayscale(1.1)', 'grayscale(-1)', 'grayscale(101%)', 'opacity(.5)', 'url(#x)', 'url("a.svg#x")', 'drop-shadow(17px 0 #123456)', 'drop-shadow(0 -17px #123456)', 'drop-shadow(0 0 65px #123456)', 'drop-shadow(0 0 4px 4px #123456)',
    'drop-shadow(inset 0 0 #123456)', 'drop-shadow(none)', 'drop-shadow()', 'drop-shadow(0 0 #111111, 0 0 #222222)', 'drop-shadow(0 0 var(--tile-alert-bg))',
    // each of them once: twice as bright, twice, is past every bound
    'brightness(1.5) brightness(1.5)', 'contrast(1.5) contrast(1.5)', 'blur(40px) blur(40px)', shadows(5), 'blur(4px), blur(4px)', 'none blur(1px)', 'blur 4px', 'nope(1)'],
];

export const BOUNDS: readonly Bound[] = [
  // ----- turning and scaling -----
  ['tile-icon', 'transform',
    ['none', 'translate(10px)', 'translate(-200%, 2000px)', 'translateX(50%)', 'translateY(-2000px)', 'translateZ(40px)', 'translate3d(0, 0, 10px)', 'translate(calc(50% - 8px), 10cqh)',
      'rotate(360deg)', 'rotate(-360deg)', 'rotate(1turn)', 'rotate(400grad)', 'rotate(6.28rad)', 'rotate(0)', 'rotateX(45deg)', 'rotateY(180deg)', 'rotateZ(.5turn)',
      'scale(4)', 'scale(-4)', 'scale(1, 4)', 'scale(0)', 'scaleX(-1)', 'scaleY(4)', 'scaleZ(2)', 'scale3d(1, 1, 4)', 'scale(2) scale(2)', 'scale(4) scale(.5) scale(2)',
      'skew(45deg)', 'skew(-45deg, 45deg)', 'skewX(45deg)', 'skewY(-45deg)', 'skewX(30deg) skewX(15deg)', 'translate(10px, 10px) rotate(-3deg) scale(1.2)'],
    ['matrix(1, 0, 0, 1, 0, 0)', 'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)', 'scale(4.1)', 'scale(5)', 'scale(-4.1)', 'scale(1, 5)', 'scaleX(5)', 'scale(2) scale(2.1)', 'scale(4) scale(1, 1.1)', 'scale(50%)', 'scale()', 'scale(1, 1, 1)',
      'skew(46deg)', 'skew(60deg)', 'skew(45deg, 46deg)', 'skewY(-46deg)', 'skew(30deg) skewX(16deg)', 'rotate(361deg)', 'rotate(-361deg)', 'rotate(1.1turn)', 'rotate(6.3rad)', 'rotate(10px)', 'rotate(1)', 'rotate3d(1, 1, 1, 45deg)',
      'translate(201%)', 'translate(2001px)', 'translateZ(10%)', 'translate()', 'translate(1px, 2px, 3px)', 'translate(10px 10px)', 'perspective(10px)', 'none none', 'none rotate(1deg)', 'rotate(1deg), scale(1)', 'rotate(1deg) 4px', 'spin']],
  ['tile-icon', 'translate', ['none', '10px', '-200% 2000px', '1px 2px 3px', '50cqw', 'calc(50% - 8px) 0'], ['201%', '2001px', '1px 2px 3px 4px', '1px, 2px', '1px 2px 3%', 'red']],
  ['tile-icon', 'rotate', ['none', '360deg', '-1turn', '0', 'x 45deg', '45deg y', 'z -360deg'], ['361deg', '-1.1turn', '45', '1 1 1 45deg', 'x', 'x y 1deg', '45deg 45deg', 'none 1deg']],
  ['tile-icon', 'scale', ['none', '4', '-4', '1 4', '1 1 4', '0', '.5'], ['4.1', '-4.1', '5', '1 5', '1 1 1 1', '50%', '1px', '1, 1']],
  ['tile-icon', 'transform-origin', ['center', 'left top', '50% 50%', '200% -200%', '10px 20px 30px', '50cqw 50cqh'], ['201%', '2001px', 'middle']],
  ['tile-icon', 'perspective', ['none', '1px', '2000px', '50em'], ['0', '.5px', '2001px', '50%', '50cqw']],
  ['tile-icon', 'backface-visibility', ['visible', 'hidden'], ['none']],
  // ----- filters -----
  ['tile-icon', 'filter', ...FILTER], ['tile-backdrop', 'backdrop-filter', ...FILTER],
  ['tile-icon', 'isolation', ['auto', 'isolate'], ['none']],
  ['tile-icon', 'mix-blend-mode', ['normal'], ['nope']],
  // ----- cutting -----
  ['tile-icon', 'clip-path',
    ['none', 'circle()', 'circle(50%)', 'circle(200%)', 'circle(2000px)', 'circle(40% at 50% 50%)', 'circle(closest-side at left top)', 'circle(calc(50% - 4px))', 'circle(50cqw at 0 0)', 'ellipse()', 'ellipse(50% 40%)', 'ellipse(10px 20px at center)', 'ellipse(farthest-side closest-side)',
      'inset(10px)', 'inset(5% 10% 15% 20%)', 'inset(0 round 12px)', 'inset(5% round 10px 20px / 5px)', polygon(3), polygon(64), 'polygon(evenodd, 0 0, 100% 0, 50% 100%)', 'polygon(0 0, calc(100% - 12px) 0, 100% 100%)', polygonOf(1200),
      'var(--shape-circle)', 'var(--shape-cookie)', 'var(--shape-clover)', 'var(--shape-flower)'],
    [polygon(65), polygonOf(1201), polygon(2), 'polygon(0 0, 1px, 2px 2px)', 'polygon(0 0 0, 1px 1px, 2px 2px)', 'polygon()', 'polygon(201% 0, 1px 1px, 2px 2px)', 'circle(201%)', 'circle(2001px)', 'circle(1px 2px)', 'circle(at)', 'circle(1px at)', 'circle(1px at 0 0 at 0 0)', 'circle(1px at 1px 2px 3px 4px 5px)', 'ellipse(1px)', 'ellipse(1px 2px 3px)',
      'inset()', 'inset(1px 2px 3px 4px 5px)', 'inset(0 round)', 'inset(0 round 1px / 2px / 3px)', 'inset(201%)', 'path("M0 0")', 'url(#x)', 'url("a.svg#x")', 'var(--shape-xl)', 'var(--shape-full)', 'var(--shape-nope)', 'var(--tile-radius)', 'circle(50%) circle(50%)', 'var(--shape-circle) border-box', 'none none']],
  ['tile-state', 'mask-image',
    ['none', 'linear-gradient(#123456, transparent)', 'radial-gradient(circle at 50% 50%, black 60%, transparent 61%)', PIXEL, `${PIXEL}, linear-gradient(#123456, transparent)`, `url(data:image/png;base64,${'A'.repeat(32_000)})`, gradientOf(1200)],
    ['url(https://example.com/a.png)', 'url("asset:../leaf")', 'url(#x)', `url(data:image/png;base64,${'A'.repeat(32_768)})`, gradientOf(1201), 'var(--shape-cookie)', 'circle(50%)', 'linear-gradient(url(x), black)', 'red']],
  ['tile-icon', 'mask-size', ['auto', 'cover', 'contain', '50% 20px', '2000px', '400%', '50cqw', '10px, 20px'], ['2001px', '401%', '-1px', 'big']],
  ['tile-icon', 'mask-position', ['center', 'left 10px top 5%', '200%', '-200%', '-2000px 0'], ['201%', '-2001px', 'middle']],
  ['tile-icon', 'mask-repeat', ['no-repeat', 'repeat-x', 'space round', 'no-repeat, repeat'], ['nope']],
  // ----- reckoning -----
  ['tile-icon', 'width',
    ['calc(100% - 48px)', 'calc(50% + 2em)', 'calc((100% - 16px) / 2)', 'calc(100% / 3)', 'calc(2 * 50%)', 'calc(400% - 2000px)', 'min(100%, 200px)', 'max(50%, 10em)', 'clamp(40px, 50cqw, 400%)',
      // two deep and no deeper
      'calc(min(100%, 200px) - 8px)', 'min(1px, max(2px, 3px))', 'calc((1px + 2px) * 2)',
      '50cqw', '400cqw', '100cqh', '400cqi', '1cqb', 'var(--space-16)', 'calc(100% - var(--space-16))', 'calc(var(--space-16) * 2)', 'min(var(--space-16), var(--space-32), 1em)'],
    ['calc(401% - 1px)', 'calc(100% - 2001px)', 'calc(3 * 200%)', 'calc(300% + 200%)', 'calc(1500px + 1500px)', 'calc(100% + 1500px + 1500px)', 'min(100%, 2001px)', '401cqw', '-1cqw', 'calc(401cqw - 1px)', 'min(1px, max(2px, min(3px, 4px)))', 'calc(((1px + 2px)) * 2)', 'calc(1px + (2px + (3px + 4px)))',
      // a value on its own is no sum
      'calc(1px)', 'calc(100%)', 'min(1px)', 'max()', 'calc((1px))', 'calc(100% -8px)', 'calc(100%-8px)', 'calc(100% - 8)', 'calc(8 * 2)', 'calc(10px * 10px)', 'calc(100px / 10px)', 'calc(100px / 0)', 'calc(100px / (1 - 1))', 'calc(100% -)', 'calc(+ 100%)', 'calc(1px + 1vw)', 'calc(1px + 1fr)', 'calc(1px + 1deg)',
      'clamp(1px, 2px)', 'clamp(1px, 2px, 3px, 4px)', 'max(0, 100%)', 'min(1px, 2)', 'calc(1px, 2px)', 'calc(100% - env(x))', 'calc(1px + attr(x))', 'calc(1e300px * 1e300)', 'round(1px, 2px)',
      'var(--nope)', 'var(--c-primary)', 'var(--tile-alert-bg)', 'var(--target-min)', 'var(--page-max-width)', 'var(--space-16, 4px)', 'var(--weight-strong)', 'calc(100% - var(--page-max-width))', 'calc(100% - var(--nope))']],
  ['tile-icon', 'margin', ['calc(-200% + 8px)', '-200cqw', '200cqh', 'calc(-1 * var(--space-16))'], ['calc(-201% + 8px)', '-201cqw', '201cqh']],
  ['tile-icon', 'flex-basis', ['calc(50% - 8px)', '50cqw'], ['calc(401% - 8px)']],
  ['tile-inside', 'grid-template-columns', ['calc(50% - 8px) 1fr', 'minmax(calc(10cqw + 8px), 1fr)', '20cqw auto', 'repeat(2, calc(50% - 4px))', 'fit-content(calc(50% - 8px))', 'var(--space-40) 1fr'], ['calc(1fr - 8px)', 'calc(401% - 1px) 1fr', '401cqw', 'minmax(1px, calc(1px))']],
  ['tile-value', 'line-height', ['calc(1em + 4px)', 'calc(100% + 2px)'], ['calc(1.5 * 2)', 'calc(601% + 1px)']],
  // a letter: from half to six times that of its part, whatever it is made of; the share of the box is measured from the box
  ['tile-value', 'font-size', ['30cqh', '100cqw', 'clamp(.5em, 10cqh, 6em)', 'calc(1em + .5em)', 'calc(3em * 2)', 'max(1em, 200%)'], ['101cqw', 'calc(.2em + .2em)', 'calc(1em + 4px)', 'calc(3em + 3.1em)', 'calc(4em + 201%)', 'var(--type-value-size)']],
  // and the name and the state never smaller than can be read, also not when the box is small
  ...['tile-name', 'tile-state'].map((part): Bound => [part, 'font-size', ['clamp(.75em, 4cqi, 2em)', 'max(.75em, 5cqw)', 'max(5cqw, 75%)', 'calc(.75em + 1cqw)', 'calc(1em * .75)', 'min(1em, 2em)'],
    ['4cqi', 'clamp(.74em, 4cqi, 2em)', 'min(1em, 5cqw)', 'max(.7em, 5cqw)', 'calc(1em - .3em)', 'calc(1em - 1cqw)', 'calc(1em * .7)', 'calc(6em + 1em)']]),
  // space and corners may follow the box as well
  ['tile-text', 'padding', ['4cqw', '50cqw', 'calc(1em + 4px)', 'var(--space-16)', 'max(4px, 2cqi) 8px'], ['51cqw', 'calc(60px + 5px)', '-1cqw', '5%', '65px']],
  ['tile-text', 'gap', ['2cqh', 'calc(8px + 1cqw)'], ['calc(64px + 1px)', '51cqh']],
  ['tile-backdrop', 'border-radius', ['50cqh', 'calc(50% - 2px)', 'var(--tile-radius)'], ['calc(51% - 2px)', '51cqh']],
];
