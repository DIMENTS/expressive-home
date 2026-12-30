import { nothing, type LitElement, type TemplateResult } from 'lit';
import type { DeviceTileSpec, FlowTileSpec } from '../../dashboard/types';
import type { Device } from '../../homey/types';
import { WIDGET_USE } from '../../templates/ids';
import type { TemplateKind } from '../../templates/types';
import type { Translate } from '../../i18n/index';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import type { TileView } from '../model/tile-view';
import type { WidgetDrawing } from './widget-drawing';

/** What a tile knows of itself when it is drawn; one that starts a flow has no device. `cols` and `rows`: as it stands there now; `hidden`: nobody is to see what is on it. */
export interface DrawnFacts { ctx: UiContext; spec: DeviceTileSpec | FlowTileSpec; device: Device | undefined; view: TileView; cols: number; rows: number; wide: boolean; panel: boolean; hidden: boolean }

/**
 * What the dashboard says itself under what a widget draws. `said`: the real state, that the device does not answer or that
 * something is the matter with it, absent where there is none of that; `limit`: why a value is past its limit; `warn`: its
 * battery is almost empty. `controls`: what can be set, once more, for its size.
 */
export interface BarFacts {
  t: Translate; name: string;
  said?: { real: boolean; icon: IconName | null; text: string } | undefined;
  limit?: string | undefined; warn?: boolean; done?: { icon: IconName; text: string } | null; controls?: unknown;
}

type Drawing = typeof WidgetDrawing;
let drawing: Drawing | null = null;
let coming: Promise<void> | null = null;

/** Fetches all that it takes for a widget to draw a tile: nobody waits for that where none does. */
export function loadDrawing(): Promise<void> {
  coming ??= import('./widget-drawing').then((module) => { drawing = module.WidgetDrawing; }, () => { coming = null; });
  return coming;
}

/** Whether the tile, or the house for tiles of its kind, has a widget to draw it, and somebody hands out places for that. */
function asksOne({ ctx: { widgets }, spec: { kind, template } }: DrawnFacts): boolean {
  if (!widgets?.pool) return false;
  return template ? template.use !== false && template.use.startsWith(WIDGET_USE) : widgets.faces?.()[kind as TemplateKind] !== undefined;
}

/** The widget that draws a tile, for as far as the tile has to do with it; without one there is nothing of it. */
export class WidgetDrawn {
  private of: WidgetDrawing | null = null;

  constructor(private readonly host: LitElement) {}

  /** A widget is to draw the tile: its frame is there. */
  get wants(): boolean {
    return this.of?.wants === true;
  }

  /** The widget draws the tile now. */
  get draws(): boolean {
    return this.of?.draws === true;
  }

  /** Works out who draws the tile, before it is drawn. */
  prepare(facts: DrawnFacts): void {
    if (!this.of && asksOne(facts)) {
      if (drawing) this.of = new drawing(this.host);
      else void loadDrawing().then(() => { if (drawing) this.host.requestUpdate(); });
    }
    this.of?.prepare(facts);
  }

  /** The frame, as the first of all that is in the tile, in every drawing of it. */
  render(): TemplateResult | typeof nothing {
    return this.of?.render() ?? nothing;
  }

  /** What the dashboard says there itself, in a bar under what the widget draws. */
  renderBar(facts: BarFacts): TemplateResult | typeof nothing {
    return this.of?.renderBar(facts) ?? nothing;
  }

  /** Measures the tile as it is laid out from now on; anew after every drawing, for what is on it can have moved. */
  watch(): void {
    this.of?.watch();
  }

  stop(): void {
    this.of?.stop();
  }
}
