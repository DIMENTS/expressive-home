import { css, html, nothing, type CSSResultGroup, type PropertyValues } from 'lit';
import { applianceOf, applianceState } from '../../controls/appliance';
import { carOf, carState } from '../../controls/car';
import { chargerOf, chargerState } from '../../controls/charger';
import { cookingCommands, cookingOf, cookingState, ovenStep, type TargetSteps } from '../../controls/cooking';
import { fanOf, fanState } from '../../controls/fan';
import { number } from '../../controls/find';
import { fridgeOf, fridgeStep } from '../../controls/fridge';
import { humidityOf, humidityState, humidityStep, humidityValue } from '../../controls/humidity';
import { mowerCommands, mowerOf, mowerState } from '../../controls/mower';
import { vacuumCommands, vacuumOf, vacuumState } from '../../controls/vacuum';
import type { DeviceTileSpec, HouseKind } from '../../dashboard/types';
import type { Capability, Device } from '../../homey/types';
import type { MessageKey } from '../../i18n/index';
import { degrees } from '../model/tile-view';
import { formatKwh } from '../../widgets/energy';
import { carLock, guardCommands } from '../model/guard-view';
import { applianceCommand, chargerCommand, cookingOnCommand, mowerGoCommand } from '../model/held-view';
import { controlButton, controlButtonIf } from './control-styles';
import { ControlTileElement } from './control-tile';
import { heldButton, meter, meterStyles, sendSafe } from './held';
import '../parts/stepper';

type HouseSpec = Extract<DeviceTileSpec, { kind: HouseKind }>;

/** A tile with a bar: how far it is reaches the styles as --_level through the CSSOM. */
abstract class MeterTileElement extends ControlTileElement<HouseSpec> {
  static override styles: CSSResultGroup = [ControlTileElement.styles, meterStyles, css`
    .controls .session { flex: none; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--_state); white-space: nowrap; }
    :host([density="compact"]) .controls .meter { display: none; }
  `];

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    this.style.setProperty('--_level', String(this.view.level ?? 0));
  }
}

/** A fan or an air purifier: on or off and how fast; wide with on and off, swinging and the speed. */
export class MhFanTile extends ControlTileElement<HouseSpec> {
  protected override renderControls(device: Device) {
    const fan = fanOf(device);
    if (!fan) return nothing;
    const { t } = this.ctx;
    const { on, speed, oscillating, light } = fanState(fan);
    const name = { name: device.name };
    return html`<div class="line">
      ${controlButtonIf(fan.onoff, () => ({ icon: 'power_settings_new', label: t('fan.label.power', name), run: () => this.command(fan.onoff!.id, on !== true), main: on === true }))}
      ${controlButtonIf(fan.oscillating, () => ({ icon: 'swap_horiz', label: t('fan.label.swing', name), run: () => this.command(fan.oscillating!.id, oscillating !== true), pressed: oscillating === true }))}
      ${controlButtonIf(fan.light, () => ({ icon: 'lightbulb', label: t('fan.label.light', name), run: () => this.command(fan.light!.id, light !== true), pressed: light === true }))}
      ${fan.speed ? this.renderSlider({ cap: fan.speed, fraction: speed ?? 0, label: t('fan.label.speed', name), valueText: speed === null ? '' : `${Math.round(speed * 100)}%`, dimmed: on === false }) : nothing}
    </div>`;
  }
}

/** A robot vacuum cleaner: what it does and its battery; wide with start or pause and back to the dock. */
export class MhVacuumTile extends ControlTileElement<HouseSpec> {
  protected override renderControls(device: Device) {
    const vacuum = vacuumOf(device);
    if (!vacuum) return nothing;
    const { t } = this.ctx;
    const { go, pause, dock } = vacuumCommands(vacuum);
    const { stand } = vacuumState(vacuum);
    const cleaning = stand === 'cleaning' || stand === 'spot_cleaning';
    const first = cleaning ? pause : go;
    const name = { name: device.name };
    if (!first && !dock) return nothing;
    return html`<div class="line">
      ${controlButtonIf(first, () => ({ icon: cleaning ? 'pause' : 'play_arrow', label: t(cleaning ? 'vacuum.label.pause' : 'vacuum.label.go', name), run: () => this.command(first!.capabilityId, first!.value), main: true, filled: true }))}
      ${controlButtonIf(dock, () => ({ icon: 'home_pin', label: t('vacuum.label.dock', name), run: () => this.command(dock!.capabilityId, dock!.value), dim: stand === 'docked' || stand === 'charging' }))}
    </div>`;
  }
}

