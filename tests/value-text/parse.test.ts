import { describe, expect, test } from 'vitest';
import { parseValueText, tagsOf, type Condition, type ParseError, type ParseErrorCode, type ValueNode } from '../../src/value-text/parse';
import { busyTime } from '../helpers/busy-for';

const read = (text: string) => {
  const parsed = parseValueText(text);
  if (!parsed.ok) throw new Error(`${text}: ${parsed.error.code}`);
  return parsed;
};
const wrong = (text: string): ParseError => {
  const parsed = parseValueText(text);
  if (parsed.ok) throw new Error(`${text} can be read`);
  return parsed.error;
};
/** The condition of the first choice of a text that is only that choice. */
const when = (condition: string): Condition => {
  const node = read(`{if ${condition}}x{end}`).nodes[0]!;
  if (node.type !== 'choice') throw new Error('no choice');
  return node.branches[0]!.when!;
};

/** The same tree without the places. */
type Bare = unknown;
const bareWhen = (condition: Condition): Bare => {
  switch (condition.op) {
    case 'and': case 'or': return [condition.op, ...condition.of.map(bareWhen)];
    case 'not': return ['not', bareWhen(condition.of)];
    case 'is': return condition.name;
    default: return [condition.name, condition.op, condition.to];
  }
};
const bare = (nodes: readonly ValueNode[]): Bare => nodes.map((node) => {
  switch (node.type) {
    case 'text': return node.text;
    case 'value': return { value: node.name, ...(node.formats.length > 0 ? { formats: node.formats } : {}) };
    case 'choice': return { choice: node.branches.map((branch) => [branch.when && bareWhen(branch.when), bare(branch.then)]) };
  }
});

describe('what can be written', () => {
  test.each<[string, Bare]>([
    ['{greeting}. Buiten {buiten:number}°, accu {accu}', [{ value: 'greeting' }, '. Buiten ', { value: 'buiten', formats: ['number'] }, '°, accu ', { value: 'accu' }]],
    ['Licht: {on} van {count} aan', ['Licht: ', { value: 'on' }, ' van ', { value: 'count' }, ' aan']],
    ['{if active}{dim}{else}was {dim}{end}', [{ choice: [['active', [{ value: 'dim' }]], [null, ['was ', { value: 'dim' }]]] }]],
    ['{if measure_temperature >= 25}Warm{elif measure_temperature < 5}Koud{else}{measure_temperature}{end}', [{ choice: [
      [['measure_temperature', '>=', 25], ['Warm']], [['measure_temperature', '<', 5], ['Koud']], [null, [{ value: 'measure_temperature' }]],
    ] }]],
    ['{if hour < 12}Goedemorgen{else}Hallo{end}, {name}', [{ choice: [[['hour', '<', 12], ['Goedemorgen']], [null, ['Hallo']]] }, ', ', { value: 'name' }]],
    ['Veranderd: {onoff:age} geleden', ['Veranderd: ', { value: 'onoff', formats: ['age'] }, ' geleden']],
    ['{{dit}} blijft staan', ['{dit} blijft staan']],
  ])('%s', (text, nodes) => {
    expect(bare(read(text).nodes)).toEqual(nodes);
  });

  test('a text without values is known as it will be shown, and one with values has no such text', () => {
    expect([read('{{dit}} blijft staan').plain, read('Woonkamer').plain, read('').plain, read('{{{{').plain]).toEqual(['{dit} blijft staan', 'Woonkamer', '', '{{']);
    expect([read('Buiten {buiten}').plain, read('{if net > 0}Zon{end}').plain]).toEqual([null, null]);
    expect(read('').nodes).toEqual([]);
  });

  test('a brace typed twice next to a value', () => {
    expect(bare(read('{{{accu}}}').nodes)).toEqual(['{', { value: 'accu' }, '}']);
  });

  test('spaces inside the braces make no difference', () => {
    expect(bare(read('{ if  dim > 50 }Vol{ else }{ dim : 1 : number }{ end }').nodes)).toEqual([{ choice: [[['dim', '>', 50], ['Vol']], [null, [{ value: 'dim', formats: ['1', 'number'] }]]] }]);
    expect(bare(read('{if(dim>50)}Vol{end}').nodes)).toEqual([{ choice: [[['dim', '>', 50], ['Vol']]] }]);
  });

  test('a choice in a choice, up to four deep', () => {
    expect(bare(read('{if a}{if b}{if c}{if d}x{end}{end}{end}{end}!').nodes)).toEqual([{ choice: [['a', [{ choice: [['b', [{ choice: [['c', [{ choice: [['d', ['x']]] }]]] }]]] }]]] }, '!']);
    expect(bare(read('{if a}1{end}{if b}2{end}').nodes)).toEqual([{ choice: [['a', ['1']]] }, { choice: [['b', ['2']]] }]);
  });

  test('a name can hold what the hub puts in one, and a word that begins like a choice is a name', () => {
    expect(bare(read('{measure_power.l1:0} {onoff.door-1} {buiten.measure_humidity} {ending} {end_time} {iffy}').nodes)).toEqual([
      { value: 'measure_power.l1', formats: ['0'] }, ' ', { value: 'onoff.door-1' }, ' ', { value: 'buiten.measure_humidity' }, ' ', { value: 'ending' }, ' ', { value: 'end_time' }, ' ', { value: 'iffy' },
    ]);
    // what is no name can be read: it is for whoever looks up the name to say that it is not there
    expect(bare(read('{Buiten temp}').nodes)).toEqual([{ value: 'Buiten temp' }]);
  });
});

