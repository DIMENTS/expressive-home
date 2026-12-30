import type { LivingName } from './index';

export { livingStyles } from './styles';

// Each is drawn in the lines of the other icons: as thick, with round ends, on the same field. What moves is a part with
// a class that `styles.ts` knows; one that turns does so around the middle of what is in it, so a circle that is not
// painted says where that is when the rest of it is not even. As long as nothing moves it is an icon like any other.

const draw = (inside: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960"><g fill="none" stroke="currentColor" stroke-width="60" stroke-linecap="round" stroke-linejoin="round">${inside}</g></svg>`;

/** A round spot, as wide as its circle. */
const spot = (cx: number, cy: number, r: number, is = ''): string => `<circle${is && ` class="${is}"`} cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none"/>`;

/** The cloud that rain and snow fall from. */
const CLOUD = '<path d="M285-370C185-370 110-445 110-540C110-634 183-708 276-712C318-797 394-850 484-850C594-850 683-772 699-668C784-664 850-601 850-518C850-434 784-370 698-370Z"/>';

/** The icons that move, by name: everything in them comes from this file. */
export const LIVING: Readonly<Record<LivingName, string>> = {
  fan: draw(`<path class="turn" d="M450-572C430-630 355-685 355-765C355-825 405-850 480-850C590-850 645-800 645-735C645-655 572-630 572-510M572-510C630-530 685-605 765-605C825-605 850-555 850-480C850-370 800-315 735-315C655-315 630-388 510-388M510-388C530-330 605-275 605-195C605-135 555-110 480-110C370-110 315-160 315-225C315-305 388-330 388-450M388-450C330-430 275-355 195-355C135-355 110-405 110-480C110-590 160-645 225-645C305-645 330-572 450-572"/><circle cx="480" cy="-480" r="92"/>`),
  washer: draw('<path d="M220-850h520q30 0 30 30v680q0 30-30 30H220q-30 0-30-30v-680q0-30 30-30Z"/>'
    + spot(304, -738, 30) + spot(438, -738, 30)
    + '<circle cx="480" cy="-393" r="164"/><g class="roll"><circle cx="480" cy="-393" r="164" stroke="none"/><path fill="currentColor" stroke="none" d="M589-502A154 154 0 0 1 371-284Z"/></g>'),
  dishwasher: draw('<path d="M180-810h600q30 0 30 30v600q0 30-30 30H180q-30 0-30-30v-600q0-30 30-30Z"/><path d="M150-600h660"/>'
    + spot(690, -705, 30) + '<path d="M390-250h180"/><path class="spray" d="M480-370v-90M372-365l-40-75M588-365l40-75"/>'),
  robot: draw(`<circle cx="415" cy="-415" r="305"/><path d="M415-612A197 197 0 0 1 612-415"/>${spot(415, -415, 58)}<path class="turn" d="M775-880v210M684-828l182 105M684-723l182-105"/>`),
  lamp: draw('<path d="M390-344A180 180 0 1 1 570-344V-280H390Z"/><path d="M430-170h100"/>'
    + '<path class="glow" d="M480-790v-60M190-500h-60M770-500h60M275-705l-42-42M685-705l42-42"/>'),
  heating: draw('<path d="M480-110C310-110 180-235 180-405C180-570 295-705 415-820C425-715 490-665 555-665C595-665 622-682 645-705C730-630 780-520 780-405C780-235 650-110 480-110Z"/>'
    + '<path class="flame" fill="currentColor" stroke="none" d="M480-450C435-385 375-340 375-280C375-225 420-185 480-185S585-225 585-280C585-340 525-385 480-450Z"/>'),
  charging: draw('<path d="M190-110v-710q0-30 30-30h270q30 0 30 30v710M130-110h450"/>'
    + '<path d="M520-480h30q50 0 50 50v170a80 80 0 0 0 160 0v-330M690-720h140v60a70 70 0 0 1-140 0ZM720-720v-90M800-720v-90"/>'
    + '<path class="glow" fill="currentColor" stroke="none" d="M392-700L250-465h85l-22 185 145-245h-88Z"/>'),
  sun: draw('<circle cx="480" cy="-480" r="185"/>'
    + '<path class="rays" d="M480-780v-70M480-180v70M780-480h70M180-480h-70M692-692l50-50M268-268l-50 50M692-268l50 50M268-692l-50-50"/>'),
  rain: draw(`${CLOUD}<path class="drop" d="M320-250L270-130"/><path class="drop" d="M505-250L455-130"/><path class="drop" d="M690-250L640-130"/>`),
  snow: draw(CLOUD + spot(280, -240, 40, 'flake') + spot(385, -120, 40, 'flake') + spot(480, -240, 40, 'flake') + spot(585, -120, 40, 'flake') + spot(680, -240, 40, 'flake')),
  wind: draw('<path class="gust" d="M110-600h480a105 105 0 1 0-105-105"/><path class="gust" d="M110-470h630a108 108 0 1 1-88 170"/><path class="gust" d="M110-340h350a92 92 0 1 1-90 112"/>'),
  music: draw(`<g class="note">${spot(225, -205, 105)}<path d="M300-205v-605q15 125 140 150"/></g><g class="note">${spot(610, -300, 95)}<path d="M675-300v-430q15 105 130 125"/></g>`),
};
