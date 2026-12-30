// The breakpoints of the design system. CSS cannot read variables inside @media and @container
// conditions, so these numbers enter the styles as interpolations; the fixed-values check skips conditions.

/** From this window width the dashboard has two columns (7 to 5). */
export const COLUMNS_MIN_PX = 1180;
/** From this inner section width the tile grid has four columns instead of two. */
export const TILE_GRID_WIDE_MIN_PX = 600;
/** Below this section width the hero's stats go under the number. */
export const HERO_STACK_MAX_PX = 560;
/** Below this window width the two halves of the connect card stack. */
export const CONNECT_STACK_MAX_PX = 880;
/** Below this window width the dashboard has the form of a phone. */
export const PHONE_MAX_PX = 600;
/** No phone has a screen whose shorter side is this long; a small smart display has. */
export const PHONE_SIDE_MAX_PX = 480;
/** On a phone the hero's stats stand in one row from this section width, two by two below it. */
export const HERO_STATS_ROW_PX = 300;
/** And when one of them is a word instead of a number, from this section width. */
export const HERO_WORDS_ROW_PX = 330;
/** And when a label has a long word, from this section width. */
export const HERO_LABELS_ROW_PX = 420;
/** And when its longest word is just too long for the narrowest phones. */
export const HERO_LABEL_ROW_PX = 352;
/** A button narrower than this says only what it does, not how. */
export const HOLD_TEXT_MIN_PX = 270;
/** In a narrower row of buttons there is no room for a slider beside them. */
export const CONTROL_SLIDER_MIN_PX = 224;
/** An hour of the weather needs this much room, with the gap beside it: in a narrower list the last hours stay away. */
export const WEATHER_HOUR_PX = 43;
/** From this window width a free-grid dashboard can show two columns. */
export const GRID_2_MIN_PX = 960;
/** From this window width a free-grid dashboard can show three columns. */
export const GRID_3_MIN_PX = 1180;
/** From this window width a free-grid dashboard can show four columns. */
export const GRID_4_MIN_PX = 1440;
/** Below this section width in a narrow grid column the hero's big number scales down. */
export const HERO_NARROW_MAX_PX = 360;
/** In the narrow columns of a dashboard with three or four of them a tile of one place, less than 180 wide, has less room than this beside its button for a menu. */
export const TILE_ROW_NARROW_PX = 120;
/** And a tile of two such places, with the gap between them. */
export const TILE_ROW_WIDE_NARROW_PX = 308;
/** And a tile of one place on the narrowest phones. */
export const TILE_ROW_PHONE_NARROW_PX = 90;
/** And from this much on a sensor of one place has its value beside its name. */
export const VALUE_BESIDE_MIN_PX = 180;
/** From this width a tile that is cut to a shape has room for its words beside its icon. */
export const TILE_SHAPE_ROW_PX = 190;
/** On a floor plan narrower than this the label of an alarm says only the alarm, without the name of its device. */
export const PLAN_NARROW_MAX_PX = 480;