describe('conditions', () => {
  test.each<[string, Bare]>([
    ['dim > 22,5', ['dim', '>', 22.5]], ['dim <= 22.5', ['dim', '<=', 22.5]], ['net < -300', ['net', '<', -300]], ['net < −300', ['net', '<', -300]],
    ['thermostat_mode = "heat"', ['thermostat_mode', '=', 'heat']], ['thermostat_mode != “heat”', ['thermostat_mode', '!=', 'heat']], ['name = "not (this)"', ['name', '=', 'not (this)']],
    ['onoff = true', ['onoff', '=', true]], ['onoff != false', ['onoff', '!=', false]], ['weekday=1', ['weekday', '=', 1]],
    ['buiten.measure_temperature > 25', ['buiten.measure_temperature', '>', 25]],
    ['a and b and c', ['and', 'a', 'b', 'c']],
    // `and` holds together more tightly than `or`
    ['a or b and c', ['or', 'a', ['and', 'b', 'c']]], ['a and b or c', ['or', ['and', 'a', 'b'], 'c']], ['(a or b) and c', ['and', ['or', 'a', 'b'], 'c']],
    ['not a', ['not', 'a']], ['not a and b', ['and', ['not', 'a'], 'b']], ['not dim > 50', ['not', ['dim', '>', 50]]], ['not (measure_temperature > 25)', ['not', ['measure_temperature', '>', 25]]],
    ['not not a', ['not', ['not', 'a']]], ['((((a))))', 'a'], ['notes', 'notes'],
  ])('%s', (condition, tree) => {
    expect(bareWhen(when(condition))).toEqual(tree);
  });

  test('up to twenty parts in one condition', () => {
    const of = (parts: number) => Array.from({ length: parts }, (_, i) => `a${i}`).join(' or ');
    expect(when(of(20))).toMatchObject({ op: 'or', of: { length: 20 } });
    expect(wrong(`{if ${of(21)}}x{end}`)).toMatchObject({ code: 'too-many-choices', max: 20 });
  });
});

