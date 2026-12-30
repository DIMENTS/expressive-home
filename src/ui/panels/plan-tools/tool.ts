import type { TemplateResult, nothing } from 'lit';
import type { MessageKey, Translate } from '../../../i18n';
import type { Drawn, PlanPart, SpotsOf } from '../../../plan/draw';
import type { PlanFloor, PlanPoint, PlanView } from '../../../plan/types';

// A tool that draws something new on a floor plan. Each has a file of its own here and one line in the row of the editor, which
// gives it every place in units, whatever the plan is zoomed to and whichever way it lies, and stores what it makes.

export type DrawToolId = 'shape' | 'door' | 'item' | 'text';

/** Something of a tool that is as large on the screen however far the plan is zoomed in, with its middle there, in units. */
export interface ToolMark { at: PlanPoint; look: 'corner' | 'first' | 'cross' }

export interface PlanTool {
  /** What the bar says to do. */
  hint(host: ToolHost): MessageKey;
  /**
   * It is taken, or goes on with a floor that has nothing of it yet; `host` is what it has until `stop`. What was chosen is let go
   * of, unless `host.give` is there: then it draws for that. One tool is made for all of it until the plan is ready, and a new one after that.
   */
  begin(host: ToolHost): void;
  /** It is put away: what is not finished goes, and nothing of that is stored. It comes after `ToolHost.choose` too. */
  stop(): void;
  /**
   * A finger or the mouse, in units, that can be beside the floor. A mouse moves without being down as well. A press that the
   * browser or a second finger takes over, or that Escape ends, has no `up`.
   */
  down(at: PlanPoint, event: PointerEvent): void;
  move(at: PlanPoint, event: PointerEvent): void;
  up(at: PlanPoint, event: PointerEvent): void;
  /** The mouse or the finger is no longer over the plan. */
  leave?(): void;
  /**
   * A key while the focus is on the plan. `way`: where an arrow goes in units, as the plan is seen: 1, or 10 with Shift. True: it
   * was used, and the plan does nothing with it. Escape that is not used puts the tool away.
   */
  key(event: KeyboardEvent, way?: PlanPoint | null): boolean;
  /** There is something that is not finished yet: then going back asks `undo` for it, and not the layout. */
  busy?(): boolean;
  undo?(): void;
  /** What it draws over the plan, an `svg` in units; `class="outline"` is the line of what is not there yet, with ` line` a wide one. */
  render(): TemplateResult | typeof nothing;
  marks?(): readonly ToolMark[];
  /**
   * What there is to choose from, one element between the row of tools and the plan. A tool that has this takes the focus there
   * itself; `focus` of that element is asked for it again when the tool is taken while it is in the hand already.
   */
  offer?(): TemplateResult | typeof nothing;
}

/** Makes one for an editor. */
export type ToolMaker = () => PlanTool;

/** What a tool can do with the plan that it is on. */
export interface ToolHost {
  readonly t: Translate;
  /** The plan as it is stored, the places of every tile of the section, also of one whose device is gone, and the floor that is shown. */
  view(): PlanView;
  spots(): SpotsOf;
  floor(): PlanFloor;
  /** The middle of what is seen of the floor. */
  middle(): PlanPoint;
  /** So many units as a finger can be beside something and still touch it. */
  reach(): number;
  /** The last thing that was done was with the keyboard. */
  keys(): boolean;
  /** Where it jumps to from there, whole units on the floor, which the plan shows. With Alt in the event it stays. */
  snap(at: PlanPoint, event?: PointerEvent): PlanPoint;
  /** Says beside that place where it is, and brings it into sight when the keys went there, as `snap` does too; null: nothing. */
  show(at: PlanPoint | null): void;
  /**
   * Stores it, with everything that goes along, as one step back, or as one with those of the same `group` before it; `said` is
   * for a screen reader. False: it could not be, which the bar says, and nothing changed.
   */
  commit(drawn: Drawn, said?: string, group?: string): boolean;
  /** Puts the tool away and chooses that part, with the focus on it, or in the first `field` of its panel; null: chooses nothing. */
  choose(part: PlanPart | null, field?: boolean): void;
  /** Somebody asked for an outline of their own: it goes there, and is not stored. Then the tool is put away. */
  readonly give: ((points: readonly PlanPoint[]) => void) | null;
  say(text: string): void;
  /** Draws again what the tool shows. */
  redraw(): void;
}