/** White goods: whether they run and how long still; wide with how far, and switched off only by holding. */
export class MhApplianceTile extends MeterTileElement {
  protected override renderControls(device: Device) {
    const appliance = applianceOf(device);
    if (!appliance) return nothing;
    const command = applianceCommand(device, this.ctx.t);
    const { progress } = applianceState(appliance);
    if (!command && progress === null) return nothing;
    return html`<div class="line">${progress !== null ? meter() : nothing}${command ? heldButton(this, this.ctx, device, command) : nothing}</div>`;
  }
}

/** A charge point: whether it charges and how hard; wide with charging or stopping, which is held. */
export class MhChargerTile extends MeterTileElement {
  protected override renderControls(device: Device) {
    const charger = chargerOf(device);
    if (!charger) return nothing;
    const { t } = this.ctx;
    const command = chargerCommand(device, t);
    const { session } = chargerState(charger);
    if (!command && session === null) return nothing;
    return html`<div class="line">${command ? heldButton(this, this.ctx, device, command) : nothing}
      ${session !== null && this.density !== 'compact' ? html`<span class="session">${t('charger.session', { n: formatKwh(session, t) })}</span>` : nothing}</div>`;
  }
}

/** A car: its battery and how far it goes; wide with the battery as a bar, and unlocked only by holding. */
export class MhCarTile extends MeterTileElement {
  protected override renderControls(device: Device) {
    const car = carOf(device);
    if (!car) return nothing;
    const commands = guardCommands(device, this.ctx.t, carLock(device));
    const { battery } = carState(car);
    if (battery === null && commands.length === 0) return nothing;
    return html`<div class="line">${battery !== null ? meter() : nothing}${commands.map((command) => heldButton(this, this.ctx, device, { ...command, main: !command.guarded }))}</div>`;
  }
}

/** A stepper for a number of an oven, a fridge or a humidity: the next value goes through `aim`, after the last tap. */
function stepper(tile: ControlTileElement<HouseSpec>, device: Device, cap: Capability, at: number, steps: TargetSteps, show: { value: string; unit: string; spoken: string; less: string; more: string }, toValue: (next: number) => number = (next) => next) {
  const go = (event: CustomEvent<{ steps: number }>): void => {
    event.stopPropagation();
    const next = Math.min(steps.max, Math.max(steps.min, at + event.detail.steps * steps.step));
    tile.ctx.actions.aim(device.id, cap.id, toValue(next));
  };
  return html`<mh-stepper value=${show.value} unit=${show.unit} spoken=${show.spoken} less=${show.less} more=${show.more}
    ?atLeast=${at - steps.step < steps.min} ?atMost=${at + steps.step > steps.max} @step=${go}></mh-stepper>`;
}

const degreesShown = (value: number, t: Parameters<typeof degrees>[1]) => ({ value: degrees(value, t).slice(0, -1), unit: '°' });

/** A lawnmower: what it does and its battery; wide with start (held) or pause, and home. Compact only the first. */
export class MhMowerTile extends ControlTileElement<HouseSpec> {
  protected override renderControls(device: Device) {
    const mower = mowerOf(device);
    if (!mower) return nothing;
    const { t } = this.ctx;
    const { pause, home } = mowerCommands(mower);
    const { stand } = mowerState(mower);
    const go = mowerGoCommand(device, t);
    const name = { name: device.name };
    const mowing = stand === 'mowing';
    if (!go && !pause && !home) return nothing;
    // the battery is in its text, as with a vacuum cleaner: the two buttons need the room
    const first = mowing ? controlButtonIf(pause, () => ({ icon: 'pause', label: t('mower.label.pause', name), run: () => sendSafe(this.ctx, device, pause!.capabilityId, pause!.value), main: true, filled: true }))
      : go ? heldButton(this, this.ctx, device, go) : nothing;
    return html`<div class="line">${first}
      ${this.density === 'compact' && first !== nothing ? nothing : controlButtonIf(home, () => ({ icon: 'home', label: t('mower.label.home', name), run: () => sendSafe(this.ctx, device, home!.capabilityId, home!.value), dim: stand === 'docked' }))}
    </div>`;
  }
}