describe('places in the text', () => {
  const at = (text: string, part: string, from = 0) => { const start = text.indexOf(part, from); return { from: start, to: start + part.length }; };

  test('of each part of a text', () => {
    const text = 'Nu {{x}} {accu:1}, {if net > 0}zon{end}';
    const [first, value, comma, choice] = read(text).nodes;
    expect([first!.at, value!.at, comma!.at, choice!.at]).toEqual([at(text, 'Nu {{x}} '), at(text, '{accu:1}'), at(text, ', '), at(text, '{if net > 0}zon{end}')]);
    expect(first).toMatchObject({ type: 'text', text: 'Nu {x} ' });
    if (choice!.type !== 'choice') throw new Error('no choice');
    expect(choice!.branches[0]!.when!.at).toEqual(at(text, 'net > 0'));
    expect(choice!.branches[0]!.then[0]!.at).toEqual(at(text, 'zon'));
  });

  test('of conditions that are joined', () => {
    const text = '{if not (a or b = "c") and d}x{end}';
    const node = read(text).nodes[0]!;
    if (node.type !== 'choice') throw new Error('no choice');
    const and = node.branches[0]!.when!;
    if (and.op !== 'and') throw new Error('no and');
    const not = and.of[0]!;
    if (not.op !== 'not') throw new Error('no not');
    expect([and.at.from, and.at.to]).toEqual([text.indexOf('not'), text.indexOf('}x')]);
    expect(not.of.at).toEqual(at(text, 'a or b = "c"'));
  });

  test('of every name, with where it is used', () => {
    const text = '{accu} {if accu > 20 and not buiten.name = "x"}{ buiten : 1 }{elif net}{end}';
    expect(read(text).names).toEqual([
      { name: 'accu', use: 'value', at: { from: 1, to: 5 } },
      { name: 'accu', use: 'condition', at: at(text, 'accu', 6) },
      { name: 'buiten.name', use: 'condition', at: at(text, 'buiten.name') },
      { name: 'buiten', use: 'value', at: at(text, 'buiten', text.indexOf('{ buiten')) },
      { name: 'net', use: 'condition', at: at(text, 'net') },
    ]);
  });
});

describe('what cannot be read, and where', () => {
  const repeat = (part: string, times: number) => part.repeat(times);

  test.each<[string, ParseErrorCode, [number, number], Partial<ParseError>?]>([
    ['Nu {accu', 'open', [3, 8]], ['{accu en {buiten}', 'open', [0, 9]], ['{', 'open', [0, 1]], ['{if a = "x', 'open', [0, 10]],
    ['Nu }', 'close', [3, 4]], ['{accu}}', 'close', [6, 7]],
    ['Nu {}', 'empty', [3, 5]], ['{ }', 'empty', [0, 3]], ['{:number}', 'empty', [0, 9]],
    ['Nu {if x}a', 'no-end', [3, 9]], ['{if a}{if b}x{end}', 'no-end', [0, 6]], ['{if a}x{else}y', 'no-end', [0, 6]],
    ['a{end}', 'stray', [1, 6], { word: '{end}' }], ['{else}', 'stray', [0, 6], { word: '{else}' }], ['{elif a}', 'stray', [0, 8], { word: '{elif}' }], ['{if a}x{end}{end}', 'stray', [12, 17], { word: '{end}' }],
    ['{if a}x{else}y{else}z{end}', 'after-else', [14, 20]], ['{if a}x{else}y{elif b}z{end}', 'after-else', [14, 22]],
    ['{if}x{end}', 'no-condition', [0, 4]], ['{ if }x{end}', 'no-condition', [0, 6]], ['{if a}x{elif}y{end}', 'no-condition', [7, 13]],
    ['{if a >}x{end}', 'condition', [6, 7], { word: '>' }], ['{if a and}x{end}', 'condition', [6, 9], { word: 'and' }], ['{if > 5}x{end}', 'condition', [4, 5], { word: '>' }], ['{if 5 < a}x{end}', 'condition', [4, 5], { word: '5' }],
    ['{if a b}x{end}', 'condition', [6, 7], { word: 'b' }], ['{if a == 5}x{end}', 'condition', [6, 8], { word: '==' }], ['{if a = heat}x{end}', 'condition', [8, 12], { word: 'heat' }], ['{if a = "heat}x{end}', 'condition', [8, 13], { word: '"heat' }],
    ['{if (a or b}x{end}', 'condition', [4, 5], { word: '(' }], ['{if a)}x{end}', 'condition', [5, 6], { word: ')' }], ['{if ()}x{end}', 'condition', [5, 6], { word: ')' }], ['{if true}x{end}', 'condition', [4, 8], { word: 'true' }], ['{if "a"}x{end}', 'condition', [4, 7], { word: 'a' }],
    ['{if a}x{else if b}y{end}', 'condition', [13, 15], { word: 'if' }], ['{if a}x{end if}', 'condition', [12, 14], { word: 'if' }],
    ['{if a > "heat"}x{end}', 'not-number', [8, 14]], ['{if a <= true}x{end}', 'not-number', [9, 13]], ['{if dim > 50%}x{end}', 'not-number', [10, 13]],
    ['{x:getal}', 'format', [2, 8], { word: ':getal' }], ['{x:number:Upper}', 'format', [9, 15], { word: ':Upper' }], ['{x:}', 'format', [2, 3], { word: ':' }], ['{x:4}', 'format', [2, 4], { word: ':4' }],
    ['{x:number:unit}', 'formats', [2, 14], { word: ':number', other: ':unit' }], ['{x:1:2:3}', 'formats', [2, 8], { word: ':1', other: ':2' }], ['{x:upper:upper}', 'formats', [2, 14], { word: ':upper', other: ':upper' }], ['{x:age:number}', 'formats', [2, 13], { word: ':age', other: ':number' }],
    [repeat('{a}', 41), 'too-many-values', [120, 123], { max: 40 }],
    [repeat('{if a}x{end}', 21), 'too-many-choices', [240, 246], { max: 20 }],
    ['{if a}{if b}{if c}{if d}{if e}x', 'too-deep', [24, 30], { max: 4 }],
    ['{if (((((a)))))}x{end}', 'too-deep', [8, 9], { max: 4 }], ['{if not not not not not a}x{end}', 'too-deep', [20, 23], { max: 4 }],
  ])('%s: %s', (text, code, [from, to], more = {}) => {
    expect(wrong(text)).toEqual({ code, at: { from, to }, ...more });
  });

  test('as many values and choices as can be', () => {
    expect(read(repeat('{a}', 40)).nodes).toHaveLength(40);
    expect(read(repeat('{if a}x{end}', 20)).nodes).toHaveLength(20);
  });
});

