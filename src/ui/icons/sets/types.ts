import type { IconName } from '../icons';

export type { IconSet } from '../../../theme/picks';

/** The drawings of a set, under our own names: what stands inside an <svg> with this viewBox. An icon that is missing stays the one of Material. */
export interface SetDrawings {
  box: string;
  /** The first drawing of an icon is a line of a pen two wide with round ends, and not a solid shape. The second one always is solid. */
  line: boolean;
  /** The drawing, and one that is filled when the set has it. */
  icons: Readonly<Partial<Record<IconName, readonly [line: string, fill?: string]>>>;
}