/** An oven, a microwave or a cooktop: whether it is on and how hot; wide with its temperature, off with one tap, on by holding. */
export class MhCookingTile extends ControlTileElement<HouseSpec> {
  protected override renderControls(device: Device) {
    const cooking = cookingOf(device);
    if (!cooking) return nothing;
    const { t } = this.ctx;
    const { on, target } = cookingState(cooking);
    if (on !== true) {
      const command = cookingOnCommand(device, t);
      return command ? html`<div class="line">${heldButton(this, this.ctx, device, command)}</div>` : nothing;
    }
    const { off } = cookingCommands(cooking);
    // compact the tile stands beside its name: only its switch; the temperature is aimed in its window
    const steps = cooking.target && target !== null && this.density !== 'compact' ? ovenStep(cooking.target) : null;
    const name = { name: device.name };
    return html`<div class="line${steps ? ' aim' : ''}">
      ${steps && cooking.target ? stepper(this, device, cooking.target, target!, steps, { ...degreesShown(target!, t), spoken: t('climate.spoken', { name: device.name, target: degrees(target!, t) }), less: t('climate.colder', name), more: t('climate.warmer', name) }) : nothing}
      ${off.length > 0 ? controlButton({ icon: 'power_settings_new', label: t('cooking.label.off', name), run: () => { for (const command of off) sendSafe(this.ctx, device, command.capabilityId, command.value); } }) : nothing}
    </div>`;
  }
}

/** A fridge or a freezer: its temperatures and its door; wide with the one compartment it lets aim (more are aimed in its window). */
export class MhFridgeTile extends ControlTileElement<HouseSpec> {
  protected override renderControls(device: Device) {
    const fridge = fridgeOf(device);
    // compact the tile stands next to its name: its temperatures are said, and aimed in its window
    if (!fridge || this.density === 'compact') return nothing;
    const { t } = this.ctx;
    const parts = fridge.compartments.flatMap((part) => {
      const at = number(part.target);
      const steps = part.target && at !== null ? fridgeStep(part.target) : null;
      return steps && at !== null ? [{ part, at, steps }] : [];
    });
    // two side by side do not fit a tile: the text says both, and its window aims them
    if (parts.length !== 1) return nothing;
    return html`<div class="line compartments">${parts.map(({ part, at, steps }) => {
      const title = part.kind ? t(`fridge.${part.kind}Title` as MessageKey) : part.title;
      const named = { name: `${device.name}, ${title}` };
      return stepper(this, device, part.target!, at, steps, { ...degreesShown(at, t), spoken: t('climate.spoken', { name: named.name, target: degrees(at, t) }), less: t('climate.colder', named), more: t('climate.warmer', named) });
    })}</div>`;
  }
}

/** A humidifier or a dehumidifier: what it does and how humid it is; wide with its target and on or off. */
export class MhHumidityTile extends ControlTileElement<HouseSpec> {
  protected override renderControls(device: Device) {
    const humidity = humidityOf(device);
    if (!humidity) return nothing;
    const { t } = this.ctx;
    const { on, target } = humidityState(humidity);
    const name = { name: device.name };
    const title = { title: t('humidity.target').toLocaleLowerCase(t.locale), name: device.name };
    const step = humidityStep(humidity);
    const shown = target === null ? null : Math.round(target);
    // compact the tile stands beside its name: only its switch; the target is aimed in its window
    const aimed = humidity.target?.setable === true && shown !== null && this.density !== 'compact';
    return html`<div class="line${aimed ? ' aim' : ''}">
      ${aimed ? stepper(this, device, humidity.target!, shown!, { step, min: 0, max: 100 }, {
        value: String(shown), unit: '%', spoken: t('climate.spoken', { name: device.name, target: `${shown}%` }), less: t('target.label.lower', title), more: t('target.label.higher', title),
      }, (next) => humidityValue(humidity.target!, next)) : nothing}
      ${controlButtonIf(humidity.onoff, () => ({ icon: 'power_settings_new', label: t('fan.label.power', name), run: () => this.command(humidity.onoff!.id, on !== true), main: on === true }))}
    </div>`;
  }
}

for (const [tag, element] of [['mh-fan-tile', MhFanTile], ['mh-vacuum-tile', MhVacuumTile], ['mh-appliance-tile', MhApplianceTile], ['mh-charger-tile', MhChargerTile], ['mh-car-tile', MhCarTile],
  ['mh-mower-tile', MhMowerTile], ['mh-cooking-tile', MhCookingTile], ['mh-fridge-tile', MhFridgeTile], ['mh-humidity-tile', MhHumidityTile]] as const) {
  if (!customElements.get(tag)) customElements.define(tag, element);
}