test('a thousand texts of anything never throw, and are read within a second', () => {
  const signs = [...'{}:"<>=!()., abc12'];
  // the same row each time, so that a failure comes back
  let seed = 7;
  const next = (below: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % below; };
  const texts = Array.from({ length: 1000 }, () => Array.from({ length: next(500) }, () => signs[next(signs.length)]).join(''));
  const began = busyTime();
  for (const text of texts) {
    const parsed = parseValueText(text);
    if (!parsed.ok) expect(parsed.error.at.from >= 0 && parsed.error.at.to > parsed.error.at.from && parsed.error.at.to <= text.length, text).toBe(true);
  }
  expect(busyTime() - began).toBeLessThan(1000);
});

test('short texts with choices of anything never throw either', () => {
  const pieces = ['{if ', '{elif ', '{else', '{end', '}', '}', '}', 'a', ' and ', ' or ', 'not ', '(', ')', '"', '>', '=', ' 5', ':', 'number', '{', ' '];
  let seed = 11;
  const next = (below: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % below; };
  let readable = 0;
  for (let i = 0; i < 3000; i += 1) if (parseValueText(Array.from({ length: next(12) }, () => pieces[next(pieces.length)]).join('')).ok) readable += 1;
  expect(readable).toBeGreaterThan(0);
});

test('a text is read once, as long as it is not two hundred texts ago', () => {
  const first = parseValueText('Buiten {buiten}');
  expect(parseValueText('Buiten {buiten}')).toBe(first);
  for (let i = 0; i < 200; i += 1) parseValueText(`Tekst ${i} {a}`);
  expect(parseValueText('Buiten {buiten}')).not.toBe(first);
  expect(parseValueText('Buiten {buiten}')).toEqual(first);
});

describe('the braces of a text', () => {
  const found = (text: string) => tagsOf(text).map(({ from, to, closed }) => [text.slice(from, to), closed]);
  test('are found in the same places as where they are read', () => {
    expect(found('Het is {time}, {{niet}} {if day}x{end}{day:upper}')).toEqual([['{time}', true], ['{if day}', true], ['{end}', true], ['{day:upper}', true]]);
    expect(found('Hallo')).toEqual([]);
  });
  test('are also found while the text cannot be read', () => {
    expect(found('} {a {b} } {c')).toEqual([['{a ', false], ['{b}', true], ['{c', false]]);
    expect(found('{')).toEqual([['{', false]]);
    expect(found('{{{x}}}')).toEqual([['{x}', true]]);
  });
});
