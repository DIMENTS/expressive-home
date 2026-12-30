import { parseValueText, type Condition, type ParseError, type Place, type UsedName, type ValueNode } from './parse';

const IF = '{if ';

/** A condition that stands by itself: read as the one of a choice, so that there is one reading of it. Its places count from `at`. */
export type ReadWhen = { ok: true; when: Condition; names: readonly UsedName[] } | { ok: false; error: ParseError };

export function readWhen(text: string, at = 0): ReadWhen {
  const moved = ({ from, to }: Place): Place => ({ from: at + Math.max(0, from - IF.length), to: at + Math.max(0, Math.min(text.length, to - IF.length)) });
  const placed = (condition: Condition): Condition => {
    switch (condition.op) {
      case 'and': case 'or': return { ...condition, of: condition.of.map(placed), at: moved(condition.at) };
      case 'not': return { ...condition, of: placed(condition.of), at: moved(condition.at) };
      default: return { ...condition, at: moved(condition.at) };
    }
  };
  // a brace would end the choice and begin something else
  const brace = text.search(/[{}]/);
  if (brace !== -1) return { ok: false, error: { code: 'condition', at: { from: at + brace, to: at + brace + 1 }, word: text[brace]! } };
  const parsed = parseValueText(`${IF}${text}}x{end}`);
  if (!parsed.ok) return { ok: false, error: { ...parsed.error, at: moved(parsed.error.at) } };
  // without a brace of its own it is that one choice and nothing else
  const [choice] = parsed.nodes as (ValueNode & { type: 'choice' })[];
  return { ok: true, when: placed(choice!.branches[0]!.when!), names: parsed.names.map((used) => ({ ...used, at: moved(used.at) })) };
}
