import type { Capability, CapabilityValue } from '../homey/types';
import { inPercent } from '../i18n/format';
import { formatted } from './format';
import type { Comparison, Condition, Parsed, ValueNode } from './parse';
import type { ScopeValue, ValueScope } from './scope';
import { VALUE_TEXT_LIMITS } from './types';

const { steps: MAX_STEPS, output: MAX_OUTPUT } = VALUE_TEXT_LIMITS;

/** What was done and written so far. Every piece of the text and every part of a condition is one step. */
interface Work { steps: number; text: string }

const OFF = 'off';
/** A state that is off and a text without a letter count as no. */
const says = (text: string): boolean => text.trim() !== '' && text !== OFF;

/** A percentage of a range of 0 to 1, without the noise of a hundred times a fraction. */
const percent = (value: number): number => Number((value * 100).toPrecision(12));

/** The value of a capability as a condition compares it: in the unit of the hub, a range of 0 to 1 in percent. Null when it is not known. */
function known(cap: Capability): CapabilityValue {
  const { value } = cap;
  if (typeof value === 'number') return !Number.isFinite(value) ? null : inPercent(cap) ? percent(value) : value;
  // text where a number belongs is a broken value
  return typeof value === 'string' && cap.type === 'number' ? null : value;
}

/** What a condition compares a value by, or null when it is not known. */
export function valueOf(value: ScopeValue): CapabilityValue {
  switch (value.kind) {
    case 'cap': return known(value.cap);
    case 'number': return Number.isFinite(value.value) ? value.value : null;
    case 'words': return value.text;
    case 'truth': return value.value;
    case 'empty': return '';
    case 'unknown': case 'missing': return null;
  }
}

/** Whether a name alone counts as true: on, open, not zero, or whatever its place says of it. Null when that is not known. */
export function isTrue(value: ScopeValue): boolean | null {
  if ('is' in value && value.is !== undefined) return value.is;
  const now = valueOf(value);
  return typeof now === 'string' ? says(now) : typeof now === 'number' ? now !== 0 : now ?? null;
}

/** Whether a value is one of a few states that the hub has a word for. */
export const isChoice = (value: ScopeValue): boolean => value.kind === 'cap' && (value.cap.type === 'enum' || value.cap.options.length > 0);

/** Compares a value with what the condition says; two that are not of the same kind say nothing about each other. */
function compared(value: ScopeValue, op: Comparison, to: number | string | boolean): boolean | null {
  // what is said in words can be asked for by those words too
  const found = typeof to === 'string' && value.kind === 'number' && value.said !== undefined ? value.said : valueOf(value);
  // the states of a choice are words, also when the hub gives them as numbers
  const now = typeof to === 'string' && typeof found === 'number' && isChoice(value) ? String(found) : found;
  if (now === null || now === undefined || typeof now !== typeof to) return null;
  switch (op) {
    case '=': return now === to;
    case '!=': return now !== to;
    default: {
      if (typeof now !== 'number' || typeof to !== 'number') return null;
      return op === '<' ? now < to : op === '<=' ? now <= to : op === '>' ? now > to : now >= to;
    }
  }
}

/** What a name says in a condition; a place that fails knows nothing. */
function ask(name: string, scope: ValueScope, about: (value: ScopeValue) => boolean | null): boolean | null {
  try {
    return about(scope.read(name));
  } catch {
    return null;
  }
}

function truth(condition: Condition, scope: ValueScope, work: Work): boolean | null {
  work.steps += 1;
  if (work.steps > MAX_STEPS) return null;
  switch (condition.op) {
    case 'is': return ask(condition.name, scope, isTrue);
    case 'not': {
      const of = truth(condition.of, scope, work);
      return of === null ? null : !of;
    }
    case 'and': case 'or': {
      // one part that is false settles `and`, one that is true settles `or`, whatever is unknown besides it
      const settles = condition.op === 'or';
      let said: boolean | null = !settles;
      for (const part of condition.of) {
        const of = truth(part, scope, work);
        if (of === settles) return settles;
        if (of === null) said = null;
      }
      return said;
    }
    default: { const { op, to } = condition; return ask(condition.name, scope, (value) => compared(value, op, to)); }
  }
}

/** Whether a condition holds, or null when that is not known. Turned around, what is not known stays unknown. */
export const truthOf = (condition: Condition, scope: ValueScope): boolean | null => truth(condition, scope, { steps: 0, text: '' });

function written({ name, formats }: ValueNode & { type: 'value' }, scope: ValueScope): string {
  try {
    return formatted(scope.read(name), formats, scope.t, scope.now);
  } catch {
    return scope.t('value.none');
  }
}

function write(nodes: readonly ValueNode[], scope: ValueScope, work: Work): void {
  for (const node of nodes) {
    work.steps += 1;
    // a sign can be two long in a string, never more
    if (work.steps > MAX_STEPS || work.text.length >= 2 * MAX_OUTPUT) return;
    if (node.type === 'text') work.text += node.text;
    else if (node.type === 'value') work.text += written(node, scope);
    else {
      // an unknown condition is not one that holds: it takes the next, or what is left
      const branch = node.branches.find(({ when }) => when === null || truth(when, scope, work) === true);
      if (work.steps <= MAX_STEPS && branch) write(branch.then, scope, work);
    }
  }
}

/**
 * A text with its values in it. Never throws: what is not known or not there is a dash, and so is all that is left
 * after too many steps.
 */
export function fillText(parsed: Parsed & { ok: true }, scope: ValueScope): string {
  const work: Work = { steps: 0, text: '' };
  write(parsed.nodes, scope, work);
  const text = work.steps > MAX_STEPS ? work.text + scope.t('value.none') : work.text;
  return text.length > MAX_OUTPUT ? [...text].slice(0, MAX_OUTPUT).join('') : text;
}
