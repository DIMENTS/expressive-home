import { readCalendar, type Calendar } from '../../widgets/calendar';
import '../parts/float-menu';
import type { HeroChart } from '../../layout/types';
import { LitElement, css, html, nothing } from 'lit';
import { createHomeyApiClient, type HomeyApiLib } from '../../homey/api-client';
import type { HomeyClient } from '../../homey/client';
import type { WidgetRight } from '../../homey/permissions';
import { cloudUrl, isHomeyId } from '../../homey/routes';
import { createSwitchableTranslate, createTranslate, fetchLanguage, hasLanguage, resolveLanguage, type Language, type MessageKey, type Translate } from '../../i18n';
import { createStore, type Store } from '../../state/store';
import { createSmartClock, type SmartClock } from '../../smart/clock';
import { smartWatch } from '../../smart/watch';
import { createDefaultConfig, type ConfigStore } from '../../storage/config';
import { createLocalConfigStore, STORAGE_KEY } from '../../storage/local-store';
import { FOLLOW_KEY, createFollowStore, type FollowStore } from '../../storage/follow-store';
import { LIVE_LOOKS_KEY, LOOKS_KEY, createLooksStore, type LooksStore } from '../../storage/looks-store';
import { createLocalTemplates } from '../../storage/templates-store';
import type { TemplateLibrary } from '../../templates/source';
import type { TemplateEntry } from '../../templates/types';
import { darkMedia, watchSystemDark } from '../../theme/system-mode';
import { resolveMode } from '../../theme/engine';
import { rustigExpressive } from '../../theme/rustig-expressive';
import type { Density, Mode, ShownDensity, ShownSettings, ThemeSettings } from '../../theme/types';
import type { FlowNight } from '../../wall/night';
import { receiveMessage, type MessageFor, type ShownMessage, type WallAction } from '../../wall/message';
import { cameraLonger, receiveCamera, type ShownCamera } from '../../wall/camera';
import type { FramePhoto } from '../../wall/frame';
import { defaultFrame, normalizeTried, wallHubOf, withWallHub, type WallHub, type WallSettings } from '../../wall/settings';
import { FULLY_IN_FRAMES, facesHeldHere, heldHere } from '../../wall/fully-frames';
import { canSwitch, createScreen, fullyOf, offAtNight, screenWanted, type OffTried } from '../../wall/screen';
import { createTrial, type Trial } from '../../wall/trial';
import { followsSun, keptSunOf, sunDark, withSun } from '../../theme/sun';
import { dangerAlarms } from '../../recognition/recognize';
import { canAlarm } from '../../dashboard/status';
import { BATTERY } from '../../recognition/table';
import { RUSTIG_STYLE, applyThemeTo } from '../apply-theme';
import { fadePage } from '../backdrop';
import { isSafeAddress, safeLook } from '../safe-look';
import { overPhoto, styleOf, type Style } from '../../theme/styles';
import { chooseLook, shownSeed, type ChosenLook, type DeviceLook } from '../../theme/choose';
import { LAMP_SLOT, followOf, type Follow } from '../../theme/live-doc';
import type { LiveSource, LiveTheme } from '../../theme/live-file';
import { cardVeil, shownVeil, type LightMap } from '../../theme/photo-light';
import { NO_SKY, skyAt, type SkyStand } from '../../theme/sky';
import { SKY_THEME } from '../../theme/starters';
import { textHash } from '../../theme/css/text-hash';
import type { SetPlaces } from '../panels/places-row';
import type { FullChoice } from '../panels/board-layout-panel';
import type { LookFollow, LookLamp } from '../panels/follow-part';
import type { PackColours, PackTake } from '../panels/import-panel';
import type { PackRemove, PanelPacks } from '../panels/share-panel';
import type { LookChoose, LookPreview, LookSave, PanelHouse, PanelPicks } from '../panels/theme-panel';
import type { PanelTemplates } from '../panels/theme-templates';
import type { TemplateTry } from '../panels/template-editor';
import type { TemplateLook } from '../panels/template-preview';
import type { OpenTemplate, TemplateCssDetail } from '../panels/templates-library';
import type { ThemeSlotsDetail } from '../panels/template-kinds';
import { drawnSpecs, iconsInUse } from '../model/icons-in-use';
import { kindsOn, templateName } from '../model/template-summary';
import type { UseNameDetail } from '../panels/file-page';
import type { FilesRequest } from '../panels/files-panel';
import type { SetAlbumDetail } from '../panels/album-part';
import { albumName } from '../model/album-name';
import { useText } from '../model/file-use-text';
import type { PickFileDetail } from '../panels/pick-file';
import type { BackdropChangeDetail, BackdropSubject, RoomPhotoChangeDetail } from '../panels/backdrop-panel';
import type { PoorBackdrop } from '../panels/poor-backdrop';
import { missingText } from '../model/missing-files';
import { lookChoice, lookTarget, poorPlaces, themeName, type LookTarget } from '../model/look-view';
import { coloursOn, photoBehind, veilUnder, type Under } from '../model/backdrop-view';
import { onPhotoGround, photoGround, setPictures } from '../model/photo-ground';
import { lightByName, photoLights, type LightOf } from '../model/photo-lights';
import { MIDDLE, behindPage, photosBehind, themePhoto } from '../model/theme-photo';
import type { Size } from '../model/photo-math';
import { roomNow } from '../screens/room-card';
import type { ThemeFile } from '../../theme/look';
import { FREES_FROM } from '../../theme/css/free-places';
import { hasCss } from '../../theme/theme-file';
import type { LookOp } from '../../theme/look-ops';
import type { LooksDoc } from '../../theme/looks-doc';
import { narrowFrames } from '../frame-policy';
import { adoptPageStyles } from '../page-styles';
import { phoneMedia, watchPhone } from '../phone';
import type { IconName } from '../icons/icons';
import type { Named } from '../panels/name-icon-dialog';
import type { MhSettingsPanel, SettingsRoom, ThisScreen } from '../panels/settings-panel';
import type { GestureFacts } from '../panels/tile-panel';
import type { ChoiceOption } from '../parts/choice-group';
import type { MhSnackbar, SnackbarMessage } from '../parts/snackbar';
import type { MhFloatMenu } from '../parts/float-menu';
import type { MenuGroup } from '../parts/menu';
import type { MhTakeLists, TakeFrom } from '../panels/take-lists';
import { keptStores } from '../../widgets/store-local';
import { newStoreId, type StoreTransport } from '../../widgets/stores';
import { sharedStyles } from '../parts/shared-styles';
import { createDemoFiles } from '../../files/demo-files';
import { heldByWidgets } from '../../files/held';
import { layoutFileUses } from '../../files/layout-uses';
import { assetName, createFileLookup, type FoundFile } from '../../files/resolve';
import { createNoFiles, type FileSource } from '../../files/source';
import { templateFileUses, themeUses, widgetUses, type FoundUse } from '../../files/uses';
import type { LayoutEdit, TilePatch } from '../../layout/edit';
import { readLayoutFile } from '../../layout/file';
import { openFileStore } from '../../storage/file-store';
import { heroSectionId, OVERVIEW_ID, roomBoardId, roomOfBoard, ROOMS_ID, type Album, type Backdrop, type BoardArrangement, type Column, type DashboardLayout, type HeroChoice, type HubLayout, type RoomPhoto, type SectionLayout, type TileLayout } from '../../layout/types';
import { greetingOf, type Block } from '../../layout/board';
import { inBar } from '../../layout/bar';
import { isPage, isPages, ontoPage, pagesOf, PANELS_ID } from '../../layout/pages';
import { pickHero } from '../../dashboard/hero';
import { isDeviceTile, NO_ROOM, sectionId, type PopupTarget, type Section, type SectionKind, type ShowRule, type TileSize, type TileSpec, type WidgetTileSpec } from '../../dashboard/types';
import type { Slots, ValueText } from '../../value-text/types';
import { builtInWidget, widgetName } from '../../widgets/catalog';
import type { CapabilityValue, HomeySnapshot } from '../../homey/types';
import { createLocalWidgets, type WidgetLibrary } from '../../widgets/library-source';
import type { HomeCan } from '../../sync/protocol';
import { appWidgetCall, appWidgetList, appWidgetSearch, type AppWidgetRow } from '../../widgets/app-widget-link';
import { drawsKinds, widgetText, type WidgetFile } from '../../widgets/widget-file';
import type { TemplateKind } from '../../templates/types';
import { MAX_WIDGETS, type WidgetFrom } from '../../widgets/widget-library';
import type { ChooseFace, InstallWidget, OpenWorkbench, OwnStand, RemoveWidget } from '../panels/own-widgets';
import type { SetFace } from '../panels/template-kinds';
import type { TileWidgets } from './tile-widgets';
import type { WorkbenchNotice } from '../panels/workbench-host';
import { appSettings, builtInSettings, ownSettings, wantsSettings, type SettingDef } from '../../widgets/settings';
import { chartChoice, chartSettings, valueId } from '../../widgets/chart';
import { ownWidgetId } from '../../widgets/widget-ref';
import type { PickOption, WidgetPicks } from '../panels/widget-panel';
import type { NewItem } from '../../layout/reconcile';
import { boardIconOf, boardTitle, ownBoardNames } from '../model/board-names';
import { layoutNames } from '../model/layout-names';
import { isLeftKind, sectionIcon, sectionTitle, shownSectionIcon } from '../model/layout';
import { boardSketch, roomsSketch, type BoardSketch } from '../model/board-sketch';
import { careOf, tanksOf, temperatureSources } from '../model/rest-view';
import { flowView, tileView } from '../model/tile-view';
import { MAX_POPUPS, popupChoices, popupTiles, type PopupView } from '../model/popup-view';
import { fullPanel, sectionHere, titleReadsReal, withLiveCamera } from '../screens/board-parts';
import { boardMenuGroups, panelMenuGroups, type BoardAction } from '../screens/edit-menus';
import type { PlanAskDetail, PlanEditDetail } from '../panels/plan-floors';
import { keepFor, planAdded, planTitle, plansToKeep, type PlanRemoval } from '../model/new-plan';
import { floorName } from '../model/plan-view';
import { PHONE_SIDE_MAX_PX } from '../breakpoints';
import type { PagesGo } from '../screens/pages-screen';
import type { MhDashboard, PlanEditing } from '../screens/dashboard-screen';
import type { MhPopupScreen } from '../screens/popup-screen';
import { kindOf, type DeviceKind } from '../../served/pair-link';
import type { PairIssue } from '../screens/pair-screen';
import type { MhRestScreen, RestFrame } from '../screens/rest-screen';
import type { RailBoard, RailTarget } from '../screens/rail';
import { browserFiles, fileTools, ownFilesLeft } from './browser-files';
import type { BoxContext, CameraAccess, FilesContext, PlanContext, UiContext } from './context';
import { createController, type AppState, type Controller, type ControllerDeps } from './controller';
import { createDemoMock, simulationRate, type Demo } from './demo';
import { createPopupHistory, loadMark, type PopupHistory } from './popup-history';
import { createPopups, createPopupViews, type Popups } from './popups';
import { createTemplates, type AppTemplates } from './templates';
import { createStylePicks, type ShownPicks, type StylePicks } from './style-picks';
import { createLiveLook, follows, livePage, type LiveLook, type LivePage, type LivePlan, type LiveShown } from './live-look';
import { setLiving } from '../icons/living/state';
import type { AppPacks } from './packs';
import { createHouseEar, type HouseEar } from './house-ear';
import { createHouseFacts } from './live-house';
import { followedSources, livePlan, type LiveFacts, type PhotoBehind } from './live-plan';
import { safeStorage } from './safe-storage';
import { browserShelf, createPageStores, type PageStores, type StoreShelf } from './page-stores';
import { screenKind, type ScreenKind } from '../../smart/screens';
import { screenTouch, watchTouch } from '../screen-facts';
import { anyCamera, cameraOf } from '../../controls/camera';
import { isGuarded } from '../../controls/danger';
import { moodGuards, type MoodGuard } from '../../controls/mood-guards';
import { isButton } from '../../homey/buttons';
import type { Grouping } from '../../dashboard/types';
import { roomsOf, type Room } from '../../rooms/rooms';
import { dangerQuestion } from '../model/guard-view';
import { widgetSpan } from '../model/resize';
import { roomPicks } from '../model/room-picks';
import type { DangerDetail } from '../parts/ask-danger';
import type { FlowTapDetail, TileMenuDetail } from '../tiles/tile-base';
import type { SizeLock, TileSizeDetail } from '../tiles/tile-base';
import { servedEnvironment } from './served';
import { awayPairing, createSynced, homeOnly, keepAwayPairing, pairAway, peopleAway, type AwayPairResult, type Synced } from './synced';
import type { AwayState } from '../panels/sync-section';
import { createWall, NIGHT_REST_MS, type Wall } from './wall';
import { fetchWindows } from './fetch-windows';
import { GIVE_UP_MS, OpenWindows } from './open-windows';
import { againFrom, keepAgain, servedPage, typesIn, type Again, type AgainWidget, type ServedPage } from './start-again';
import { windowScripts, type AnyWindow, type WindowScripts } from './windows';
import { FilledTexts, titleUse } from '../parts/filled-text';
import { toTopOfPage } from '../parts/hold-dim';
import '../parts/button';
import '../parts/dialog';
import '../parts/radio-list';
import '../parts/snackbar';
import '../parts/wall-message';
import '../parts/wall-camera';
import '../screens/connect-screen';
import '../screens/framed-screen';
import { isFramed } from './framed';
import '../screens/pair-screen';
import '../screens/dashboard-screen';
import '../screens/popup-screen';
import '../screens/rest-screen';
// the one window that is part of the start: see AT_ONCE in windows.ts
import '../panels/device-panel';
import type { MhWallPanel } from '../panels/wall-panel';
import '../tiles/index';
import { DASHBOARD_PARTS, POPUP_PARTS, REST_PARTS } from '../part-names';
import { PLAIN_BOX, boxOf, coloursKey, ownCss, ownCssSheets, reachesBars, type OwnCss } from '../own-css';
import { picturesHere } from '../pictures-here';
import { foundOf, keptUnder, withFound, type InsideFound, type InsideOutcome, type InsideOutcomes } from '../model/inside-check';
import { createInsideStore, type InsideStore } from '../../storage/inside-store';
import { calmNow, createCalmStore, measuredOf, withHand, withMeasured, type CalmStore, type CalmStored, type Measured } from '../../storage/calm-store';
import { createFrameWatch } from '../model/frame-watch';
import { OWN_PLAY } from '../own-play';
import { allowCss, allowedCss, noteWrittenCss, writtenCss } from '../../storage/looks-store';
import type { CssFrom } from '../../theme/looks-doc';
import type { LiveHandle, LiveListener } from '../../widgets/app-live';
import { createReadSource, type ReadSource, type ReadState } from '../../widgets/live-reads';
import { pickWaiting, type HubWidget } from '../tiles/read-say';
import { readWeather, type Weather } from '../../widgets/weather';
import { logicSettings, variableChange, variableName, variablesFrom, type Variable } from '../../widgets/logic';
import { moodSettings, moodsFrom, type Mood } from '../../widgets/moods';
import { peopleSettings, usersFrom, type Person } from '../../widgets/people';
import { notificationsFrom, ownersFrom, timelineSettings, type Notice } from '../../widgets/timeline';
import { energyPeriodClock, readEnergyReport, type EnergyPeriod, type EnergyReport } from '../../widgets/energy';
import { PROGRESS_KEY, defaultChoices, readProgress, stepsFor, writeProgress, type Choices, type Extra, type Progress, type StepId } from '../../onboarding/choices';
import { arrangeOverview } from '../../onboarding/arrange';
import { NEXT_KEY, hasWidget, nextSteps, readNext, startNext, withDone, writeNext, type NextState, type NextStep } from '../../onboarding/next-steps';
import { hasRooms } from '../../rooms/zones';
import { PAGES_TEXT, PAGES_URL } from '../../app/links';
import { richText } from '../parts/rich-text';

/** What a tap on a tile says while sizing, when its width on a phone cannot change. */
const SIZE_LOCKS: Readonly<Record<SizeLock, MessageKey>> = { multi: 'tileSettings.multiWide', alone: 'sizing.alone', rows: 'sizing.rows', flow: 'sizing.flow' };
/** The settings of a tile are closed: there is nothing to choose from. */
const NO_ALBUMS: readonly Album[] = [];
/** No theme has devices of its own yet. */
/** Of a theme that is tried out: what it is made from, and what its maker says that it follows. */
type DraftHow = Pick<LookPreview, 'from' | 'live' | 'slots' | 'trial'>;
const NO_SLOTS: NonNullable<HubLayout['themeSlots']> = {};
const momentNames = new WeakMap<LiveShown, string>();
/** A short name for the colours of a moment: another one for other colours, also when somebody chose others for the same moment. Null: the fixed ones, without a name. */
function momentName(shown: LiveShown | null): string {
  if (!shown) return '';
  if (!momentNames.has(shown)) momentNames.set(shown, textHash(JSON.stringify(shown.tokens)));
  return momentNames.get(shown)!;
}
/** The rest screen waits this long for a theme that is being tried out. */
const TRY_OUT_REST_MS = 10 * 60_000;
/** How often a page asks the weather and a period of energy while something shows it. */
export const READ_EVERY_MS = {
  weather: 10 * 60_000, calendar: 5 * 60_000, day: 5 * 60_000, week: 30 * 60_000, month: 30 * 60_000,
  moods: 5 * 60_000, variables: 30_000, people: 60_000, timeline: 60_000,
} as const;

const homeyLib = (): HomeyApiLib | null =>
  (typeof (window as { HomeyAPIV3Local?: unknown }).HomeyAPIV3Local === 'function' ? (window as unknown as HomeyApiLib) : null);

/** The example hub: a house, or a camper with friendly names; values move a little until it is left, nothing goes to a hub. */
function createDemoClient(which: Demo, language: Language): HomeyClient {
  const mock = createDemoMock(which, language);
  const eventsPerSecond = simulationRate(window.location.search);
  mock.simulate(
    { setInterval: (fn, ms) => window.setInterval(fn, ms), clearInterval: (handle) => window.clearInterval(handle as number) },
    eventsPerSecond === undefined ? {} : { eventsPerSecond },
  );
  return mock;
}

/** Says to the page that is loaded anew that nobody is there. */
export const REST_KEY = 'dashboard.rest';
/** Where the last darkness of the sun is kept, with its time: a page that starts at night starts dark. */
const SUN_KEY = 'dashboard.sun';

function keepSun(dark: boolean, at: number): void {
  try { safeStorage(() => window.localStorage).setItem(SUN_KEY, JSON.stringify({ dark, at })); } catch { /* best effort */ }
}

/** The darkness of the sun as it was kept, when that was not long ago; null otherwise. */
function keptSun(now = Date.now()): boolean | null {
  try { return keptSunOf(safeStorage(() => window.localStorage).getItem(SUN_KEY), now); } catch { return null; }
}

/** Where the brightness of the screen of before is kept while the dashboard dims it. */
const SCREEN_KEY = 'dashboard.screen.before';
/** A message that comes at night keeps the screen on this long at the most; it stays after that. */
const MESSAGE_LIT_MS = 60_000;
/** Where a trial of switching the screen off is kept at once, before the screen goes off: the settings are saved later. */
export const TRIED_KEY = 'dashboard.screen.tried';
/** Set just before the page starts anew because the hub took this page's pairing away: said once when it is back. */
export const AWAY_GONE_KEY = 'dashboard.away.gone';
/** Whether this phone changes dashboards by swiping: 'off' when that was switched off; nothing is on. */
export const SWIPE_KEY = 'dashboard.swipe';
/** What somebody said this screen is: `phone`, `tablet` or `laptop`; absent: it is guessed. */
export const SCREEN_KIND_KEY = 'dashboard.screen';
/** Colours that follow something stand still on this device: `off`; absent: they do not. */
export const LIVE_KEY = 'dashboard.live';
/** 'seen' once somebody here knows of swiping: it is not told about again. */
export const SWIPE_TIP_KEY = 'dashboard.swipe.tip';
/** 'yes' once somebody said which small panel this is, or that it is none. */
export const PANEL_ASKED_KEY = 'dashboard.panel.asked';
/** The dashboard for a small panel this device started with last: when that goes, the device still hangs on its wall. */
export const PANEL_KEY = 'dashboard.panel';
/** A screen that is at most so many times as long as it is wide is about square: no phone is. */
const SQUARE = 1.25;
/** The sections of which this device shows the floor plan as a list. */
export const PLAN_LISTS_KEY = 'dashboard.plan.lists';

/** What the app needs from the outside world; the browser's by default, a fake one in tests. */
export interface AppEnvironment {
  configStore: ConfigStore;
  /** Where this device keeps its looks. */
  looksStore?: LooksStore;
  /** Where what the colour of this device follows is kept; absent: only while the page is open. */
  followStore?: FollowStore;
  /** Where this browser keeps something for widgets; absent: only while the page is open. */
  stores?: StoreShelf;
  createRealClient: ControllerDeps['createRealClient'];
  createDemoClient(which: Demo, language: Language): HomeyClient;
  /** Runs a store flush; in the browser at the next frame, so the live state redraws at most once per frame. */
  schedule(flush: () => void): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** The browser's preferred languages, first the most preferred. */
  browserLanguages: readonly string[];
  /** Calls back when another tab saved the configuration; returns how to stop. */
  watchStored?(changed: () => void): () => void;
  /** Only when the app on the hub served this page: devices are paired, there is no key. */
  served?: {
    pair(code: string, name: string): Promise<'ok' | Exclude<PairIssue, 'none'>>;
    /** The code that the page was opened with. */
    scanned(): string | null;
    /** Hears of a code that is scanned while the page is open. */
    onScanned(listener: (code: string) => void): void;
    /** What this device is, as far as can be told. */
    kind(): DeviceKind;
    mayArrange(): boolean;
    /** What the hub says this device may; null until it said so. */
    knownRole(): 'edit' | 'use' | null;
    /** What the app on the hub can do for this page; null, or absent, while it did not say. */
    can?(): readonly HomeCan[] | null;
    /** What the widgets of the house keep, on the hub. */
    stores?: StoreTransport;
    /** The hub this device is paired with, as the hub itself said; null: with none, undefined: it did not say. */
    pairedWith?(): string | null | undefined;
    /** Whether the dashboards that were read last from the settings are those that the hub has, as it said itself. */
    givenByHub?(): boolean;
    /** Calls back when this device is not paired any more; possibly more than once. */
    onUnpaired?(listener: () => void): void;
    /** Whether this device may view camera snapshots; absent means closed in served mode. */
    canViewCameras?(): boolean;
    /** Subscribes to live camera access updates from the hub. */
    onCameras?(listener: (allowed: boolean) => void): () => void;
    /** The own widgets of the house, on the hub. */
    widgets?: WidgetLibrary;
    /** The widgets of other apps the hub has, when the app on the hub has a key for them. */
    appWidgets?(): Promise<unknown>;
    appWidgetApi?(ref: string, method: string, route: string, body: unknown): Promise<unknown>;
    /** The live news of the app of a widget on this page. */
    appLive?(ref: string, listener: LiveListener): LiveHandle;
    /** The choices of a setting with a search list of such a widget. */
    appWidgetSearch?(ref: string, setting: string, query: string): Promise<unknown>;
    /** Changes of the house's looks to the hub; tells whether it kept them, where that is known. */
    sendLooks?(ops: LookOp[]): void | Promise<boolean>;
    /** Calls back with what the hub has of looks, also with what came before; a rescue comes with it. */
    onLooks?(listener: (doc: LooksDoc) => void): void;
    /** Calls back when the hub refused a change of looks. */
    onLooksRefused?(listener: () => void): void;
    /** Calls back when the hub did not keep a theme: all themes together would be too big. */
    onLooksTooBig?(listener: () => void): void;
    /** Calls back when another device saved first. */
    onConflict(listener: () => void): void;
    /** Calls back when a change is not on the hub yet; it is tried again by itself. */
    onUnsaved(listener: () => void): void;
    /** Calls back when a flow on the hub began or ended the night of the wall tablets; null: no flow said anything. */
    onNight(listener: (flow: FlowNight | null) => void): void;
    /** Calls back when the hub has another version of the dashboard than this page. */
    onNewBuild(listener: () => void): void;
    /** Everything that was arranged here is on the hub. */
    settled(): boolean;
    reload(): void;
    /** This device paired on this page as the first of a hub that nobody arranged yet; absent is no. */
    fresh?(): boolean;
    /**
     * For the flows of the hub: what this page is now (dark: the dashboard switched the screen off, and the page listens
     * on), and what a flow has this wall tablet do (true when it was done).
     */
    wall?: {
      set(page: { rest: boolean; fully: boolean; dark: boolean }): void;
      onAction(listener: (action: WallAction) => boolean): void;
      /** Asks the app on the hub to wake the page after a trial of the screen off; null: not taken. */
      tryOff(seconds: number): Promise<{ lived(): boolean } | null>;
      /** Calls back with what this device is called in the flow cards of the hub, now and whenever it changes. */
      onName(listener: (name: string) => void): void;
    };
  };
  /** A page with a key that is paired with the app on its hub: its dashboards, looks and own widgets come from there. */
  synced?: Synced;
  /** The templates of the house; absent: those of the hub the page is paired with, or of this browser. */
  templates?: TemplateLibrary;
  /** Where the photos, fonts and icons of one's own come from; absent: there are none. */
  files?: FileSource;
  /** Only of a paired page: whether this browser still has files of its own from before that. */
  filesLeft?: () => Promise<boolean>;
  /** Where the windows that come later come from; absent: the files of this page. */
  windows?: WindowScripts;
  /** What is at the address of this page now; absent: the app asks it itself. */
  servedPage?(): Promise<ServedPage>;
  /** A page with a key: pairing with the app on its hub, for dashboards that are the same at home and away. */
  away?: {
    pair(code: string, name: string): Promise<AwayPairResult>;
    /** Whether this page is paired with the app on the hub of its key. */
    paired(): boolean;
    /** Takes this page off the hub and forgets the pairing. */
    unpair(): Promise<void>;
  };
}

/** The hub of the key kept in this browser; null when there is none. */
function keptHomeyId(storage: Pick<Storage, 'getItem'>): string | null {
  try {
    const id: unknown = (JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null') as { connection?: { homeyId?: unknown } } | null)?.connection?.homeyId;
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}

/** The browser: local storage (or a stand-in when refused), Athom's library, timers and animation frames. */
export function browserEnvironment(): AppEnvironment {
  if (__SERVED_BY_HOMEY__) return servedEnvironment(createDemoClient);
  const storage = safeStorage(() => window.localStorage);
  const homeyId = keptHomeyId(storage);
  // paired with the app on the hub of the key: the dashboards are the hub's
  const synced = homeyId !== null && awayPairing(storage, homeyId) !== null
    ? createSynced(storage, homeyId, { fetch: window.fetch.bind(window), setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: (handle) => window.clearTimeout(handle as number), now: () => Date.now() })
    : undefined;
  // before anything is framed: pairing and taking that away again load the page anew
  narrowFrames(document, synced && homeyId !== null && isHomeyId(homeyId) ? cloudUrl(homeyId) : null);
  if (synced) {
    // out of sight it does not look; looked at again, or back online, it looks at once; what waits goes when the page closes
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        synced.flush();
        synced.link.sleep();
      } else {
        synced.link.wake();
      }
    });
    window.addEventListener('pagehide', () => synced.flush(true));
    for (const back of ['pageshow', 'online']) window.addEventListener(back, () => synced.link.wake());
  }
  return {
    ...(synced ? { synced } : {}),
    files: browserFiles({ synced, storage, homeyId }),
    ...(synced ? { filesLeft: () => ownFilesLeft(openFileStore(storage).own) } : {}),
    away: {
      pair: async (code, name) => {
        const id = keptHomeyId(storage);
        return id === null ? 'unreachable' : pairAway(storage, window.fetch.bind(window), id, code, name);
      },
      paired: () => awayPairing(storage, keptHomeyId(storage)) !== null,
      unpair: async () => {
        if (synced) await synced.unpair();
        const id = keptHomeyId(storage);
        if (id !== null) keepAwayPairing(storage, id, null);
      },
    },
    configStore: synced?.configStore ?? createLocalConfigStore(storage),
    looksStore: createLooksStore(safeStorage(() => window.localStorage)),
    followStore: createFollowStore(safeStorage(() => window.localStorage)),
    stores: browserShelf(storage),
    createRealClient: (settings) => {
      const lib = homeyLib();
      if (!lib) return null;
      return createHomeyApiClient(lib, settings, {
        fetch: window.fetch.bind(window),
        setInterval: (fn, ms) => window.setInterval(fn, ms),
        clearInterval: (handle) => window.clearInterval(handle as number),
        addOnlineListener: (fn) => {
          window.addEventListener('online', fn);
          return () => window.removeEventListener('online', fn);
        },
        now: () => Date.now(),
        setTimeout: (fn, ms) => window.setTimeout(fn, ms),
        clearTimeout: (handle) => window.clearTimeout(handle as number),
      });
    },
    createDemoClient,
    schedule: (flush) => { requestAnimationFrame(flush); },
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number),
    browserLanguages: navigator.languages?.length ? [...navigator.languages] : [navigator.language],
    watchStored: (changed) => {
      const onStorage = (event: StorageEvent): void => { if ([STORAGE_KEY, LOOKS_KEY, LIVE_LOOKS_KEY, FOLLOW_KEY].includes(event.key ?? '')) changed(); };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    },
  };
}

/** Where the app keeps for which widget each of these windows is open; the later one lies over the one before it. */
const WINDOW_OF = {
  'mh-calendar-panel': 'calendarOpen', 'mh-care-panel': 'careOpen', 'mh-chart-panel': 'chartOpen', 'mh-mood-panel': 'moodsOpen', 'mh-logic-panel': 'logicOpen',
  'mh-people-panel': 'peopleOpen', 'mh-timeline-panel': 'timelineOpen',
} as const satisfies Record<Exclude<AgainWidget['window'], 'mh-list-panel'>, string>;

/** What a photo is chosen for. The window goes with it: with another dashboard, for a section when arranging stops, and for a room with the screen her card is on. */
type BackdropOpen = { kind: 'board'; dashboardId: string } | { kind: 'section'; dashboardId: string; sectionId: string } | { kind: 'room'; roomId: string };
/** A panel of the edit mode: adding to a section, the settings of a tile or the hero, or what is new on the hub. `own`: the own widgets, only to read, also without that mode. */
type EditPanel = { kind: 'news' } | { kind: 'add'; sectionId: string | null } | { kind: 'tile'; tileId: string } | { kind: 'hero'; sectionId: string }
  | { kind: 'layout' } | { kind: 'own' }
  /** When a flow button or a section is shown. */
  | { kind: 'show'; target: 'tile' | 'section'; id: string };

/** The floor plan that is drawn on, in the place of the dashboard it is on. */
type PlanEdit = PlanEditing & { boardId: string };

/** Pending confirmation when switching a populated dashboard to single-tile panel view. */
interface PanelConfirm {
  dashboardId: string;
  arrangement: BoardArrangement;
  /** What stays, a floor plan or a tile; empty when there is none to choose, null when none of them can fill a panel. */
  tileId: string | null;
  /** A widget that says it is not for a panel is off. */
  options: ChoiceOption[];
  /** There is a floor plan to choose. */
  plans?: boolean;
}

/** What was found of the own CSS of a theme that is tried out, and whom the tiles tell it. */
interface TryOut { inside: InsideOutcomes; report: BoxContext['report'] }

/** A question with one answer that does something. */
interface Question { heading: string; text: string; ok: string; run(): void; /** It went away without that answer. */ no?: () => void; /** Asked about something dangerous, at this moment. */ dangerAt?: number }

/** How long a new tile lights up; the animation itself takes motion-arrive. */
export const FRESH_MS = 2000;
/** A question about something dangerous is not answered by the tap after the one that asked it. */
export const SURE_MS = 600;
/** And it goes away when nobody answers. */
export const ASK_MS = 30_000;
/** How long it is not told again how a slider is held. */
const HOLD_HINT_EVERY_MS = 3_600_000;
/** The same words of a list within this long are said once. */
const TOLD_TWICE_MS = 500;
/** The page is loaded anew by itself for a window that is gone no more often than this. */
const AGAIN_EVERY_MS = 10 * 60_000;
/** So long after the script did not come it is asked for once more, for lists that this browser kept. */
const TAKE_AGAIN_MS = 60_000;
/** How long the dashboard comes in after the first start. */
export const ARRIVE_MS = 2400;
/** The hubs this browser did the first start of, or skipped it: it never comes again for them here. */
export const ONBOARDED_KEY = 'dashboard.onboarded';

/** Whether something is off the page, hidden or on its way out: with a tile that fades, or in a window that slides away. */
function isGoing(element: Element): boolean {
  if (!element.isConnected) return true;
  for (let at: Element | null = element; at; at = at.assignedSlot ?? at.parentElement ?? ((at.getRootNode() as Partial<ShadowRoot>).host ?? null)) {
    if (at.matches('[hidden], [inert], [leaving]')) return true;
  }
  return false;
}

/**
 * The app: makes the live state, the controller and the theme on the document, and shows
 * per phase the connect screen or the dashboard, with the panels and the short notice. Set `environment`
 * before the element is attached to replace the browser's (tests do).
 */
export class MhApp extends LitElement {
  static override properties = { state: { state: true }, panel: { state: true }, editPanel: { state: true }, benchOpen: { state: true }, planEdit: { state: true }, freshTiles: { state: true }, sectionDialog: { state: true }, boardDialog: { state: true }, greetingOpen: { state: true }, valueOpen: { state: true }, panelConfirm: { state: true }, pairIssue: { state: true }, pairing: { state: true }, scanned: { state: true }, phone: { state: true }, sizing: { state: true }, question: { state: true }, asking: { state: true }, draftLook: { state: true }, boardLook: { state: true }, backdropOpen: { state: true }, filesOpen: { state: true }, templateOpen: { state: true }, templateUp: { state: true }, onboarding: { state: true }, reads: { state: true }, arriving: { state: true }, pointing: { state: true }, swipeKnown: { state: true }, swipeChoice: { state: true }, liveChoice: { state: true }, screenChoice: { state: true }, next: { state: true }, nextDialog: { state: true }, wallMessage: { state: true }, wallCamera: { state: true }, tabletName: { state: true } };
  declare state: AppState;
  /** The panel opened from the rail or a header label. */
  declare panel: 'none' | 'theme' | 'settings' | 'wall';
  /** The panel of the edit mode that is open. */
  declare editPanel: EditPanel | null;
  /** What was asked of the workbench, the same as long as it is open; null: it is closed. */
  declare benchOpen: OpenWorkbench | null;
  /** The floor plan that is drawn on; also without the edit mode, and on a phone. */
  declare planEdit: PlanEdit | null;
  /** The dialog to add a section (id null) or rename one. */
  declare sectionDialog: { sectionId: string | null; column: Column; placeRef?: string } | null;
  /** The dialog for a new dashboard, or for the name and icon of the open one. */
  declare boardDialog: 'new' | { dashboardId: string } | null;
  /** The dashboard whose greeting is being written, in a window. */
  declare greetingOpen: string | null;
  /** The panel whose text beside the time is written; null is none. */
  declare valueOpen: string | null;
  /** Confirmation dialog when switching a populated dashboard to panel view. */
  declare panelConfirm: PanelConfirm | null;
  /** Pairing this device, when the app on the hub served the page. */
  declare pairIssue: PairIssue;
  declare pairing: boolean;
  /** A code that was scanned and not used yet. */
  declare scanned: string;
  /**
   * The window is as narrow as a phone: there is nothing to arrange with. The edit mode and its panels are
   * hidden, not ended, with what was typed in them: a window can be narrow for a moment (an iPad that goes to the background).
   */
  declare phone: boolean;
  /** "Tegels breder of smaller": only on a phone, and gone when the window is wider or another screen opens. */
  declare sizing: boolean;
  /** A question before something is taken away; it keeps its text while the dialog fades out. */
  declare question: Question;
  declare asking: boolean;
  /** A theme being adjusted in the theme panel: the page shows it until it is saved or thrown away. */
  declare draftLook: ThemeFile | null;
  /** The panel with the look of the open dashboard. */
  declare boardLook: boolean;
  /** What the window for a photo is about: the dashboard that is open, one of its sections, or a room. */
  declare backdropOpen: BackdropOpen | null;
  /** The template that is written now, as it was opened: the same for as long as the window is open. */
  declare templateOpen: OpenTemplate | null;
  /** The window of that template is there and has the focus: what it was opened from is not to be seen, until just before it goes. */
  private declare templateUp: boolean;
  /** The window with the files of the house. `kind`: somebody asked for one of that kind; `done` gets it once, or null when nothing was chosen. */
  declare filesOpen: (FilesRequest & { done(ref: string | null): void }) | null;
  /** The first start of the hub, while it goes on; null: the dashboard. */
  declare onboarding: Progress | null;
  /** What the first start knows of the hub: the widgets it can fill, and whether it is dark there. */
  declare reads: { extras: Extra[]; sunDark: boolean | null };
  /** The dashboard comes in after the first start. */
  declare arriving: boolean;
  /** The pointer beside "Bewerken", after the first start. */
  declare pointing: boolean;
  /** Somebody read the tip about swiping, or swiped, since this page was loaded; what is kept on this phone counts too. */
  private declare swipeKnown: boolean;
  /** Whether swiping was switched on or off since this page was loaded; null: neither, and what is kept on this phone counts. */
  private declare swipeChoice: boolean | null;
  /** The same of colours that follow the sky or a lamp on this device. */
  private declare liveChoice: boolean | null;
  /** What somebody said this screen is since this page was loaded, null for a guess; undefined: nothing, and what is kept on this device counts. */
  private declare screenChoice: DeviceKind | null | undefined;
  /** The card "Verder inrichten"; null: this device has none. */
  declare next: NextState | null;
  /** The window of a step of that card. */
  declare nextDialog: 'pair' | 'away' | null;
  /** A message from a flow on the hub, until its time is over or somebody taps OK. */
  declare wallMessage: ShownMessage | null;
  /** A camera from a flow on the hub, until its time is over or somebody taps Close. */
  declare wallCamera: ShownCamera | null;
  /** What this device is called in the flow cards of the hub; null while the app on the hub has not said. */
  declare tabletName: string | null;
  private messageTimer: unknown = null;
  private cameraTimer: unknown = null;
  /** Hears of the device of the camera from a flow, while it stands. */
  private cameraHeard: { deviceId: string; stop: () => void } | null = null;
  /** Until when the screen stays on at night after the power button or a touch on a message, whatever else says. */
  private litUntil = 0;
  /** Until when the last message or camera that came keeps the screen on at night, while it stands. */
  private messageLitUntil = 0;
  private litTimer: unknown = null;
  private litTimerAt = 0;
  /** Whether a first start under way was looked for, after the page was loaded. */
  private progressRead = false;
  /** Paired on this page: whether it is the first start is decided as soon as the hub is known. */
  private justPaired = false;
  private arriveTimer: ReturnType<typeof setTimeout> | null = null;
  /** The tiles that were just added. */
  declare freshTiles: readonly string[];
  private freshTimer: unknown = null;
  /** The notice with "Ongedaan maken" that is on screen, and the step it is about. */
  private undoNotice: { step: number | null; message: SnackbarMessage } | null = null;
  /** How often a panel opened: what is typed in one opening is one step to undo. */
  private openings = 0;
  environment: AppEnvironment | null = null;
  /** Whether the page is inside a frame of another website; null: the app looks itself. */
  inFrame: boolean | null = null;
  /** Inside a frame: the app shows only how to open it, and starts nothing. Decided once, when first attached. */
  private framed: boolean | null = null;
  private framedT: Translate | null = null;

  private media = darkMedia();
  private narrow = phoneMedia();
  /** The panels that were open when the window became as narrow as a phone, and that only a wide one shows. */
  private hiddenPanels: readonly unknown[] = [];
  private stopNarrow: (() => void) | null = null;
  private appliedTheme: { theme: ThemeSettings; dark: boolean; density: ShownDensity; night: boolean; style: Style } | null = null;
  /** `#veilig` after the address: this load shows Rustig, whatever was chosen. */
  private readonly safe = typeof location !== 'undefined' && isSafeAddress(location.hash);
  /** What each always-Rustig element last got, so it is only set again when that changes. */
  private safeApplied = new WeakMap<HTMLElement, string>();
  private store!: Store;
  /** When tiles and sections are shown, and their colour at a limit; one for the house that is open. */
  private smart!: SmartClock;
  /** What the clock was last told to watch. */
  private smartLayout: HubLayout | null = null;
  private controller!: Controller;
  private wall!: Wall;
  /** What had the focus when the rest screen came; null: nothing, or something in a panel that closed. */
  private focusBefore: HTMLElement | null = null;
  private panelBefore = false;
  /** The hub has another version of the dashboard. */
  private outdated = false;
  private ctx!: UiContext;
  private started = false;
  private env!: AppEnvironment;
  private stopWatching: (() => void) | null = null;
  private stopCameras: (() => void) | null = null;
  private scripts!: WindowScripts;
  /** The windows: each is on the page from when it is first asked for. */
  private readonly windows = new OpenWindows(this, {
    scripts: () => this.scripts,
    setTimeout: (run, ms) => this.env.setTimeout(run, ms), clearTimeout: (handle) => this.env.clearTimeout(handle),
    front: () => this.inFront(), slow: (waiting) => this.sayWaiting(waiting), failed: (close) => { void this.windowFailed(close); },
  });
  /** That somebody waits for a window, as long as it is told. */
  private waitMessage: SnackbarMessage | null = null;
  /** What somebody asked for when this page was loaded anew for it, until the dashboard is there. */
  private again: Again | null = null;
  /** When this page was loaded anew for a window: not again and again. */
  private againAt: number | null = null;
  /** Stops fetching the windows quietly; null: it did not begin. */
  private stopFetching: (() => void) | null = null;
  /** The browser that was looked at for lists it kept by itself, and whether the window that asks about them is on the page. */
  private takesFrom: TakeFrom | null = null;
  private takes = false;
  /** The script of the first start was asked for beforehand, and it is being waited for. */
  private startAsked = false;
  private startComes = false;
  /** What lies over the page, and its steps in the history; new ones every time the app is put on the page. */
  private popups!: Popups;
  private popupHistory!: PopupHistory;
  private readonly popupViews = createPopupViews(() => ({ layout: this.state.layout, dashboard: this.state.dashboard, t: this.ctx.t }), () => this.store.getSnapshot());
  /** Whether the cameras of the page were told to stand still, and who hears of it. */
  private toldStill = false;
  private readonly stillHeard = new Set<() => void>();
  /** Whether the own widgets were told that the rest screen is there, and who hears of it. */
  private toldResting = false;
  private readonly restingHeard = new Set<() => void>();

  constructor() {
    super();
    adoptPageStyles();
    this.panel = 'none';
    this.editPanel = null;
    this.benchOpen = null;
    this.planEdit = null;
    this.freshTiles = [];
    this.sectionDialog = null;
    this.boardDialog = null;
    this.greetingOpen = null;
    this.valueOpen = null;
    this.panelConfirm = null;
    this.pairIssue = 'none';
    this.pairing = false;
    this.scanned = '';
    this.phone = this.narrow?.matches ?? false;
    this.sizing = false;
    this.question = { heading: '', text: '', ok: '', run: () => {} };
    this.draftLook = null;
    this.boardLook = false;
    this.backdropOpen = null;
    this.filesOpen = null;
    this.templateOpen = null;
    this.templateUp = false;
    this.asking = false;
    this.onboarding = null;
    this.reads = { extras: [], sunDark: null };
    this.arriving = false;
    this.pointing = false;
    this.swipeKnown = false;
    this.swipeChoice = null;
    this.liveChoice = null;
    this.screenChoice = undefined;
    this.next = null;
    this.nextDialog = null;
    this.wallMessage = null;
    this.wallCamera = null;
    this.tabletName = null;
    // The system turned light or dark: the document follows, and so do the sections with their own colour.
    if (this.media) watchSystemDark(this.media, () => { if (this.framed) { this.showFramed(); return; } this.appliedTheme = null; this.applyTheme(); this.requestUpdate(); });
  }

  /** What the hub said last of the widgets of other apps, by their reference. */
  /** The weather and the periods of energy of the hub, asked while something shows them. */
  private weatherSource!: ReadSource<Weather>;
  private calendarSource!: ReadSource<Calendar>;
  /** What the hub has for moods, Logic, who is home and the timeline; asked only while a widget of that kind listens. */
  private hubSources!: { moods: ReadSource<Mood[]>; variables: ReadSource<Variable[]>; people: ReadSource<Person[]>; timeline: ReadSource<Notice[]>; owners: ReadSource<{ id: string; name: string }[]> };
  private energySources!: Record<EnergyPeriod, ReadSource<EnergyReport>>;
  /** The calendar widget whose window is open. */
  private calendarOpen: WidgetTileSpec | null = null;
  /** The maintenance widget whose window is open. */
  private careOpen: WidgetTileSpec | null = null;
  /** The chart widget whose window is open. */
  private chartOpen: WidgetTileSpec | null = null;
  /** The moods widget whose window with all its moods is open. */
  private moodsOpen: WidgetTileSpec | null = null;
  /** The Logic widget whose window with all its variables is open. */
  private logicOpen: WidgetTileSpec | null = null;
  /** The Who's home widget whose window with everyone is open. */
  private peopleOpen: WidgetTileSpec | null = null;
  /** The timeline widget whose window with the last fifty is open. */
  private timelineOpen: WidgetTileSpec | null = null;
  /** The List whose whole list is open, by its tile, and whether what was ticked off is unfolded there. */
  private listOpen: { tileId: string; done: boolean } | null = null;
  /** The number of a variable asked for in its small window, and how that ends. */
  private numberAsk: { variable: Variable; done(value: number | null): void } | null = null;
  /** What the settings of a widget that were drawn read from the hub, and the listening to it meanwhile, so they follow. */
  private readsWanted = new Set<'moods' | 'variables' | 'people' | 'owners'>();
  private readsHeard = new Map<'moods' | 'variables' | 'people' | 'owners', () => void>();
  /** The values with history, for the settings of a chart, as last read; until then null, and when they cannot be read what to say. */
  private historyPicks: PickOption[] | string | null = null;
  private hadRoute = false;
  /** Fully Kiosk lets the page reach the light of the screen; null anywhere else. */
  private readonly fully = fullyOf(window);
  /** What this page is, for a panel over the whole screen: one object, so that nothing is drawn anew for it. */
  private readonly fullHere: NonNullable<MhDashboard['fullScreen']> = { safe: this.safe, fully: this.fully !== null, framesFully: FULLY_IN_FRAMES };
  /** Made when the app starts: it reads the brightness of before at once. */
  private screen!: ReturnType<typeof createScreen>;
  /** How the screen at night and the motion of own CSS hear of an alarm. */
  private alarmsHeard: (() => void)[] = [];
  /** A trial of switching the screen off. */
  private trial!: Trial;
  /** Whether what this device kept of a trial was compared with its settings, once they were read. */
  private triedRead = false;
  /** Whether it is dark outside at the hub, while light and dark follow the sun; null when that is not known. */
  private sunDarkNow: boolean | null = null;
  /** How the page hears of the weather for it, while it does. */
  private sunHeard: (() => void) | null = null;
  /** The hub that what the weather and energy show is of. */
  private readsOf: string | null = null;
  private appRows = new Map<string, AppWidgetRow>();
  private appRowsRead: Promise<unknown> | null = null;

  private async readAppWidgets(read: () => Promise<unknown>) {
    const list = await appWidgetList(read);
    if (list.widgets.length > 0) this.appRows = new Map(list.widgets.map((row) => [row.ref, row]));
    return list;
  }

  /** What tiles and windows get of the templates of the open house; new ones every time the app is put on the page. */
  private templates!: AppTemplates;
  private startTemplates(): void {
    const { env, store, controller } = this;
    const storage = safeStorage(() => window.localStorage);
    this.templates = createTemplates({
      library: env.templates ?? env.synced?.templates ?? createLocalTemplates(storage, window, this.gone.signal), storage,
      layout: () => this.state.layout, themeOf: (id) => controller.chosenLook(id).file.id, getDevice: (id) => store.getDevice(id), here: this.pictureHere,
      changed: () => { this.applyOwnCss(); this.requestUpdate(); },
    });
  }

  /** Letters, icons and shapes of the theme that is shown, on this page; new ones every time the app is put on the page. */
  private picks!: StylePicks;
  private cut: ShownPicks['shape'] = null;
  /** The theme that is shown lets the icons of what is on move. */
  private living = false;
  private startPicks(): void {
    this.picks = createStylePicks({ document, files: () => this.ctx.files, changed: () => this.requestUpdate() });
  }

  /** What tiles get of them; there is nothing of any theme on the safe page, with high contrast on this device, and before a hub is chosen. */
  private showPicks(): void {
    const { state: { look, phase }, draftLook } = this;
    const file = this.safe || look.device.helder || phase === 'connect' ? null : draftLook ?? this.chosenLook().file;
    const { style, shape } = this.picks.show(file);
    this.living = file !== null && this.styleFor(file).picks.living;
    setLiving(this.living);
    this.cut = shape;
    if (style !== this.ctx.style) this.ctx = { ...this.ctx, style };
  }

  /** What the theme panel gets of them, and for the pages about templates: as it was when the panel is closed, and another object only when something in it is another. */
  private panelPicks: PanelPicks = {};
  private panelTemplates: PanelTemplates | undefined;
  private panelFollow: Follow | null | undefined;
  private panelHouse: PanelHouse | undefined;
  private panelFrom: Record<'picks' | 'templates' | 'follow' | 'house', readonly unknown[]> = { picks: [], templates: [], follow: [], house: [] };
  private fillThemePanel(): void {
    if (this.panel !== 'theme') return;
    const { ctx, templates, state: { look, layout, board } } = this;
    const differs = (from: readonly unknown[], before: readonly unknown[]): boolean => from.some((what, at) => what !== before[at]);
    // the board is another one when a device came, went or is called something otherwise
    const picks = [layout, board, ctx.t];
    if (differs(picks, this.panelFrom.picks)) this.panelPicks = { iconsInUse: iconsInUse(layout, this.store, ctx.t), livingIcons: true };
    const { library, uses, cssAllowed } = templates;
    const slots = this.controller.status().canArrange === false ? null : layout.themeSlots ?? NO_SLOTS;
    const from = [library, library.list(), library.why(), library.where(), ctx, layout, slots];
    if (differs(from, this.panelFrom.templates)) {
      this.panelTemplates = {
        library, ctx, uses, cssAllowed, editor: true, ...(slots ? { slots } : {}),
        used: () => { const snapshot = this.store.getSnapshot(); return kindsOn(snapshot ? drawnSpecs(this.state.layout, snapshot, ctx.t.locale) : []); },
      };
    }
    const follow = [look, layout];
    if (differs(follow, this.panelFrom.follow)) this.panelFollow = this.followChosen();
    // what it says of the weather is of now, also when it was read before the panel opened
    const house = [ctx, slots, library.list(), this.weatherSource.get().value];
    if (differs(house, this.panelFrom.house)) {
      this.panelHouse = { ctx, weather: this.weatherSource.get().value, ...(slots ? { slots } : {}), lamps: (themeId) => templates.lampsOf(themeId).slots };
    }
    this.panelFrom = { picks, templates: from, follow, house };
  }

  // ----- the window in which a template is written -----

  /** Only over a dashboard, not on a tablet that is locked, and only for who may change something. */
  private mayWriteTemplates(): boolean {
    return this.started && this.state.phase !== 'connect' && this.onboarding === null && !this.state.wall.kiosk && this.state.look.role !== 'use';
  }

  /** It opens over what it was asked for from, which is there again when it closes. */
  private async openTemplate(open: OpenTemplate): Promise<void> {
    if (await this.leaveTemplate() && this.mayWriteTemplates()) this.templateOpen = open;
  }

  /** Closes it, once somebody said that what was changed may go; false: it stays, with all that is in it. */
  private async leaveTemplate(): Promise<boolean> {
    const open = this.templateOpen;
    if (!open) return true;
    const leaves = await (this.renderRoot.querySelector('mh-template-editor')?.leave() ?? true);
    if (leaves && this.templateOpen === open) this.closeTemplate();
    return leaves;
  }

  /** It closes without a question, and every tile is again as it is kept. */
  private closeTemplate(): void {
    if (!this.templateOpen) return;
    this.templateOpen = null;
    this.templateUp = false;
    this.templates.tryOut(null);
  }

  /** On how many tiles it is and what the dashboard looks like: the same for as long as nothing of it changes. */
  private templateFrom: readonly unknown[] = [];
  private templateNow: { tiles: number | null; look: TemplateLook } | null = null;
  private aboutTemplate({ id }: OpenTemplate): NonNullable<typeof this.templateNow> {
    const { templates: { library, uses }, state: { layout, look } } = this;
    const [style, seed, mode, unknown] = [this.shownStyle(), this.shownSeed(), this.shownMode(), library.why() !== null];
    const from = [id, library.list(), unknown, layout, look, style, seed, mode];
    if (!this.templateNow || from.some((what, at) => what !== this.templateFrom[at])) {
      this.templateFrom = from;
      const before = this.templateNow?.look;
      this.templateNow = { tiles: unknown ? null : uses().get(id) ?? 0, look: before?.style === style && before.seed === seed && before.mode === mode ? before : { style, seed, mode } };
    }
    return this.templateNow;
  }

  private renderTemplateEditor() {
    const { templateOpen: open, templates } = this;
    const about = open && this.aboutTemplate(open);
    return this.window('mh-template-editor', open !== null, () => this.closeTemplate(), (shown, close) => html`<mh-template-editor .ctx=${this.ctx} .library=${templates.library} ?open=${shown} .opened=${open} .tiles=${about?.tiles ?? null} .look=${about?.look ?? null}
      .cssAllowed=${templates.cssAllowed} ?useOnly=${this.state.look.role === 'use'} @template-draft=${(e: CustomEvent<{ draft: TemplateTry | null }>) => templates.tryOut(this.templateOpen && e.detail.draft)}
      @template-css=${this.onTemplateCss} @template-up=${() => { this.templateUp = this.templateOpen !== null; }} @close=${close}></mh-template-editor>`);
  }

  private readonly onTemplateEdit = (event: CustomEvent<OpenTemplate>): void => { void this.openTemplate(event.detail); };
  private readonly onTemplateCss = ({ detail: { id, css, on } }: CustomEvent<TemplateCssDetail>): void => this.templates.allowCss(id, css, on);

  /** Every change of a layout goes this way: a tile that is changed lets go of a template that was thrown away. */
  private edit(edit: LayoutEdit, group?: string): boolean {
    return this.controller.edit(this.templates.tidied(edit), group);
  }

  /** Which small panel this is was asked since the page was opened. */
  private panelAsked = false;
  /** The dashboard for a small panel it starts with is gone, for now or for good. */
  private panelLost = false;
  /** The own widgets of the open house: on the hub when it served this page, otherwise in this browser. */
  private widgetLibrary: WidgetLibrary | null = null;
  private readonly widgetFrom = (id: string): WidgetFrom | null => this.widgetLibrary?.from(id) ?? null;
  private declare stores: PageStores;

  /** Another number each time that something about the files can be answered otherwise. */
  private filesVersion = 0;
  /** The files of this page itself, for as long as those of the example house are shown. */
  private filesOutside: FilesContext | null = null;

  /** The files as every tile and panel gets them; when any answer can be another one, all of them are drawn again. */
  private filesFrom(source: FileSource): FilesContext {
    const files: FilesContext = { find: createFileLookup(source, () => this.safe), source, version: () => this.filesVersion };
    const isEmpty = (): boolean => source.view().files.length === 0;
    let empty = isEmpty();
    source.onChange(() => {
      const still = empty && isEmpty();
      empty = isEmpty();
      if (this.ctx.files?.source === source) this.showFiles(files, still);
    });
    return files;
  }

  /** `empty`: there was no file and there is none, so that no dashboard looks any different: only a window has something else to say. */
  private showFiles(own: FilesContext, empty = false): void {
    this.filesVersion += 1;
    // another object each time, for a panel that gets only the files
    const files = { ...own };
    if (empty && !this.windowOpen() && this.underFiles().every((window) => window === null)) this.ctx.files = files;
    else this.ctx = { ...this.ctx, files };
    for (const lights of [this.cssLights, this.themeLights, this.pageLights]) lights.again();
    this.requestUpdate();
  }

  /** In the example house there are files to try everything with; leaving it is the end of them. */
  private followDemo(): void {
    const { files } = this.ctx;
    if (!files || (this.state.phase === 'demo') === (this.filesOutside !== null)) return;
    const outside = this.filesOutside;
    this.filesOutside = outside ? null : files;
    if (outside) files.source.stop();
    this.showFiles(outside ?? this.filesFrom(createDemoFiles(files.source, { ...fileTools(), held: async () => heldByWidgets([this.state.layout]) })));
  }

  /** Makes the store and the controller from the environment, once, when the app is first attached. */
  private setup(): void {
    this.sunDarkNow = keptSun();
    this.insideStore = createInsideStore(safeStorage(() => window.localStorage), __APP_VERSION__);
    this.inside = this.insideStore.load();
    this.calmStore = createCalmStore(safeStorage(() => window.localStorage));
    this.calmKept = this.calmStore.load();
    const env = this.environment ?? browserEnvironment();
    this.env = env;
    this.scripts = env.windows ?? windowScripts();
    const again = againFrom(safeStorage(() => window.sessionStorage), Date.now());
    this.againAt = again?.at ?? null;
    this.again = again;
    this.screen = createScreen({
      fully: this.fully,
      kept: {
        get: () => safeStorage(() => window.localStorage).getItem(SCREEN_KEY),
        set: (value) => { const storage = safeStorage(() => window.localStorage); try { if (value === null) storage.removeItem(SCREEN_KEY); else storage.setItem(SCREEN_KEY, value); } catch { /* best effort */ } },
      },
      target: window,
      clock: { now: () => Date.now(), setTimeout: env.setTimeout, clearTimeout: env.clearTimeout },
      woken: () => this.screenWoken(),
    });
    this.trial = createTrial({
      now: () => Date.now(), setTimeout: env.setTimeout, clearTimeout: env.clearTimeout, target: window,
      keep: (tried) => this.keepTried(tried),
      ask: (seconds) => env.served?.wall?.tryOff(seconds) ?? Promise.resolve(null),
      changed: () => {
        // over: the silence starts anew, so that how it went can be read before the rest screen comes
        if (!this.trial.busy && this.wall.shown === 'none') this.wall.wake();
        this.requestUpdate();
      },
      isOn: () => this.screen.isOn(),
    });
    this.store = createStore(env.schedule);
    this.smart = createSmartClock({ store: this.store, t: () => this.ctx.t, screen: () => this.screenNow() });
    this.smart.subscribe(() => { void this.closeMenuOfNothing(); });
    // a device that comes or goes can change what is drawn, and so what is watched
    this.store.subscribeStructure(() => { this.popupViews.clear(); this.smartLayout = null; this.watchSmart(); });
    const translate = createSwitchableTranslate(resolveLanguage(null, env.browserLanguages));
    this.controller = createController({
      configStore: env.configStore,
      store: this.store,
      createRealClient: env.createRealClient,
      createDemoClient: env.createDemoClient,
      notify: (message) => this.notify(message),
      setTimeout: env.setTimeout,
      clearTimeout: env.clearTimeout,
      t: translate,
      browserLanguages: env.browserLanguages,
      mayArrange: () => env.served?.mayArrange() ?? env.synced?.mayArrange() ?? true,
      ...(env.served?.canViewCameras ? { canViewCameras: () => env.served!.canViewCameras!() } : {}),
      served: env.served !== undefined,
      ...(env.looksStore ? { looksStore: env.looksStore } : {}),
      ...(env.followStore ? { followStore: env.followStore } : {}),
      lostThemes: () => this.themesLost,
      ...(env.served ? { lookRole: () => env.served!.knownRole() } : env.synced ? { lookRole: () => env.synced!.knownRole() } : {}),
      ...(env.served?.sendLooks ? { sendLooks: (ops: LookOp[]) => env.served!.sendLooks!(ops) } : env.synced ? { sendLooks: (ops: LookOp[]) => env.synced!.sendLooks(ops) } : {}),
      away: env.synced !== undefined,
      givenByHub: () => shared?.givenByHub?.() ?? false,
    });
    // what is shared with the app on the hub: on a page the hub served, or on a page with a key that is paired with it
    const shared = env.served ?? env.synced;
    shared?.onLooks?.((doc) => this.controller.adoptHubLooks(doc));
    shared?.onLooksRefused?.(() => this.notify({ text: this.ctx.t('notify.looksRefused'), icon: 'info' }));
    shared?.onLooksTooBig?.(() => { if (!this.taking) this.notify({ text: this.ctx.t('notify.looksTooBig'), icon: 'warning' }); });
    shared?.onConflict(() => this.notify({ text: this.ctx.t('notify.conflict'), icon: 'info' }));
    env.synced?.onUnsaved(() => this.notify({ text: this.ctx.t('notify.saveLater'), icon: 'cloud_off' }));
    // what the door says of the hub shows in the settings
    for (const type of ['open', 'lost', 'role'] as const) env.synced?.link.on(type, () => this.requestUpdate());
    env.synced?.onUnpaired((by) => {
      // the copy here is its own from now on; the page starts anew without the hub's dashboards, and says why when the hub did it
      if (by === 'hub') try { window.sessionStorage.setItem(AWAY_GONE_KEY, '1'); } catch { /* best effort */ }
      this.reloadForgotten();
    });
    env.served?.onUnpaired?.(() => { void this.forgetStores(); });
    env.synced?.onRefused((why) => this.notify({ text: this.ctx.t(why === 'too-big' ? 'sync.tooBig' : why === 'format' ? 'sync.updateApp' : why === 'at-home' ? 'sync.atHome' : 'sync.refused'), icon: 'error' }));
    this.scanned = env.served?.scanned() ?? '';
    env.served?.onScanned((code) => {
      if (this.state?.phase === 'dashboard') return;
      this.scanned = code;
      this.pairIssue = 'none';
    });
    env.served?.onNight((flow) => this.wall.setFlow(flow));
    env.served?.wall?.onAction((action) => this.wallAction(action));
    env.served?.wall?.onName((name) => { this.tabletName = name; });
    env.served?.onNewBuild(() => {
      this.outdated = true;
      this.requestUpdate();
    });
    env.served?.onUnsaved(() => this.notify({ text: this.ctx.t('notify.saveLater'), icon: 'cloud_off' }));
    this.stopCameras = env.served?.onCameras?.((allowed) => {
      if (!allowed && this.state?.openDeviceId) {
        const device = this.store.getDevice(this.state.openDeviceId);
        if (device && cameraOf(device)) this.controller.closeDevice();
      }
      // a camera from a flow goes at once, with its picture
      if (!allowed && this.wallCamera) void this.closeCamera(false);
      this.requestUpdate();
    }) ?? null;
    this.state = this.controller.getState();
    this.wall = createWall({
      target: window, now: () => Date.now(), setTimeout: env.setTimeout, clearTimeout: env.clearTimeout,
      settings: () => this.state.wall, allowed: () => this.mayRest(),
      began: () => this.beginRest(), ended: (kind) => { void this.endRest(kind); }, update: () => this.requestUpdate(),
    });
    const sight = {
      visible: () => document.visibilityState !== 'hidden',
      onVisible: (fn: () => void) => {
        const seen = (): void => { if (document.visibilityState !== 'hidden') fn(); };
        document.addEventListener('visibilitychange', seen);
        return () => document.removeEventListener('visibilitychange', seen);
      },
      setTimeout: env.setTimeout, clearTimeout: env.clearTimeout, now: () => Date.now(),
    };
    this.weatherSource = createReadSource({ ...sight, read: () => this.controller.readWeather(), parse: readWeather, everyMs: READ_EVERY_MS.weather });
    // paired from outside, the calendar comes through the door of the app
    this.calendarSource = createReadSource({ ...sight, read: () => (env.synced ? env.synced.readCalendar() : this.controller.readCalendar()), parse: readCalendar, everyMs: READ_EVERY_MS.calendar });
    const energySource = (period: EnergyPeriod) => createReadSource({
      ...sight, read: () => this.controller.readEnergy(period), parse: readEnergyReport, everyMs: READ_EVERY_MS[period], period: energyPeriodClock(period),
    });
    this.energySources = { day: energySource('day'), week: energySource('week'), month: energySource('month') };
    // paired from outside: who is home through the door when the key may not; moods, Logic and the timeline never
    const key = (right: WidgetRight, read: () => Promise<unknown>) => ({ may: () => !(this.controller.status().missingWidgets ?? []).includes(right), read });
    const synced = env.synced;
    const keyOnly = (right: WidgetRight, read: () => Promise<unknown>) => (): Promise<unknown> => (synced ? homeOnly(key(right, read)) : read());
    // who is home and what happened, of before a right was taken away, are not shown any more
    const hub = { ...sight, dropRefused: true };
    this.hubSources = {
      moods: createReadSource({ ...hub, read: keyOnly('readMoods', () => this.controller.readMoods()), parse: moodsFrom, everyMs: READ_EVERY_MS.moods }),
      variables: createReadSource({ ...hub, read: keyOnly('readLogic', () => this.controller.readVariables()), parse: variablesFrom, everyMs: READ_EVERY_MS.variables }),
      people: createReadSource({
        ...hub, parse: usersFrom, everyMs: READ_EVERY_MS.people,
        read: () => (synced ? peopleAway(key('readUsers', () => this.controller.readPeople()), () => synced.readPeople()) : this.controller.readPeople()),
      }),
      timeline: createReadSource({ ...hub, read: keyOnly('readNotifications', () => this.controller.readTimeline()), parse: notificationsFrom, everyMs: READ_EVERY_MS.timeline }),
      // who sends to the timeline, only for its settings
      owners: createReadSource({ ...hub, read: keyOnly('readNotifications', () => this.controller.readTimelineOwners()), parse: ownersFrom, everyMs: READ_EVERY_MS.timeline }),
    };
    this.hearAlarms();
    const under: Pick<CameraAccess, 'still' | 'onStill'> = {
      still: () => this.popups.isOpen,
      onStill: (listener) => { this.stillHeard.add(listener); return () => { this.stillHeard.delete(listener); }; },
    };
    const camera: CameraAccess = env.served !== undefined
      ? {
        ...under,
        mode: 'served',
        allowed: () => env.served!.canViewCameras?.() ?? false,
        onAllowed: (listener) => env.served!.onCameras?.(listener) ?? (() => {}),
        paused: () => this.wall.shown !== 'none' || this.controller.status().route === null,
      }
      : {
        ...under,
        mode: 'blob',
        allowed: () => this.state.phase !== 'connect' && !this.state.missing.includes('readDevices'),
        onAllowed: (listener) => {
          let last = this.state.phase !== 'connect' && !this.state.missing.includes('readDevices');
          return this.controller.subscribe(() => {
            const next = this.state.phase !== 'connect' && !this.state.missing.includes('readDevices');
            if (next !== last) {
              last = next;
              listener(next);
            }
          });
        },
        paused: () => this.wall.shown !== 'none' || this.controller.status().route === null,
        fetchBlob: (deviceId, imageId, options) => this.controller.readCameraImage(deviceId, imageId, options),
      };
    this.ctx = { store: this.store, t: createTranslate(this.state.language.active), actions: this.controller.actions, status: () => this.controller.status(), busy: (id) => this.controller.busy(id), history: this.controller.history, smart: this.smart, camera,
      names: () => this.state.layout.names,
      files: this.filesFrom(env.files ?? createNoFiles()),
      box: { ...PLAIN_BOX, report: this.reportInside },
      popups: { name: (target) => this.popupViews.find(target)?.name ?? null, open: (target) => this.openPopup(target), rooms: () => this.state.roomsOpen === 'popup' },
      plans: this.plansHere(),
      widgets: { boards: () => this.places().filter(({ id }) => !this.isPanel(id)).map(({ id, name, icon }) => ({ id, name, icon })), openBoard: (id) => this.navigate(`board:${id}`), own: () => this.widgetLibrary?.list() ?? [], safe: () => this.safe,
        // paired from outside: own widgets are only changed at home
        ownAtHomeOnly: () => env.synced !== undefined,
        ownLatest: () => (env.served?.can?.()?.includes('widgets-2') === false ? 1 : 2),
        ownPlaced: (id) => this.placesOf(id),
        // whatever is taken in is from somebody else
        held: (id) => heldHere(this.fully !== null, id === undefined ? 'other' : this.widgetLibrary?.from(id) ?? null),
        faces: () => this.widgetLibrary?.faces() ?? {},
        facesHeld: () => facesHeldHere(this.fully !== null),
        canDraw: () => (env.served ? env.served.can?.()?.includes('faces') === true : !env.synced),
        resting: () => this.wall.shown !== 'none',
        used: () => this.wall.used(),
        onResting: (listener) => { this.restingHeard.add(listener); return () => { this.restingHeard.delete(listener); }; },
        ask: (deviceId, capabilityId, value, widgetName) => this.askForWidget(deviceId, capabilityId, value, widgetName),
        ...(env.served?.appWidgets ? {
          apps: () => this.readAppWidgets(env.served!.appWidgets!),
          appRow: (ref) => (this.appRowsRead ??= this.readAppWidgets(env.served!.appWidgets!)).then(() => this.appRows.get(ref)),
          appApi: (ref, method, path, body) => appWidgetCall(env.served!.appWidgetApi, ref, method, path, body),
        } : {}),
        ...(env.served?.appLive ? { live: (ref, listener) => env.served!.appLive!(ref, listener) } : {}),
        // paired from outside: the widgets of apps that stand, through the door, their pages straight from the cloud of the hub
        ...(!env.served && env.synced ? {
          appRow: (ref) => env.synced!.appRow(ref),
          appApi: (ref, method, path, body) => env.synced!.appApi(ref, method, path, body),
          live: (ref, listener) => env.synced!.live(ref, listener),
          appPage: (ref, instanceId) => env.synced!.appPage(ref, instanceId),
          onAppPage: (listener) => env.synced!.onCan(listener),
        } : {}),
        weather: this.weatherSource, energy: (period) => this.energySources[period], ...this.hubSources,
        calendar: this.calendarSource, openCalendar: (spec) => { this.calendarOpen = spec; this.requestUpdate(); },
        openCare: (spec) => { this.careOpen = spec; this.requestUpdate(); },
        openChart: (spec) => { this.chartOpen = spec; this.requestUpdate(); },
        setMood: (mood, { held }) => this.setMoodForWidget(mood, held),
        openMoods: (spec) => { this.moodsOpen = spec; this.requestUpdate(); },
        setVariable: (variable, value) => this.setVariableForWidget(variable, value),
        askNumber: (variable) => this.askNumber(variable),
        openLogic: (spec) => { this.logicOpen = spec; this.requestUpdate(); },
        openPeople: (spec) => { this.peopleOpen = spec; this.requestUpdate(); },
        openTimeline: (spec) => { this.timelineOpen = spec; this.requestUpdate(); } } };
    this.stores = createPageStores({
      ...sight, shelf: env.stores, layout: () => this.state.layout, widgets: () => this.widgetLibrary?.list() ?? [], edit: (edit) => this.edit(edit),
      ...(env.served ? { served: env.served.stores ?? null } : {}),
      // a page of before it was paired through the door has no stores there
      ...(env.synced?.stores ? { synced: { hub: env.synced.homeyId, way: env.synced.stores } } : {}),
    });
    // at home it is the hub that says whom this device is paired with
    if (!env.served) this.stores.keepOnly(env.synced?.homeyId ?? null);
    this.widgetLibrary = env.served?.widgets ?? env.synced?.widgets ?? createLocalWidgets(safeStorage(() => window.localStorage), () => this.controller.hubId(), window, this.gone.signal);
    this.widgetLibrary.subscribe(() => {
      // before any tile of it draws the version that came
      this.stores.widgetsChanged();
      // a tile that stands there hears of a widget that came, changed or went only when it is drawn again
      this.renew();
    });
    if (env.served) this.next = readNext(this.kept(NEXT_KEY));
    document.documentElement.lang = this.state.language.active;
    this.sayAwayGone();
    this.controller.subscribe(() => {
      this.state = this.controller.getState();
      this.watchThemes();
      this.watchSmart();
      // the hub came, or came back: what is shown of it is asked again. Its route is there a moment before it can be asked for anything
      const route = this.state.route !== null && this.state.phase !== 'connecting';
      const reads = [this.weatherSource, this.calendarSource, ...Object.values(this.energySources), ...Object.values(this.hubSources)];
      // what is known of one hub is never shown as of the next
      if (this.state.hubId !== this.readsOf) {
        for (const source of reads) source.clear();
        this.closeWidgetWindows();
      } else if (route && !this.hadRoute) for (const source of reads) source.refresh();
      this.readsOf = this.state.hubId;
      this.hadRoute = route;
      const pairedWith = env.served?.pairedWith?.();
      if (pairedWith !== undefined) this.stores.keepOnly(pairedWith);
      this.followStores();
      // a device that is paired has no use for it
      if (this.state.phase === 'dashboard') this.scanned = '';
      this.followOnboarding();
      this.openAgain();
      this.followPanel();
      this.followLanguage(this.state.language.active);
      // Leaving the dashboard (a rejected key, another key or hub) closes its panels too.
      if (this.state.phase === 'connect') {
        this.panel = 'none';
        this.editPanel = null;
        this.benchOpen = null;
        this.planEdit = null;
        this.sectionDialog = null;
        this.boardDialog = null;
        this.panelConfirm = null;
        this.backdropOpen = null;
        this.asking = false;
        this.closeWidgetWindows();
      }
      this.closeStale();
    });
  }

  /** The pop-ups, the windows of widgets, the files, the question for a number and the values with history are of the hub they were opened on. */
  private closeWidgetWindows(): void {
    void this.popups.closeAll();
    this.closeFiles();
    [this.careOpen, this.chartOpen, this.moodsOpen, this.logicOpen, this.peopleOpen, this.timelineOpen] = [null, null, null, null, null, null];
    this.closeList();
    this.numberAsk?.done(null);
    this.historyPicks = null;
  }

  // ----- what widgets keep, and lists -----

  /** The stores of the hub that is shown. The widgets on the page hear of others only when they are drawn again. */
  private followStores(): void {
    if (!this.isConnected) return this.stores.follow(null);
    this.stores.follow(this.state.phase === 'connect' ? null : this.state.hubId);
    const stores = this.stores.client();
    const { stores: before, ...widgets } = this.ctx.widgets!;
    if ((before ?? null) === stores) return;
    this.ctx = { ...this.ctx, widgets: { ...widgets, ...(stores ? { stores } : {}) } };
  }

  /** The pairing is over: the page lets go of what is of the hub, and so does the browser. Null when there was nothing. */
  private forgetStores(): Promise<void> | null {
    const forgotten = this.stores.forget(async () => {
      await this.updateComplete;
      await this.renderRoot.querySelector('mh-take-lists')?.updateComplete;
    });
    this.followStores();
    this.requestUpdate();
    return forgotten;
  }

  /** The page starts anew without the hub, once nothing of its stores is left in the browser. */
  private reloadForgotten(): void {
    const forgotten = this.forgetStores();
    if (forgotten) void forgotten.then(() => this.reloadPage());
    else this.reloadPage();
  }

  /** What the lists were drawn for: whether one can be set up from its menu, and whether this is a wall tablet. */
  private listsFor = '';

  /** The windows and the menu of lists; they are drawn again when what they may do here changes. */
  private followLists(): void {
    const { canArrange, kiosk, wall } = this.controller.status();
    const settings = canArrange !== false && !kiosk && !this.phone;
    const next = JSON.stringify([settings, kiosk, wall]);
    if (next === this.listsFor) return;
    this.listsFor = next;
    this.ctx = { ...this.ctx, widgets: { ...this.ctx.widgets!, lists: {
      open: (spec, how) => { this.listOpen = { tileId: spec.id, done: how?.done === true }; this.requestUpdate(); },
      menu: (anchor, label, groups) => this.askMenu(anchor, label, groups),
      tell: (message) => this.tellOnce(message),
      ...(settings ? { settings: (spec: WidgetTileSpec) => this.setUpTile(spec.id) } : {}),
    } } };
  }

  /** What was told last for a list, and when. */
  private toldList = { text: '', at: Number.NEGATIVE_INFINITY };

  /** A list that is there twice, as on its tile and in the window over it, says everything twice. */
  private tellOnce(message: SnackbarMessage): void {
    const { text, at } = this.toldList;
    const now = Date.now();
    if (message.text === text && now >= at && now - at < TOLD_TWICE_MS) return;
    this.toldList = { text: message.text, at: now };
    this.notify(message);
  }

  private get floatMenu(): MhFloatMenu | null {
    return this.renderRoot.querySelector('mh-float-menu');
  }

  /** What the menu over the page hangs from, since it was opened last. */
  private menuAt: HTMLElement | null = null;

  private askMenu(anchor: HTMLElement, label: string, groups: MenuGroup[]): Promise<string | null> {
    this.menuAt = anchor;
    return this.floatMenu?.ask(anchor, label, groups) ?? Promise.resolve(null);
  }

  /** The menu with all that a tile does, or with the choices of a control on it. The tile itself does what is chosen. */
  private async onTileMenu({ anchor, label, items, choose }: TileMenuDetail): Promise<void> {
    const id = await this.askMenu(anchor, label, [{ kind: 'items', id: 'tile', title: '', items }]);
    if (id !== null) choose(id);
  }

  private closeList(): void {
    this.floatMenu?.dismiss();
    this.listOpen = null;
    this.requestUpdate();
  }

  /** A tile of any dashboard, as it is stored, with the dashboard it is on. */
  private placeOfTile(tileId: string): { dashboardId: string; tile: TileLayout } | null {
    for (const { id, sections } of this.state.layout.dashboards) {
      const tile = sections?.flatMap((section) => section.tiles).find((one) => one.id === tileId);
      if (tile) return { dashboardId: id, tile };
    }
    return null;
  }

  /** The widget whose whole list is open, as it is on its dashboard now. */
  private listSpec(): WidgetTileSpec | null {
    const spec = this.listOpen ? this.placeOfTile(this.listOpen.tileId)?.tile.spec : undefined;
    return spec?.kind === 'widget' ? spec : null;
  }

  /** The edit mode, with the settings of this tile open, on the dashboard that has it. */
  private setUpTile(tileId: string): void {
    this.closeList();
    this.afterPopups(() => {
      const place = this.placeOfTile(tileId);
      if (!place) return;
      if (place.dashboardId !== this.state.boardId) this.controller.openBoard(place.dashboardId);
      this.controller.setEditing(true);
      if (this.state.editing) this.openEditPanel({ kind: 'tile', tileId });
    });
  }

  /** A store that was opened from the settings of a tile, perhaps after they were closed: it goes to that tile as it is now. */
  private setStore(tileId: string, store: string): void {
    const place = this.placeOfTile(tileId);
    const spec = place?.tile.spec;
    if (!place || spec?.kind !== 'widget') return;
    this.edit({ type: 'set-tile', dashboardId: place.dashboardId, tileId, patch: { spec: { ...spec, settings: { ...spec.settings, store } } } });
  }

  /** The parts that open by themselves and tell nobody: what is counted of them is counted again when they do. */
  private readonly watchedOpen = new WeakSet<Element>();
  private watchOpen(): void {
    for (const element of this.renderRoot.querySelectorAll<MhFloatMenu | MhTakeLists>('mh-float-menu, mh-take-lists')) {
      if (this.watchedOpen.has(element)) continue;
      this.watchedOpen.add(element);
      let { open } = element;
      element.addController({ hostUpdated: () => {
        if (element.open === open) return;
        open = element.open;
        this.requestUpdate();
      } });
    }
  }

  /** Whether the lists that this browser kept by itself are asked about. */
  private get takingLists(): boolean {
    return this.renderRoot.querySelector('mh-take-lists')?.open ?? false;
  }

  /** When it was told how a slider is held. */
  private hintedAt = Number.NEGATIVE_INFINITY;

  /** A finger tapped a slider or swiped along it: nothing happened, so it is told why. Not again and again. */
  private hintHold(): void {
    const age = Date.now() - this.hintedAt;
    if (age >= 0 && age < HOLD_HINT_EVERY_MS) return;
    // what is there to choose stays
    const bar = this.renderRoot.querySelector<MhSnackbar>('mh-snackbar');
    if (bar?.open && bar.message?.action) return;
    this.hintedAt = Date.now();
    this.notify({ text: this.ctx.t('notify.holdSlider'), icon: 'touch_app' });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.framed ??= this.inFrame ?? isFramed(window);
    if (this.framed) { this.showFramed(); return; }
    const first = !this.started;
    this.gone = new AbortController();
    if (first) {
      this.addEventListener('hold-hint', () => this.hintHold());
      this.addEventListener('confirm-danger', (event) => this.askDanger((event as CustomEvent<DangerDetail>).detail));
      this.addEventListener('tile-flow', (event) => this.tileFlow((event as CustomEvent<FlowTapDetail>).detail));
      this.addEventListener('tile-menu', (event) => { void this.onTileMenu((event as CustomEvent<TileMenuDetail>).detail); });
      this.addEventListener('pick-file', (event) => this.onPickFile(event as CustomEvent<PickFileDetail>));
      this.addEventListener('open-backdrop', (event) => this.onOpenBackdrop((event as CustomEvent<{ kind: 'board' } | { kind: 'section'; sectionId: string }>).detail));
      this.addEventListener('open-files', (event) => this.onOpenFiles((event as CustomEvent<Partial<FilesRequest> | null>).detail));
      this.started = true;
      this.setup();
    }
    this.startLive();
    this.startPopups();
    this.startTemplates();
    this.startPicks();
    // all of it was taken off the page with the app
    this.requestUpdate();
    this.stopPhotos = onPhotoGround(this.hearColours);
    this.followStores();
    if (first) void this.controller.start();
    if (this.narrow) {
      const { narrow } = this;
      const follow = (): void => {
        this.phone = narrow.matches;
        if (!this.phone) this.sizing = false;
        this.hiddenPanels = this.phone ? [this.panel === 'wall' && this.handheld ? this.panel : null, this.editPanel?.kind === 'own' ? null : this.editPanel, this.backdropOpen?.kind === 'room' ? null : this.backdropOpen] : [];
      };
      follow();
      this.stopNarrow = watchPhone(narrow, follow);
    }
    const lookAgain = (): void => { if (this.screenNow() !== this.screenWas) this.requestUpdate(); };
    lookAgain();
    watchTouch(lookAgain, this.gone.signal);
    this.stopWatching = this.env.watchStored?.(() => { void this.controller.reloadStored(); }) ?? null;
    this.wall.start();
    if (this.restedBefore() || this.startsDark()) this.wall.restNow();
  }

  /** The clock watches the tiles and sections of the layout that is open, as they are drawn now. */
  private watchSmart(): void {
    if (!this.state || this.state.layout === this.smartLayout) return;
    this.smartLayout = this.state.layout;
    this.smart.watch(smartWatch(this.state.layout, this.store.getSnapshot()));
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.framed) return;
    this.gone.abort();
    this.faces = null;
    this.stopFetching?.();
    this.stopFetching = null;
    this.closeTemplate();
    this.templates.stop();
    this.picks.stop();
    setLiving(false);
    this.stopLive();
    this.closeFiles();
    void this.popups.closeAll();
    this.popups.dispose();
    this.popupHistory.dispose();
    this.followStores();
    if (this.draftTimer !== null) clearTimeout(this.draftTimer);
    this.draftTimer = null;
    if (this.arriveTimer !== null) clearTimeout(this.arriveTimer);
    this.arriveTimer = null;
    this.arriving = false;
    if (this.insideFrame !== null) cancelAnimationFrame(this.insideFrame);
    [this.insideTold, this.insideFrame] = [[], null];
    this.stopFrames();
    if (this.messageTimer !== null) this.env.clearTimeout(this.messageTimer);
    this.messageTimer = null;
    if (this.cameraTimer !== null) this.env.clearTimeout(this.cameraTimer);
    this.cameraTimer = null;
    this.hearCamera(null);
    this.stopRoom();
    if (this.litTimer !== null) this.env.clearTimeout(this.litTimer);
    [this.litTimer, this.litTimerAt] = [null, 0];
    this.screen.stop();
    this.wall.stop();
    this.stopWatching?.();
    this.stopWatching = null;
    this.stopCameras?.();
    this.stopCameras = null;
    this.stopNarrow?.();
    this.stopNarrow = null;
    this.stopPhotos?.();
    this.stopPhotos = null;
    setPictures(new Map(), null);
  }

  /**
   * Another language: a new context, so every part draws its texts again, and the page's lang for screen readers.
   * The store, the actions and the connection stay as they are.
   */
  private followLanguage(active: Language): void {
    if (this.ctx.t.language === active) return;
    this.ctx = { ...this.ctx, t: createTranslate(active) };
    document.documentElement.lang = active;
  }

  /** The owner's choice, or the sizes of a phone in a narrow window. */
  private shownDensity(): ShownDensity {
    return this.phone ? 'phone' : this.state.theme.density;
  }

  protected override willUpdate(): void {
    if (!this.asking) this.endQuestion();
    // an adjustment that was not saved is shown only while the theme panel is open on a dashboard, or the window with the files over it
    const phase = this.state?.phase;
    // kiosk mode switched on, also in another tab: the theme and the settings are not for this tablet
    if (this.state?.wall.kiosk && (this.panel === 'theme' || this.panel === 'settings')) this.panel = 'none';
    if (this.state?.wall.kiosk) this.benchOpen = this.planEdit = null;
    if (this.backdropOpen && !this.mayChoosePhotos()) this.backdropOpen = null;
    if (this.templateOpen && !this.mayWriteTemplates()) this.closeTemplate();
    if (this.filesOpen && (!this.mayOpenFiles() || this.underFiles().some((what, at) => what !== this.filesOver[at]))) this.closeFiles();
    if (this.draftLook && ((this.panel !== 'theme' && this.draftOver === null) || (phase !== 'dashboard' && phase !== 'demo'))) this.preview(null);
    // what may be at rest follows from everything that is shown
    if (!this.started) return;
    this.followDemo();
    // tiles made wider or narrower where that cannot be shown: it ends, and does not come back by itself later
    if (this.sizing && !this.canSize()) this.sizing = false;
    this.followScreen();
    this.followRoom();
    this.followLists();
    // arranging is done on the page itself, also when it is there again after a window that was narrow for a moment
    if (this.state.editing && !this.phone) void this.popups.closeAll();
    this.wall.changed();
    const { plans } = this.ctx;
    if (plans && plans.calm !== this.nightNow) this.ctx = { ...this.ctx, plans: { ...plans, calm: this.nightNow } };
    if (this.outdated) this.loadAnew();
  }

  /** The kind of screen that everything was drawn for last. */
  private screenWas: ScreenKind | null = null;

  /**
   * What is shown on some kinds of screen only, and what a photo is chosen for here: another object only when that changes,
   * so nothing is drawn again for nothing.
   */
  private followScreen(): void {
    const kind = this.screenNow();
    if (kind !== this.screenWas) {
      this.screenWas = kind;
      this.smart.refresh();
    }
    const { screen: was } = this.ctx;
    const screen = { wall: kind === 'wall', phone: this.phone || kind === 'phone' };
    if (was?.wall !== screen.wall || was.phone !== screen.phone) this.ctx = { ...this.ctx, screen };
  }

  /** Which floor plans are a list here: kept by this device, for the dashboards are everybody's. */
  private plansHere(): PlanContext {
    let kept: unknown = null;
    try { kept = JSON.parse(this.kept(PLAN_LISTS_KEY) ?? 'null'); } catch { /* nothing that can be read */ }
    const lists = new Set(Array.isArray(kept) ? kept.filter((id) => typeof id === 'string') : []);
    return {
      calm: false,
      asList: (id) => lists.has(id),
      setList: (id, on) => {
        if (on) lists.add(id);
        else lists.delete(id);
        this.keep(PLAN_LISTS_KEY, lists.size > 0 ? JSON.stringify([...lists]) : null);
        // the same section can stand on the page and in the window over it
        this.ctx = { ...this.ctx };
        this.requestUpdate();
      },
    };
  }

  // ----- the files of the house -----

  /** The windows that the one with the files can lie over, as they were when it opened. */
  private filesOver: readonly unknown[] = [];

  /** What stands open under the window with the files: when any of it goes, nobody waits for a file any more. */
  private underFiles(): readonly unknown[] {
    return [this.panel === 'none' ? null : this.panel, this.editPanel, this.planEdit, this.boardLook || null, this.backdropOpen, this.sectionDialog, this.boardDialog, this.templateOpen];
  }

  /** Only over a dashboard, and not on a tablet that is locked. */
  private mayOpenFiles(): boolean {
    return this.started && this.state.phase !== 'connect' && this.onboarding === null && !this.state.wall.kiosk;
  }

  private openFiles(open: NonNullable<MhApp['filesOpen']>): void {
    this.closeFiles();
    this.filesOver = this.underFiles();
    this.filesHalf = this.draftLook !== null;
    this.filesOpen = open;
  }

  /** The only way it closes, whatever closes it: whoever asked for a file gets one answer. */
  private closeFiles(ref: string | null = null): void {
    const open = this.filesOpen;
    this.filesOpen = null;
    this.previewFiles(null);
    open?.done(ref);
  }

  /** The window with the files lies over a theme that is only half made. */
  private filesHalf = false;
  /** What was shown when that window began to try something out; null while it does not. */
  private draftOver: { file: ThemeFile | null; cssFrom: CssFrom; how: DraftHow } | null = null;
  /** What that window tries out; null: what was there before it, precisely as it was. */
  private previewFiles(file: ThemeFile | null, cssFrom: CssFrom = 'other'): void {
    const before = this.draftOver;
    if (file === null && before === null) return;
    this.draftOver = file === null ? null : before ?? { file: this.draftLook, cssFrom: this.draftCssFrom, how: this.draftHow };
    this.draftCssFrom = file === null ? before!.cssFrom : cssFrom;
    this.preview(file ?? before!.file, file ? {} : before!.how);
  }

  /** Somebody asks for a file. Without a window for it the event goes on as it was, and that is the answer "none". */
  private onPickFile(event: CustomEvent<PickFileDetail>): void {
    if (!this.mayOpenFiles()) return;
    event.preventDefault();
    this.openFiles({ start: 'list', ...event.detail });
  }

  private onOpenFiles(detail: Partial<FilesRequest> | null): void {
    if (!this.mayOpenFiles()) return;
    const start = detail?.start;
    this.openFiles({ kind: null, start: start === 'photo' || start === 'tidy' ? start : 'list', done: () => {} });
  }

  /** Where files are used, as far as this page can see: also in the theme that is being tried out. The same list for as long as nothing of it changes. */
  private usesFrom: readonly unknown[] = [];
  private usesNow: readonly FoundUse[] = [];
  private readonly fileUses = (): readonly FoundUse[] => {
    const { ctx: { t, files }, state: { layout, board, look: { themes } } } = this;
    const { items } = this.templates.library.list();
    // what the window with the files tries out is of that window alone
    const draftLook = this.draftOver ? this.draftOver.file : this.draftLook;
    // the files of a browser are there for every hub it has a key for; the board is another one when the hub calls something otherwise
    const apart = files?.source.where === 'browser' && !files.source.demo;
    const from = [themes, draftLook, layout, board, t, apart, items];
    if (from.some((what, at) => what !== this.usesFrom[at])) {
      this.usesFrom = from;
      const layouts = apart ? [layout, ...this.controller.otherLayouts()] : [layout];
      this.usesNow = [
        ...themeUses(draftLook ? [...themes, draftLook] : themes), ...layouts.flatMap((one) => this.photoUses(one)), ...widgetUses(layouts, t, (ref) => this.ownWidgetName(ref) || undefined),
        ...templateFileUses(items, (text) => templateName(text, t), t),
      ];
    }
    return this.usesNow;
  };

  private photoUses(layout: HubLayout): FoundUse[] {
    const { t } = this.ctx;
    const zones = layout === this.state.layout ? this.store.getSnapshot()?.zones : undefined;
    return layoutFileUses(layout, layoutNames(layout, zones ?? null, t), t);
  }

  /**
   * Every theme of the house that names a file by a name of before names it by that of now, from where it came and as chosen
   * as it was; and so do its templates, and every place on the dashboards, which is one step to undo however many names it had.
   */
  private async useNewName({ name, done }: UseNameDetail): Promise<void> {
    const { newNameEdits, templatesWithNewName, themesWithNewName } = await import('../model/file-changes');
    const { look, layout } = this.state;
    const file = this.ctx.files?.source.view().files.find((one) => one.name === name);
    const { t } = this.ctx;
    if (!file) { done([]); return; }
    const themes = themesWithNewName(look, file).filter((theme) => this.controller.saveTheme(theme, look.cssFrom?.[theme.id], false)).map((theme) => themeName(theme, t));
    const places = this.photoUses(layout).filter(({ ref }) => file.aliases.includes(assetName(ref) ?? '')).map(({ use }) => useText(use, t));
    this.openings += 1;
    const renamed = newNameEdits(file).filter((edit) => this.edit(edit, `new-name:${this.openings}`));
    const texts = templatesWithNewName(this.ownTemplates() ?? [], file);
    const saved = texts.length > 0 && (await this.templates.library.change(texts.map((save) => ({ save })))).ok ? texts : [];
    done([...themes, ...(renamed.length > 0 ? new Set(places) : []), ...saved.map(({ id, text }) => useText({ what: 'template', id, name: t('files.use.template', { name: templateName(text, t) }), how: [] }, t))]);
  }

  /** The templates, where another text for one is that of the house: from away it would wait for a yes, and work nowhere until then. */
  private ownTemplates(): readonly TemplateEntry[] | undefined {
    const { library } = this.templates;
    return library.why() === null && library.where() !== 'away' && this.state.look.role !== 'use' ? library.list().items : undefined;
  }

  private renderFiles() {
    return this.window('mh-files-panel', this.filesOpen !== null, () => this.closeFiles(), (shown) => html`<mh-files-panel .t=${this.ctx.t} .request=${shown ? this.filesOpen : null} .files=${this.ctx.files} .leftHere=${this.env.filesLeft} .found=${this.filesOpen ? this.fileUses() : null} .look=${this.state.look} .layout=${this.state.layout} .templates=${this.filesOpen ? this.ownTemplates() : undefined} mode=${this.shownMode()} ?half=${this.filesHalf} ?under=${this.filesOver.some((what) => what !== null)}
      ?safe=${this.safe} ?phone=${this.phone} @close=${(e: CustomEvent<{ ref: string | null }>) => this.closeFiles(e.detail.ref)} @added=${() => { this.requestUpdate(); }}
      @use-name=${(e: CustomEvent<UseNameDetail>) => { void this.useNewName(e.detail); }} @look-preview=${(e: CustomEvent<LookPreview>) => { this.previewFiles(e.detail.file, e.detail.cssFrom); }}
      @look-save=${(e: CustomEvent<LookSave>) => { this.onLookSave(e.detail); }} @look-choose=${(e: CustomEvent<LookChoose>) => { this.onLookChoose(e.detail); }}
      @look-recolour=${(e: CustomEvent<{ file: ThemeFile }>) => { this.controller.saveTheme(e.detail.file, this.state.look.cssFrom?.[e.detail.file.id], false); }}></mh-files-panel>`);
  }

  // ----- windows that come later -----

  /**
   * Draws a window, which is on the page only from when it is first asked for: see windows.ts, also for a new one. `draw`
   * gets whether it is open, and `close` for its own close. Two uses of the same window have a `key` each.
   */
  private window(tag: AnyWindow, open: boolean, close: () => void, draw: (open: boolean, close: () => void) => unknown, key?: string): unknown {
    return this.windows.draw(tag, open, close, draw, key);
  }

  /**
   * What somebody has before them besides the windows that `window` draws. Something more or less in it says that who waited
   * for a window went on, and then that one does not come any more: a question or a message that lies over the page belongs in it.
   */
  private inFront(): readonly unknown[] {
    if (!this.started) return [];
    return [
      this.state.boardId, this.state.editing && 'editing', ...this.popups.stack, this.wall.shown, this.floatMenu?.open && this.menuAt, this.asking && this.question,
      this.takingLists && 'lists', this.panelConfirm, this.nextDialog, this.wallMessage, this.wallCamera,
    ].filter(Boolean);
  }

  /** Said once somebody waits for a while, until the window is there or nobody waits any more. */
  private sayWaiting(waiting: boolean): void {
    const bar = this.renderRoot.querySelector<MhSnackbar>('mh-snackbar');
    if (this.waitMessage) bar?.drop(this.waitMessage);
    this.waitMessage = waiting ? { text: this.ctx.t('window.loading'), icon: 'progress_activity', stays: true } : null;
    if (this.waitMessage) this.notify(this.waitMessage);
  }

  /**
   * A window did not come. When the dashboard was replaced by another version its file is gone: then the page starts anew
   * and goes on with what was asked, as long as that can come back and nobody loses anything by it. Otherwise it is told what
   * can be done.
   */
  private async windowFailed(close: () => void): Promise<void> {
    const { t } = this.ctx;
    const again: Again = { at: Date.now(), board: this.state.boardId, panel: this.panel === 'none' ? null : this.panel, device: this.state.openDeviceId, widget: this.widgetWindow() };
    close();
    const page = await (this.env.servedPage ?? (() => servedPage(document, window.fetch.bind(window))))();
    if (!this.isConnected) return;
    if (page === 'unreachable') { this.notify({ text: t('window.failed'), tone: 'error' }); return; }
    if (page === 'newer' && (again.panel ?? again.widget) !== null && again.board === this.state.boardId && this.losesNothing()) { this.startAgain(again); return; }
    this.notify({ text: t(page === 'newer' ? 'window.newer' : 'window.failedReload'), tone: 'error', action: { label: t('banner.update.action'), run: () => this.startAgain({ ...again, at: Date.now() }) } });
  }

  /** Whether the page can start anew without anybody missing something: nothing is open, being made, being typed or held, and all is kept. */
  private losesNothing(): boolean {
    const recent = this.againAt !== null && Date.now() - this.againAt < AGAIN_EVERY_MS;
    return !recent && !this.windows.holds && this.state.phase === 'dashboard' && this.onboarding === null && !this.overlaid() && this.draftLook === null
      && this.env.served?.settled() !== false && !typesIn(this.dashboardScreen);
  }

  /** The window of a widget that is open, as it is kept while the page is loaded anew. */
  private widgetWindow(): AgainWidget | null {
    if (this.listOpen) return { window: 'mh-list-panel', tile: this.listOpen.tileId, done: this.listOpen.done };
    for (const window of Object.keys(WINDOW_OF) as (keyof typeof WINDOW_OF)[]) {
      const spec = this[WINDOW_OF[window]];
      if (spec) return { window, tile: spec.id, done: false };
    }
    return null;
  }

  private startAgain(again: Again): void {
    keepAgain(safeStorage(() => window.sessionStorage), again);
    if (this.env.served) this.afterPopups(() => this.env.served?.reload());
    else this.reloadPage();
  }

  /** The page was loaded anew because a window could not come: on with what was asked. */
  private openAgain(): void {
    const { again, state } = this;
    if (!again || state.phase === 'connecting' || (state.phase === 'dashboard' && !state.board)) return;
    this.again = null;
    if (state.phase !== 'dashboard' || this.onboarding) return;
    if (again.board !== state.boardId && this.places().some(({ id }) => id === again.board)) this.controller.openBoard(again.board!);
    if (again.panel === 'wall') this.openWall();
    else if (again.panel) this.navigate(again.panel);
    if (again.device !== null && this.store.getDevice(again.device)) this.controller.actions.openDevice(again.device);
    const spec = again.widget ? this.placeOfTile(again.widget.tile)?.tile.spec : undefined;
    if (!again.widget || spec?.kind !== 'widget') return;
    if (again.widget.window === 'mh-list-panel') this.listOpen = { tileId: spec.id, done: again.widget.done };
    else this[WINDOW_OF[again.widget.window]] = spec;
    this.requestUpdate();
  }

  /** Once the dashboard is there the scripts of the windows come by themselves, one by one while there is nothing else to do. */
  private fetchLater(): void {
    if (this.stopFetching || this.shownScreen !== 'dashboard' || this.state.phase === 'connecting') return;
    this.stopFetching = fetchWindows(window, { scripts: this.scripts, busy: () => this.overlaid() || this.windows.waiting, over: () => this.outdated });
  }

  /** The window that asks about lists this browser kept by itself comes only where there are any. */
  private followTaking(): void {
    const from = this.stores.taking();
    if (this.takes || from === this.takesFrom) return;
    this.takesFrom = from;
    if (!from) return;
    void keptStores(from.disk, from.hub, Date.now()).then(async (kept) => {
      if (!kept.some(({ widget }) => widget === 'list')) return;
      await this.scripts.load('mh-take-lists');
      this.takes = true;
      this.requestUpdate();
    }).catch(() => {
      // what cannot be read or fetched now is asked for the next time
      this.env.setTimeout(() => { if (this.takesFrom === from) { this.takesFrom = null; this.requestUpdate(); } }, TAKE_AGAIN_MS);
    });
  }

  // ----- what lies over the page -----

  private startPopups(): void {
    this.popupHistory = createPopupHistory({
      window, load: loadMark(Date.now()), onBack: (count) => this.popups.wentBack(count),
      setTimeout: (fn, ms) => this.env.setTimeout(fn, ms), clearTimeout: (handle) => this.env.clearTimeout(handle),
    });
    this.popups = createPopups({
      history: this.popupHistory, exists: (target) => this.popupViews.find(target) !== null, changed: () => this.popupsChanged(), closeOverlay: () => this.overlays()[0]?.(),
    });
  }

  /** Under the rest screen nobody sees an own widget: it can stand still until somebody is there. */
  private tellResting(): void {
    const resting = this.wall.shown !== 'none';
    if (resting === this.toldResting) return;
    this.toldResting = resting;
    for (const tell of [...this.restingHeard]) tell();
  }

  private popupsChanged(): void {
    const { isOpen } = this.popups;
    if (isOpen !== this.toldStill) {
      this.toldStill = isOpen;
      for (const tell of [...this.stillHeard]) tell();
    }
    this.requestUpdate();
  }

  private openPopup(target: PopupTarget): void {
    const came = this.popups.open(target);
    if (came === 'gone' || came === 'full') this.notify({ text: this.ctx.t(`popup.${came}`), icon: 'info' });
  }

  /** What is in the pop-up on top; null when none is open. */
  private get popupView(): PopupView | null {
    const target = this.popups.stack.at(-1);
    return target ? this.popupViews.find(target) : null;
  }

  private get popupScreen(): MhPopupScreen | null {
    return this.renderRoot.querySelector('mh-popup-screen');
  }

  /**
   * The question and the windows over the page and over a pop-up, the highest first: how each of them closes when
   * someone goes back. A question is left as with Cancel, never answered with yes.
   */
  private overlays(): (() => void)[] {
    const open: (() => void)[] = [];
    if (this.floatMenu?.open) open.push(() => this.floatMenu?.dismiss());
    if (this.asking) open.push(() => { this.asking = false; });
    if (this.numberAsk) open.push(() => this.numberAsk?.done(null));
    for (const window of Object.values(WINDOW_OF).reverse()) {
      if (this[window]) open.push(() => { this[window] = null; this.requestUpdate(); });
    }
    if (this.listOpen) open.push(() => { this.listOpen = null; this.requestUpdate(); });
    if (this.state.openDeviceId !== null) open.push(() => this.controller.closeDevice());
    return open;
  }

  /**
   * Whether anything lies over the dashboard, so that a finger there is not for the page. The one list of every window,
   * question and message: a new one belongs in it, or in `overlays` when it can lie over a pop-up. The windows of the edit
   * mode count while a narrow window hides them too, and so does arranging itself: another dashboard would end it. Outside
   * the edit mode a panel that is hidden until the window is wide again lies over nothing.
   */
  private overlaid(): boolean {
    const opened: readonly unknown[] = [this.panel === 'none' ? null : this.panel, this.editPanel, this.benchOpen, this.planEdit, this.backdropOpen, this.sectionDialog, this.boardDialog, this.greetingOpen, this.valueOpen, this.asksPanel || null, this.panelConfirm, this.filesOpen, this.templateOpen, this.nextDialog, this.wallMessage, this.wallCamera];
    return this.boardLook || this.state.editing || this.popups.isOpen || this.wall.shown !== 'none' || this.overlays().length > 0 || this.takingLists
      || opened.some((what) => what !== null && !this.hiddenPanels.includes(what));
  }

  /**
   * What the page itself goes on with: every pop-up is off the screen first, and its step out of the history. Without one
   * it is done at once. A template that is being written closes before that, and with changes in it only after a yes.
   */
  private afterPopups(next: () => void): void {
    if (this.templateOpen) void this.leaveTemplate().then((leaves) => { if (leaves) this.popups.after(next); });
    else this.popups.after(next);
  }

  private reloadPage(): void {
    this.afterPopups(() => window.location.reload());
  }

  /** What can be used now: the page, or the pop-up over it. */
  private get inUse(): MhDashboard | MhPopupScreen | null {
    return this.popups.isOpen ? this.popupScreen : this.dashboardScreen;
  }

  /** Read by a screen reader, where it listens. */
  private announce(text: string): void {
    this.inUse?.announce(text);
  }

  /** What had the focus is gone: it goes to what is there, never to nowhere. */
  private focusContent(): void {
    this.inUse?.focusContent();
  }

  // ----- the rest screen of a wall tablet -----

  /** A wall tablet is never reloaded by hand: it does that itself, by day, when nobody is there and everything is on the hub. */
  private loadAnew(): void {
    const { wall } = this;
    const served = this.env.served;
    if (!served || wall.shown !== 'rest' || wall.look !== 'day' || wall.leaving || this.controller.status().route === null || !served.settled()) return;
    this.outdated = false;
    try {
      window.sessionStorage.setItem(REST_KEY, '1');
    } catch {
      // then it begins with the dashboard
    }
    this.afterPopups(() => served.reload());
  }

  /** The page was loaded anew while nobody was there. */
  private restedBefore(): boolean {
    try {
      const rested = window.sessionStorage.getItem(REST_KEY) !== null;
      window.sessionStorage.removeItem(REST_KEY);
      return rested;
    } catch {
      return false;
    }
  }

  /** When the try-out of a theme last changed: the rest screen waits for it, but not for ever. */
  private draftSince = 0;
  private draftTimer: ReturnType<typeof setTimeout> | null = null;

  /** A theme tried out on the dashboard, or none any more; the rest screen is asked again when its wait is over. */
  private preview(file: ThemeFile | null, how: DraftHow = {}): void {
    if (this.draftTimer !== null) clearTimeout(this.draftTimer);
    this.draftTimer = null;
    // every change of the try-out: ten minutes again
    if (file !== null) {
      this.draftSince = Date.now();
      this.draftTimer = setTimeout(() => { this.draftTimer = null; this.wall.changed(); }, TRY_OUT_REST_MS);
    }
    this.draftLook = file;
    this.draftHow = file === null ? {} : how;
    this.live.trial(this.draftHow.trial ?? null);
    // another moment of the same theme is no other theme
    this.requestUpdate();
  }

  /** Not while something is arranged or asked, and not without a dashboard or in a narrow window. */
  private mayRest(): boolean {
    const { state } = this;
    const trying = this.draftLook !== null && Date.now() - this.draftSince < TRY_OUT_REST_MS;
    return state.phase !== 'connect' && this.onboarding === null && !this.handheld && !state.editing && !this.asking && !trying && !this.trial.busy && this.planEdit === null && this.sectionDialog === null && this.boardDialog === null && this.panelConfirm === null
      && !this.takingLists && this.templateOpen === null && !this.renderRoot.querySelector<MhSettingsPanel>('mh-settings-panel')?.confirming && !this.renderRoot.querySelector('mh-files-panel')?.busy;
  }

  /** Something is open over the dashboard. */
  private windowOpen(): boolean {
    return this.panel !== 'none' || this.editPanel !== null || this.benchOpen !== null || this.backdropOpen !== null || this.state.openDeviceId !== null || this.popups.isOpen || this.listOpen !== null || this.templateOpen !== null;
  }

  /** Nobody is there: the dashboard this device starts with, from its beginning, without a panel. Only what is being made in the workbench stays as it is. */
  private beginRest(): void {
    this.dashboardScreen?.closeMenus();
    const active = this.focused();
    this.panelBefore = this.windowOpen() && this.benchOpen === null;
    this.focusBefore = this.panelBefore ? null : active;
    if (this.state.openDeviceId !== null) this.controller.closeDevice();
    this.closeList();
    this.panel = 'none';
    this.editPanel = null;
    this.planEdit = null;
    this.backdropOpen = null;
    this.closeTemplate();
    this.closeFiles();
    // of what was open before nothing is kept: a wall tablet stays on for months
    this.popupScreen?.clear();
    this.afterPopups(() => {
      this.controller.openStart();
      this.dashboardScreen?.firstPage();
      window.scrollTo(0, 0);
    });
    this.requestUpdate();
    void this.updateComplete.then(() => this.renderRoot.querySelector<MhRestScreen>('mh-rest-screen')?.focus({ preventScroll: true }));
  }

  /**
   * What a flow on the hub has this wall tablet do; true when it was done. A question about something dangerous goes the
   * way of Cancel, never of the answer. A tablet that is being arranged, or on which a floor plan is drawn or a template or a widget is being written, stays on its dashboard.
   */
  private wallAction(action: WallAction): boolean {
    if (!this.started || this.state.phase === 'connect') return false;
    // the wake of the app at the end of a trial of the screen off is the trial's; anything else of a flow breaks one off
    if (action.do === 'wake' && action.try === true) {
      this.trial.woken();
      return true;
    }
    this.trial.abort();
    if (action.do === 'message') {
      // it asks nothing and closes nothing: it only stands there
      this.showMessage(action);
      return true;
    }
    if (action.do === 'camera') {
      // only with the right to view cameras, and a camera this page knows; it wakes nothing and opens nothing
      if (!(this.env.served?.canViewCameras?.() ?? false) || !this.knownCamera(action.deviceId)) return false;
      this.asking = false;
      this.showCamera(action);
      return true;
    }
    if (action.do === 'show' && !this.controller.canOpen(action.board)) return false;
    this.asking = false;
    this.wall.wake();
    if (action.do === 'wake' || this.state.editing || this.planEdit || this.templateOpen || this.benchOpen) return true;
    this.dashboardScreen?.closeMenus();
    this.controller.closeDevice();
    this.closeList();
    this.panel = 'none';
    this.editPanel = null;
    this.backdropOpen = null;
    this.closeFiles();
    this.sizing = false;
    const { board } = action;
    this.afterPopups(() => {
      this.controller.openBoard(board);
      window.scrollTo(0, 0);
    });
    return true;
  }

  /** A message from a flow: a new one takes the place of the one before; the same one again only stays longer. */
  private showMessage(message: { text: string; for: MessageFor }): void {
    this.wallMessage = receiveMessage(this.wallMessage, message, Date.now());
    this.messageLitUntil = Date.now() + MESSAGE_LIT_MS;
    this.timeMessage();
  }

  /** Whether this page knows the device as a camera. */
  private knownCamera(deviceId: string): boolean {
    const device = this.store.getDevice(deviceId);
    return device !== undefined && cameraOf(device) !== null;
  }

  /** A camera from a flow: another one takes the place of the one before; the same one again only stays longer. */
  private showCamera(camera: { deviceId: string; for: MessageFor }): void {
    this.wallCamera = receiveCamera(this.wallCamera, camera, Date.now());
    this.messageLitUntil = Date.now() + MESSAGE_LIT_MS;
    this.timeCamera();
    this.hearCamera(camera.deviceId);
  }

  /**
   * A camera that the hub no longer has, or that is no camera any more, goes at once; also one that went while the
   * connection was away, which the house says anew when it is back.
   */
  private hearCamera(deviceId: string | null): void {
    if (this.cameraHeard?.deviceId === deviceId) return;
    this.cameraHeard?.stop();
    if (deviceId === null) {
      this.cameraHeard = null;
      return;
    }
    const look = (): void => { if (this.wallCamera && !this.knownCamera(this.wallCamera.deviceId)) void this.closeCamera(false); };
    const stops = [this.store.subscribeDevice(deviceId, look), this.store.subscribeStructure(look)];
    this.cameraHeard = { deviceId, stop: () => { for (const stop of stops) stop(); } };
  }

  /** Somebody touched the camera: at night the screen stays on a while, and its picture is live meanwhile. */
  private touchedCamera(): void {
    this.litUntil = Date.now() + NIGHT_REST_MS;
    this.requestUpdate();
  }

  /** Whether the picture of the camera is live: over the dashboard always, on the rest screen while the screen is lit for it. */
  private cameraLive(): boolean {
    return this.wall.shown === 'none' || this.screenLit();
  }

  /** The camera goes when its time is over. */
  private timeCamera(): void {
    if (this.cameraTimer !== null) this.env.clearTimeout(this.cameraTimer);
    this.cameraTimer = null;
    const until = this.wallCamera?.until ?? null;
    if (until === null) return;
    this.cameraTimer = this.env.setTimeout(() => {
      this.cameraTimer = null;
      if (this.wallCamera && this.wallCamera.until !== null && this.wallCamera.until <= Date.now()) void this.closeCamera(false);
      else this.timeCamera();
    }, Math.max(0, until - Date.now()));
  }

  /** Somebody asked for longer: a touch, so at night the screen stays on a while, as after any touch. */
  private longerCamera(): void {
    if (!this.wallCamera) return;
    this.litUntil = Date.now() + NIGHT_REST_MS;
    this.wallCamera = cameraLonger(this.wallCamera, Date.now());
    this.timeCamera();
  }

  /**
   * The camera goes: its time is over, somebody closed it, or it may not be seen. Closed by a touch, the screen stays on a
   * while at night. A focus that was on it goes to what is there, never to nowhere.
   */
  private async closeCamera(touched: boolean): Promise<void> {
    const active = this.focused();
    let had = false;
    for (let at: Node | null = active; at && !had; at = (at.getRootNode() as ShadowRoot).host ?? null) had = at instanceof HTMLElement && at.localName === 'mh-wall-camera';
    if (touched) this.litUntil = Date.now() + NIGHT_REST_MS;
    this.wallCamera = null;
    this.timeCamera();
    this.hearCamera(null);
    if (!had) return;
    await this.updateComplete;
    if (this.wall.shown !== 'none') this.renderRoot.querySelector<MhRestScreen>('mh-rest-screen')?.focus({ preventScroll: true });
    else this.focusContent();
  }

  /** The message goes when its time is over. */
  private timeMessage(): void {
    if (this.messageTimer !== null) this.env.clearTimeout(this.messageTimer);
    this.messageTimer = null;
    const until = this.wallMessage?.until ?? null;
    if (until === null) return;
    this.messageTimer = this.env.setTimeout(() => {
      this.messageTimer = null;
      if (this.wallMessage && this.wallMessage.until !== null && this.wallMessage.until <= Date.now()) this.wallMessage = null;
      else this.timeMessage();
    }, Math.max(0, until - Date.now()));
  }

  /** Somebody tapped OK. A focus that was on it goes to what is there, never to nowhere. */
  private async closeMessage(): Promise<void> {
    const active = this.focused();
    let had = false;
    for (let at: Node | null = active; at && !had; at = (at.getRootNode() as ShadowRoot).host ?? null) had = at instanceof HTMLElement && at.localName === 'mh-wall-message';
    // a touch: at night the screen stays on a while, as after any touch
    this.litUntil = Date.now() + NIGHT_REST_MS;
    this.wallMessage = null;
    this.timeMessage();
    if (!had) return;
    await this.updateComplete;
    if (this.wall.shown !== 'none') this.renderRoot.querySelector<MhRestScreen>('mh-rest-screen')?.focus({ preventScroll: true });
    else this.focusContent();
  }

  /** Somebody is there again: the focus goes back to where it was, or to the dashboard when that went. */
  private async endRest(kind: 'rest' | 'preview'): Promise<void> {
    const before = this.focusBefore;
    this.focusBefore = null;
    this.requestUpdate();
    if (kind === 'preview') {
      // back to the panel that asked for a look
      if (this.state.phase !== 'connect' && !this.handheld) this.panel = 'wall';
      return;
    }
    await this.updateComplete;
    if (before?.isConnected) before.focus({ preventScroll: true });
    if (this.panelBefore || (before && this.focused() !== before)) this.dashboardScreen?.focusContent();
  }

  /** What has the focus, through every shadow root; null when nothing has. */
  private focused(): HTMLElement | null {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active instanceof HTMLElement && active !== document.body ? active : null;
  }

  /** A message over the dashboard; on the rest screen it stands there instead. Only on a wall tablet. */
  private renderMessage() {
    if (this.state.phase === 'connect' || (!this.state.wall.on && !this.wallMessage)) return nothing;
    return html`<mh-wall-message exportparts="wall-message" .t=${this.ctx.t} .message=${this.wall.shown === 'none' ? this.wallMessage : null}
      @message-ok=${() => { void this.closeMessage(); }}></mh-wall-message>`;
  }

  /** A camera over the dashboard; on the rest screen it stands there instead. Only on a wall tablet. */
  private renderCamera() {
    if (this.state.phase === 'connect' || (!this.state.wall.on && !this.wallCamera)) return nothing;
    return html`<mh-wall-camera .ctx=${withLiveCamera(this.ctx)} .camera=${this.wall.shown === 'none' ? this.wallCamera : null}
      @camera-close=${() => { void this.closeCamera(true); }} @camera-longer=${() => this.longerCamera()} @camera-touched=${() => this.touchedCamera()}></mh-wall-camera>`;
  }

  /** The album this tablet shows on its rest screen; null, and so the plain one: none is chosen, it is gone, or not one of its photos is here. */
  private restFrame(): RestFrame | null {
    const { state: { wall, hubId, layout }, ctx: { files } } = this;
    const chosen = wallHubOf(wall, hubId).album;
    const album = layout.albums?.find(({ id }) => id === chosen);
    if (this.safe || !album) return null;
    const photos = album.photos.flatMap((file): FramePhoto[] => {
      const info = files?.find(file, 'photo')?.info;
      return info ? [{ file, upright: (info.height ?? 0) > (info.width ?? 0) }] : [];
    });
    return photos.length === 0 ? null : { name: album.name, photos, seed: album.id, settings: wall.frame ?? defaultFrame(), pairs: true };
  }

  private renderRest() {
    const { state, wall } = this;
    if (wall.shown === 'none') return nothing;
    const block = state.board ? [...state.board.left, ...state.board.right].find((b) => b.type === 'hero') : undefined;
    const hero = block?.type === 'hero' ? block : undefined;
    const large = this.automaticHero();
    const connecting = state.phase === 'connecting' && !state.startUnreachable;
    return html`<mh-rest-screen exportparts=${REST_PARTS} .ctx=${this.ctx} .hero=${hero?.hero ?? null} .heroSeed=${hero ? state.sectionSeeds[hero.id] ?? null : null} mode=${this.shownMode()} .look=${this.shownStyle()}
      .battery=${large?.kind === 'battery' ? large.primary : null} .wall=${state.wall} .hub=${wallHubOf(state.wall, state.hubId)} .care=${careOf(state.layout)} .now=${wall.now} .night=${wall.look === 'night'}
      .frame=${this.restFrame()} .baseSeed=${this.shownSeed()} .away=${this.controller.status().route === null && !connecting} ?leaving=${wall.leaving} .message=${this.wallMessage} @message-ok=${() => { void this.closeMessage(); }}
      .camera=${this.wallCamera} .cameraLive=${this.cameraLive()} @camera-close=${() => { void this.closeCamera(true); }} @camera-longer=${() => this.longerCamera()}
      @camera-touched=${() => this.touchedCamera()}></mh-rest-screen>`;
  }

  /** The lock was held long enough: whether kiosk mode goes off, with the rest of this tablet as it is then. */
  private askKioskOff(): void {
    const { t } = this.ctx;
    this.ask({ heading: t('kiosk.off.title'), text: t('kiosk.off.text'), ok: t('kiosk.off.ok'), run: () => this.controller.setWall({ ...this.state.wall, kiosk: false }) });
  }

  private setWall(change: { wall?: WallSettings; hub?: WallHub }): void {
    const { wall, hubId } = this.state;
    if (change.wall) this.controller.setWall(change.wall);
    if (change.hub && hubId !== null) this.controller.setWall(withWallHub(wall, hubId, change.hub));
  }

  private openWall(): void {
    this.panel = 'wall';
    this.openings += 1;
    this.markNext('wall');
  }

  /** An album as it is from now on, also from photos that come in after the window was closed. */
  private onSetAlbum({ album, typing, out }: SetAlbumDetail): void {
    if (this.edit({ type: 'set-album', album }, typing && `album-${typing}:${album.id}:${this.openings}`) && out) this.notifyUndo(this.ctx.t('album.tookOut'), 'photo_library');
  }

  private askRemoveAlbum(id: string): void {
    const { t } = this.ctx;
    const album = this.state.layout.albums?.find((one) => one.id === id);
    if (!album) return;
    const [name, n] = [albumName(album, t), album.photos.length];
    this.ask({
      heading: t('album.removeAsk', { name }), text: n === 0 ? t('album.empty') : n === 1 ? t('album.removeTextOne') : t('album.removeText', { n }), ok: t('album.remove'),
      run: () => {
        if (!this.edit({ type: 'remove-album', id })) return;
        this.notifyUndo(t('album.removed', { name }), 'delete');
        void this.focusThen(async () => { await this.renderRoot.querySelector<MhWallPanel>('mh-wall-panel')?.focusAlbums(); });
      },
    });
  }

  private renderWallPanel() {
    const { state } = this;
    const open = this.panel === 'wall';
    const { t } = this.ctx;
    const devices = open ? this.store.getDevices() : [];
    return this.window('mh-wall-panel', open, () => { this.panel = 'none'; }, (shown, close) => html`<mh-wall-panel .t=${t} ?hidden=${this.handheld} ?open=${shown} .wall=${state.wall} .hub=${wallHubOf(state.wall, state.hubId)} .sources=${temperatureSources(devices, this.store.getSnapshot()?.zones ?? {}, t)}
      .canPreview=${!state.editing} .tanks=${tanksOf(devices, t).map((tank) => ({ id: tank.id, name: tank.name.trim() || t('tile.unnamed') }))} ?hasBattery=${this.automaticHero()?.kind === 'battery'} ?served=${this.controller.status().served ?? false} ?fully=${this.fully !== null}
      ?canOff=${this.canOff()} ?trying=${this.trial.busy} .tabletName=${this.tabletName} ?cameras=${open && anyCamera(Object.fromEntries(devices.map((device) => [device.id, device])))}
      .files=${this.ctx.files} .found=${open ? this.fileUses() : null} .albums=${state.layout.albums ?? NO_ALBUMS} ?mayAlbums=${this.controller.status().canArrange !== false} ?safe=${this.safe}
      @set-album=${(e: CustomEvent<SetAlbumDetail>) => this.onSetAlbum(e.detail)} @remove-album=${(e: CustomEvent<{ id: string }>) => this.askRemoveAlbum(e.detail.id)}
      @change=${(e: CustomEvent<{ wall?: WallSettings; hub?: WallHub }>) => this.setWall(e.detail)} @preview=${(e: CustomEvent<{ look: 'day' | 'night' }>) => this.wall.preview(e.detail.look)} @try-off=${() => this.tryOff()}
      @close=${close}></mh-wall-panel>`);
  }

  /** Whether the dashboard is dark because it is night. */
  private get nightNow(): boolean {
    return this.wall.night && !this.handheld;
  }

  private shownMode(): Mode {
    return this.nightNow ? 'dark' : resolveMode(withSun(this.chosenLook().mode, this.sunDarkNow), this.media?.matches ?? false);
  }

  /** Light and dark with the sun, and colours that follow the sky: the weather of the hub is heard while this device, the house or this dashboard chose one of them. */
  private followSun(): void {
    const [shown, resting] = [this.chosenLook(), this.controller.chosenLook(null)];
    const wanted = followsSun({ shown: shown.mode, resting: resting.mode, house: this.state.look.house?.mode ?? null, sky: this.seesWeather([shown, resting]) });
    if (wanted && !this.sunHeard) {
      // taken before listening: what is known already comes at once and applies the theme anew
      this.sunHeard = () => {};
      this.hearSky(this.weatherSource.get());
      this.sunHeard = this.weatherSource.listen((state) => this.seeSun(state));
    } else if (!wanted && this.sunHeard) {
      this.sunHeard();
      this.sunHeard = null;
    }
  }

  private seeSun(state: ReadState<Weather>): void {
    const now = Date.now();
    const dark = sunDark(state, now);
    if (dark !== null) keepSun(dark, now);
    this.hearSky(state);
    // an open theme panel says what the weather is now
    if (this.panel === 'theme') this.requestUpdate();
    const next = dark ?? keptSun(now);
    if (next === this.sunDarkNow) return;
    this.sunDarkNow = next;
    this.applyTheme();
    this.requestUpdate();
  }

  /** The look of the dashboard that is open; the rooms and the rest screen follow this device and the house. */
  private chosenLook(): ChosenLook {
    const board = this.state.boardId;
    const resting = (this.wall?.shown ?? 'none') !== 'none';
    return this.controller.chosenLook(resting || board === ROOMS_ID || roomOfBoard(board) !== null ? null : board);
  }

  /** The base colour the page shows: also of a theme that is tried out, where that keeps its own. */
  private shownSeed(): string {
    const chosen = this.chosenLook().seed;
    return (this.draftLook && !this.safe && !this.draftLook.userSeed ? shownSeed(this.draftLook, chosen) : chosen) ?? rustigExpressive.color.defaultSeed;
  }

  /** One style per theme, the same object as long as the theme is the same, so nothing is drawn again for nothing. */
  private styles = new Map<string, Style>();
  private styleFor(file: ThemeFile): Style {
    const key = JSON.stringify(file);
    let style = this.styles.get(key);
    if (!style) {
      style = styleOf(file);
      this.styles.set(key, style);
    }
    return style;
  }

  /**
   * The theme goes onto the document when it changed, when the system turned light or dark, or when the night came or
   * went; only while this app is on the page: one that was taken off it leaves the page to the one that is there.
   */
  private applyTheme(): void {
    if (!this.state || !this.isConnected) return;
    const { applying } = this;
    this.applying = true;
    this.followSun();
    const dark = this.media?.matches ?? false;
    const chosen = this.chosenLook();
    const theme: ThemeSettings = { ...this.state.theme, seed: this.shownSeed(), mode: withSun(chosen.mode, this.sunDarkNow) };
    const density = this.shownDensity();
    const night = this.nightNow;
    const style = this.shownStyle();
    const { appliedTheme } = this;
    this.showPicks();
    this.applyOwnCss();
    const same = appliedTheme && appliedTheme.theme.seed === theme.seed && appliedTheme.theme.mode === theme.mode && appliedTheme.dark === dark && appliedTheme.density === density && appliedTheme.night === night && appliedTheme.style === style;
    if (!same) this.appliedTheme = { theme, dark, density, night, style };
    this.followColours();
    // what is followed was laid on the page by itself, unless it is as it was
    if (!same && !this.laid) this.layTheme(this.live.shown());
    this.applying = applying;
  }

  /** The look goes onto the document as it is now: the fixed one, or with the colours of the moment. */
  private layTheme(shown: LiveShown | null): void {
    // on its way to another look: that lays all of it
    if (!this.appliedTheme) return;
    const { dark, style } = this.appliedTheme;
    this.laid = true;
    applyThemeTo(document.documentElement, this.shownSettings(), dark, style, shown?.tokens);
  }

  private shownSettings(): ShownSettings {
    const { theme, density, night } = this.appliedTheme!;
    return { ...theme, density, ...(night ? { mode: 'dark' } : {}) };
  }

  // ----- colours that follow the sky or a lamp -----

  /** What decides when the colours of the page change, and to what; new ones every time the app is put on the page. */
  private live!: LiveLook;
  private livePage!: LivePage;
  private houseEar!: HouseEar;
  /** What there is of a theme that is tried out beside the theme itself. */
  private draftHow: DraftHow = {};
  /** What it follows: what its maker says of that, nothing being nothing, and otherwise what the theme it is made from does. */
  private get draftLive(): LiveTheme | undefined {
    const { draftHow: { from }, draftHow } = this;
    if ('live' in draftHow || from === undefined) return draftHow.live;
    const { themes } = this.state.look.live ?? {};
    return themes && Object.hasOwn(themes, from) ? themes[from] : undefined;
  }
  /** The theme is being applied: whoever does that draws the app afterwards. */
  private applying = false;
  /** Something was laid on the page since that was last asked. */
  private laid = false;
  /** The sky as it was last looked at, and what the next look has to know of that. */
  private skyNow: ReturnType<typeof skyAt> = { stand: null, memory: NO_SKY };
  private lampHeard: { deviceId: string; stop: () => void } | null = null;
  /** The photos behind texts of the page, for the colours that have to read on them. */
  private readonly pageLights = photoLights(() => this.requestUpdate());

  private startLive(): void {
    this.livePage = livePage(window);
    const house = createHouseFacts(() => ({ snapshot: this.store.getSnapshot(), getDevice: (id) => this.store.getDevice(id), slots: this.shownSlots(), t: this.ctx.t }));
    this.houseEar = createHouseEar(this.store, () => this.live.changed());
    this.live = createLiveLook({ ...this.livePage, house, fades: () => this.mayFade(), apply: (shown, fade) => this.applyLive(shown, fade) });
  }

  private stopLive(): void {
    // the fixed look comes first when the app is there again
    if (this.live.shown()) this.appliedTheme = null;
    this.live.stop();
    this.livePage.stop();
    this.hearLamp(null);
    this.houseEar.hear(null);
    this.sunHeard?.();
    this.sunHeard = null;
  }

  private liveOn(): boolean {
    return this.liveChoice ?? this.kept(LIVE_KEY) !== 'off';
  }

  private chooseLive(on: boolean): void {
    this.liveChoice = on;
    this.keep(LIVE_KEY, on ? null : 'off');
  }

  /** What a look follows: its base colour, and what each of its values goes with. */
  private followedBy(chosen: ChosenLook): { base: Follow | null; sources: readonly LiveSource[] } {
    const { look: { live, follow }, layout } = this.state;
    const base = followOf({ chosen, live, device: follow, slots: layout });
    const { seed: _base, ...values } = (live?.themes && Object.hasOwn(live.themes, chosen.file.id) ? live.themes[chosen.file.id] : undefined) ?? {};
    return { base, sources: [...(base ? [base.value.source] : []), ...followedSources(values)] };
  }

  /** What the base colour that is chosen in the theme panel follows: apart from high contrast, and from a theme that this dashboard has of its own. */
  private followChosen(): Follow | null {
    const { look: { role, device, house, themes, live, follow }, layout } = this.state;
    return followOf({ chosen: chooseLook({ role, device: { ...device, helder: false }, house, board: null, themes }), live, device: follow, slots: layout });
  }

  /** Whether the weather has to be known: for one of these looks, or for what the theme panel says of it. */
  private seesWeather(looks: readonly ChosenLook[]): boolean {
    const { look, phase } = this.state;
    const byWeather = (sources: readonly LiveSource[]): boolean => sources.includes('sky') || sources.includes('weather');
    if (this.panel === 'theme' && (this.followChosen()?.value.source === 'sky' || byWeather(followedSources(this.draftLive)))) return true;
    return !this.safe && !look.device.helder && phase !== 'connect' && this.liveOn() && looks.some((chosen) => byWeather(this.followedBy(chosen).sources));
  }

  /** The weather each time it was read, also when that failed, and before the first time what was kept of the sun. */
  private hearSky(state: ReadState<Weather>): void {
    const now = Date.now();
    const kept = keptSun(now);
    this.skyNow = skyAt(state.value, kept, now, this.skyNow.memory);
    this.live.weather(state, kept);
  }

  /** The sky as the theme panel tells it. */
  private skyStand(): SkyStand | null {
    const now = Date.now();
    this.skyNow = skyAt(this.weatherSource.get().value, keptSun(now), now, this.skyNow.memory);
    return this.skyNow.stand;
  }

  /** Hears of the one lamp the page follows, each time something of it changes and when it comes or goes; null: of none. */
  private hearLamp(deviceId: string | null): void {
    if ((this.lampHeard?.deviceId ?? null) === deviceId) return;
    this.lampHeard?.stop();
    this.lampHeard = null;
    if (deviceId === null) return;
    const tell = (): void => this.live.lamp(this.store.getDevice(deviceId));
    const stops = [this.store.subscribeDevice(deviceId, tell), this.store.subscribeStructure(tell)];
    this.lampHeard = { deviceId, stop: () => { for (const stop of stops) stop(); } };
    tell();
  }

  /** What the page follows from now on; of its lamp is heard first, so that its colour is there at once. */
  private followColours(): void {
    const plan = this.livePlanNow();
    this.hearLamp((plan && follows(plan, 'lamp') && plan.follow?.lamp?.deviceId) || null);
    this.houseEar.hear(plan, this.shownSlots());
    this.laid = false;
    this.live.plan(plan);
  }

  /** The devices in the places of the theme on the page; a theme that is tried out has those it was given meanwhile, or those of the one it is made from. */
  private shownSlots(): Slots | undefined {
    if (this.draftLook && this.draftHow.slots) return this.draftHow.slots;
    const { themeSlots } = this.state.layout;
    const id = this.draftLook ? this.draftHow.from : this.chosenLook().file.id;
    return themeSlots && id !== undefined && Object.hasOwn(themeSlots, id) ? themeSlots[id] : undefined;
  }

  /** What a theme that is tried out has of the house: only what the theme itself follows, with its devices, and not a base colour that something else than the theme gives. */
  private draftFacts(file: ThemeFile, chosen: ChosenLook): Pick<LiveFacts, 'chosen' | 'live' | 'device' | 'slots'> {
    const { live } = this.state.look;
    const place = this.followedBy(chosen).base?.place;
    const { seed, ...values } = this.draftLive ?? {};
    const south = live?.house?.south;
    return {
      chosen: { ...chosen, file }, device: null, slots: { themeSlots: { [file.id]: this.shownSlots() ?? {} } },
      live: { ...(south ? { house: { south } } : {}), themes: { [file.id]: { ...values, ...(seed && (place === undefined || place === 'theme') ? { seed } : {}) } } },
    };
  }

  private livePlanNow(): LivePlan | null {
    const { state: { look, layout, phase }, appliedTheme } = this;
    const chosen = this.chosenLook();
    const { draftLook, draftLive } = this;
    const { css } = draftLook ?? chosen.file;
    const lamps = this.templates.lampsOf(draftLook ? this.draftHow.from ?? '' : chosen.file.id);
    if (css) lamps.css.push(css.text);
    // where nobody chose anything there is nothing to work out
    if ((draftLook ? !draftLive : this.followedBy(chosen).sources.length === 0) && lamps.slots.length === 0) return null;
    // one moment of a theme that is being made, with all else of it fixed
    const moment = draftLook !== null && draftLive !== undefined && Boolean(this.draftHow.trial);
    const { night, style, dark } = appliedTheme!;
    return livePlan({
      safe: this.safe, contrast: look.device.helder, off: !this.liveOn(), night, pairing: phase === 'connect', changing: moment, trying: moment,
      ...(draftLook ? this.draftFacts(draftLook, chosen) : { chosen, live: look.live, device: look.follow, slots: layout }), style, settings: this.shownSettings(), dark, calm: this.calm.on, photos: this.photosUnderText(), lamps,
      ...(moment ? { draft: draftLive! } : {}),
    });
  }

  /** The photos behind texts in the colours of the page, as they are drawn now; a section in a colour of its own does not go along with a step. */
  private photosUnderText(): PhotoBehind[] {
    const { state: { board, boardId, layout, sectionSeeds }, ctx: { files, screen } } = this;
    if (!files) return [];
    const on = { style: this.shownStyle(), seed: this.shownSeed(), mode: this.shownMode() };
    const page = this.photoDrawn();
    const drawn = page && behindPage(page.file, page.veil, this.pageLights, on);
    const behind = (ref: string, under: Under, veilOver: (least: number | null) => number): PhotoBehind[] => {
      const file = files.find(ref, 'photo');
      const light = (file && this.pageLights.of(file)) ?? null;
      return file ? [{ id: file.info.id, under, veil: veilOver(light && veilUnder(light, coloursOn(on.style, on.seed, on.mode), under)), light }] : [];
    };
    const sections = [board, this.popupView?.board].flatMap((view) => (view ? [...view.left, ...view.right] : [])).flatMap((block) => (block.type === 'section' ? [block.section] : []));
    return [
      ...(page && drawn ? [{ id: page.file.info.id, under: 'page' as const, veil: drawn.veil, light: drawn.light }] : []),
      ...sections.flatMap(({ id, backdrop, frame }) => (!backdrop || frame === false || sectionSeeds[id] || (!backdrop.phone && screen?.phone === true) ? []
        : behind(backdrop.file, 'section', (least) => shownVeil(backdrop.veil, least)))),
      ...(boardId === ROOMS_ID ? Object.values(layout.roomPhotos ?? {}) : []).flatMap(({ file }) => (['card', 'card-lit'] as const).flatMap((under) => behind(file, under, cardVeil))),
    ];
  }

  /** Whether the ground of the page may go over slowly: a photo or a drawing over it does not. */
  private mayFade(): boolean {
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    return !still && this.photoDrawn() === null && this.ctx.box?.free.page !== true;
  }

  /**
   * A step goes onto the page, and into the windows that keep the look of the dashboard itself. It is kept nowhere, and
   * nothing of the dashboard is drawn anew for it: only an open theme panel says what the colour is now. Null is the fixed look.
   */
  private applyLive(shown: LiveShown | null, fade: boolean): void {
    const before = fade ? getComputedStyle(document.body).background : null;
    this.layTheme(shown);
    this.keepSafe();
    // what own CSS draws of the insides is measured in these colours too, and may fall back in them
    this.hearColours();
    if (this.panel === 'theme' && !this.applying) this.requestUpdate();
    if (before !== null) fadePage(document, before);
  }

  /** The themes that were there on this page and are not any more: nobody needs the devices that were chosen for them. */
  private themesLost: readonly string[] = [];
  private themesSeen: { of: string; ids: ReadonlySet<string> } = { of: '', ids: new Set() };
  private watchThemes(): void {
    const { phase, hubId, look: { role, themes } } = this.state;
    const here = new Set(themes.map(({ id }) => id));
    // of another house, or before it was heard of, nothing is lost
    const of = [phase, hubId, role].join(' ');
    const seen = of === this.themesSeen.of ? this.themesSeen.ids : new Set<string>();
    this.themesLost = [...seen].filter((id) => !here.has(id));
    this.themesSeen = { of, ids: new Set([...seen, ...here]) };
  }

  /** The sheets of own CSS on the document; made when the app first shows a theme. */
  private putOwnCss: ((css: OwnCss, calm: boolean) => void) | null = null;
  /** The dashboard has own CSS now, and whether that changes something where the bars are. */
  private ownCssOn = false;
  private cssAtBars = false;
  /** Whether a picture that cuts something came in; the app is drawn again when it does. */
  private readonly pictureHere = picturesHere(() => this.requestUpdate(), (run, ms) => { this.env.setTimeout(run, ms); });
  /** Where the CSS of the theme that is tried out comes from: the house once its CSS was written here. */
  private draftCssFrom: CssFrom = 'house';

  /** Own CSS of the theme the dashboard shows and of the one the rest screen follows, for the document and for the tiles; none with `#veilig` or Helder. */
  private applyOwnCss(): void {
    if (!this.state || !this.isConnected) return;
    this.putOwnCss ??= ownCssSheets(document);
    const look = this.state.look;
    const chosen = this.chosenLook();
    const shown = this.draftLook ?? chosen.file;
    const resting = this.controller.chosenLook(null).file;
    const cssFrom = this.draftLook ? { ...look.cssFrom, [this.draftLook.id]: this.draftCssFrom } : look.cssFrom;
    const storage = safeStorage(() => window.localStorage);
    const own = (calm: boolean): OwnCss => ownCss({ shown, resting, cssFrom, role: look.role, off: this.safe || look.device.helder, calm, files: this.ctx.files?.find, here: this.pictureHere,
      allowed: (id, text, version) => allowedCss(storage, id, text, version), written: (id, text) => writtenCss(storage, id, text) });
    let css = own(false);
    // a tablet on the wall that may only use is told nothing in its settings: it draws sparingly by itself
    this.calm = calmNow(this.calmKept, css.key, look.role === 'use' && this.state.wall.on);
    if (this.calm.on) css = own(true);
    // once for each theme that is heavy to draw, where nobody chose; what is only tried out is not measured
    this.framesFor = css.heavy && !this.calm.on && this.draftLook === null && this.calmKept.hand === null && measuredOf(this.calmKept, css.key) === null ? css.key : null;
    this.ownCssOn = css.dashboard !== '' || css.effects.dashboard !== '';
    this.cssAtBars = reachesBars(css);
    const before = this.ctx.box!;
    const measures = css.version >= FREES_FROM || this.cut !== null;
    this.knowPictures(css);
    // only what is measured asks for it
    this.colours = measures ? coloursKey(this.shownStyle(), this.shownSeed(), this.shownMode(), [photoGround(), momentName(this.live.shown())].filter(Boolean).join(' ')) : '';
    if (this.draftLook === null) this.tryOut = null;
    else if (measures) this.tryOut ??= this.startTryOut();
    // where nothing is measured the tiles hear of no try-out
    const { inside, report } = (measures ? this.tryOut : null) ?? { inside: this.insideSteps.size === 0 ? this.inside : new Map([...this.inside, ...this.insideSteps]), report: this.reportInside };
    let box = boxOf(css, inside, this.colours, before, this.calm.on, this.cut);
    const boxes = this.boxesAsked && this.draftLook !== null;
    if (box.boxes !== boxes || box.report !== report) box = { ...box, boxes, report };
    const templates = this.templates.show({
      theme: shown.id, ...(this.draftLook && this.draftHow.from !== undefined ? { from: this.draftHow.from } : {}), style: this.shownStyle(), seed: this.shownSeed(), safe: this.safe, contrast: look.device.helder, calm: this.calm.on,
      useOnly: look.role === 'use', demo: this.state.phase === 'demo', files: this.ctx.files,
    });
    if (box !== before || templates !== this.ctx.templates) this.ctx = { ...this.ctx, box, templates };
    const found = this.tryOut ? foundOf(this.tryOut.inside, box.cssKey, this.colours) : [];
    if (JSON.stringify(found) !== JSON.stringify(this.foundNow)) this.foundNow = found;
    this.putOwnCss(css, box.calm);
    this.ownMoves = css.moves || this.templates.moves() || this.living;
    // what stands still already does not have to hear of an alarm
    const follows = this.ownMoves && !this.calm.on;
    if (follows === this.playFollows) return;
    this.playFollows = follows;
    this.hearAlarms();
  }

  /** How light the photos are that own CSS names, and those of the themes to choose from. */
  private readonly cssLights = photoLights(() => this.requestUpdate());
  private readonly themeLights = photoLights(() => {});
  /** What own CSS draws of the files of the house can be measured once it is known of all of them how light they are. */
  private knowPictures({ pictures }: OwnCss): void {
    const files = pictures.flatMap(({ name, address }) => { const file = this.ctx.files?.find(`asset:${name}`, 'photo'); return file ? [{ file, address }] : []; });
    const found = files.map(({ file, address }) => ({ id: file.info.id, address, light: this.cssLights.of(file) }));
    const known = found.some(({ light }) => light === undefined) ? [] : found.flatMap(({ id, address, light }) => (light ? [{ id, address, light }] : []));
    // the colours that follow from it are asked for right after this
    this.knowing = true;
    setPictures(new Map(known.map(({ address, light }) => [address, light])), known.length === 0 ? null : known.map(({ id }) => id).join(' '));
    this.knowing = false;
  }
  private knowing = false;

  /** Another photo behind the texts, another veil over one, or other colours of the moment: what was measured of a text holds for those it was measured in. */
  private readonly hearColours = (): void => {
    if (this.colours === '' || this.knowing) return;
    const { ctx, foundNow } = this;
    this.applyOwnCss();
    if (!this.applying && (this.ctx !== ctx || this.foundNow !== foundNow)) this.requestUpdate();
  };
  /** Over when the app left the page: nothing that outlives it holds on to it. */
  private gone = new AbortController();
  private stopPhotos: (() => void) | null = null;

  /** How light the photo is that a theme names; the photos of all of them are read while they are there to choose from. */
  private get lightOfTheme(): LightOf { return lightByName(this.ctx.files?.find, this.themeLights); }
  private readThemePhotos(): void {
    if (this.panel !== 'theme') return;
    const light = this.lightOfTheme;
    for (const file of this.state.look.themes) photosBehind(file).forEach(light);
  }

  /** What somebody chose on this device, and what it measured of each theme; and what comes of that with the theme it shows. */
  private calmStore!: CalmStore;
  private calmKept!: CalmStored;
  private calm = { on: false, suggest: false };

  private chooseCalm(on: boolean): void {
    this.calmKept = this.calmStore.change((now) => withHand(now, on));
    this.requestUpdate();
  }

  /** The own CSS of which this device has yet to find out whether it keeps up with it, and the one it is measuring now. */
  private framesFor: string | null = null;
  private framesOf: string | null = null;
  private readonly frames = createFrameWatch({
    now: () => performance.now(), frame: (run) => requestAnimationFrame(run), cancel: (id) => { cancelAnimationFrame(id); },
    // what stands still says nothing of what it takes when it moves
    counts: () => document.visibilityState !== 'hidden' && this.shownScreen === 'dashboard' && !this.overlaid() && !this.playHeld,
  });
  private readonly followFrames = (): void => {
    if (!this.isConnected) return;
    if (this.framesFor !== this.framesOf) {
      this.stopFrames();
      this.framesOf = this.framesFor;
      if (this.framesOf !== null) document.addEventListener('visibilitychange', this.followFrames);
    }
    const { framesOf } = this;
    if (framesOf !== null) this.frames.start((found) => this.foundFrames(framesOf, found));
  };

  private stopFrames(): void {
    if (this.framesOf === null) return;
    this.frames.stop();
    this.framesOf = null;
    document.removeEventListener('visibilitychange', this.followFrames);
  }

  private foundFrames(key: string, found: Measured): void {
    this.calmKept = this.calmStore.change((now) => withMeasured(now, key, found));
    this.applyTheme();
    // it was off until now, for nothing is measured of what is drawn sparingly; somebody who chose it in another window knows
    if (this.calm.on && this.calmKept.hand === null) this.notify({ text: this.ctx.t('calm.turnedOn'), icon: 'eco' });
    this.requestUpdate();
  }

  /** Something of own CSS or an icon keeps moving; and an alarm is heard of, to hold it. */
  private ownMoves = false;
  private playFollows = false;

  /** Whether that stands still now. */
  private get playHeld(): boolean {
    return this.style.getPropertyValue(OWN_PLAY) !== '';
  }

  /**
   * What own CSS keeps moving stands still at night, on a device that draws sparingly, and while an alarm goes on. Said
   * here once: the dashboard, a pop-up and the rest screen all lie in the app.
   */
  private applyPlay(): void {
    const { wall } = this;
    const held = this.ownMoves && (this.calm.on || this.nightNow || (wall.shown !== 'none' && wall.look === 'night') || this.alarming());
    if (held === this.playHeld) return;
    if (held) this.style.setProperty(OWN_PLAY, 'paused');
    else this.style.removeProperty(OWN_PLAY);
    // an alarm that ends draws nothing of the app anew
    this.followFrames();
  }

  /** The editor of own CSS asks for a line around every box: for as long as the theme is tried out, on this page alone. */
  private boxesAsked = false;
  private askBoxes(on: boolean): void {
    if (on === this.boxesAsked) return;
    this.boxesAsked = on;
    this.requestUpdate();
  }

  /** What was found of the CSS that is tried out, as it is now, for who writes it: the same list until there is something else to tell. */
  private foundNow: readonly InsideOutcome[] = [];

  /** What measuring the inside of tiles found on this device: read before the first drawing, so that what fell back is plain from the start. */
  private inside: InsideOutcomes = new Map();
  private insideStore!: InsideStore;
  /** What was found in the colours of a moment: only for as long as the page is there. */
  private insideSteps: InsideOutcomes = new Map();
  /** The colours everything is drawn in now: what is told of a text holds for those. */
  private colours = '';
  /** What tiles told since the last frame, of which try-out if it was one, and the frame in which all of it is heard at once. */
  private insideTold: (InsideOutcome & { key: string; of: TryOut | 'step' | null })[] = [];
  private insideFrame: number | null = null;
  private readonly reportInside: BoxContext['report'] = (key, kind, found) => this.tellInside(null, key, kind, found);
  /**
   * While a theme is tried out: what was found of it, kept nowhere and gone with it. Tiles tell it to an ear of its own, so
   * that they measure the same CSS once more when it is kept.
   */
  private tryOut: TryOut | null = null;

  private startTryOut(): TryOut {
    const own: TryOut = { inside: new Map(), report: (key, kind, found) => this.tellInside(own, key, kind, found) };
    return own;
  }

  private tellInside(of: TryOut | null, key: string, kind: string, found: InsideFound): void {
    if (!this.isConnected) return;
    this.insideTold.push({ key: keptUnder(key, found, this.colours), kind, found, of: of ?? (this.live.shown() ? 'step' : null) });
    this.insideFrame ??= requestAnimationFrame(() => this.hearInside());
  }

  private hearInside(): void {
    const told = this.insideTold;
    [this.insideTold, this.insideFrame] = [[], null];
    const { ctx, foundNow, tryOut } = this;
    // what was told of a try-out that ended meanwhile goes with it
    const tried = tryOut ? withFound(tryOut.inside, told.filter(({ of }) => of === tryOut)) : null;
    const inside = withFound(this.inside, told.filter(({ of }) => of === null));
    const steps = withFound(this.insideSteps, told.filter(({ of }) => of === 'step'));
    if (inside === this.inside && steps === this.insideSteps && tried === (tryOut?.inside ?? null)) return;
    if (tryOut && tried) tryOut.inside = tried;
    this.insideSteps = steps;
    if (inside !== this.inside) {
      this.inside = inside;
      this.insideStore.save(inside);
    }
    this.applyOwnCss();
    if (this.ctx !== ctx || this.foundNow !== foundNow) this.requestUpdate();
  }

  /** The style the page shows; with `#veilig` after the address always Rustig. */
  private shownStyle(): Style {
    if (this.safe) return RUSTIG_STYLE;
    return this.styleFor(this.draftLook ?? this.chosenLook().file);
  }

  private pagePhoto: MhDashboard['photo'] = null;
  /** The photo behind the page: the one that was chosen, else that of the theme. The same object for as long as nothing of it changes, so nothing is drawn again for nothing. */
  private photoNow(): MhDashboard['photo'] {
    const chosen = this.photoBehindPage()?.backdrop;
    const own = chosen ? null : themePhoto(this.shownStyle(), this.shownMode());
    const next: MhDashboard['photo'] = chosen ? { file: chosen.file, focus: chosen.focus, from: 'layout', ...(chosen.veil === undefined ? {} : { veil: chosen.veil }) }
      : own && { file: own.file, focus: MIDDLE, from: 'theme', ...(own.veil === null ? {} : { veil: own.veil }) };
    if (JSON.stringify(next) !== JSON.stringify(this.pagePhoto)) this.pagePhoto = next;
    return this.pagePhoto;
  }

  /** That photo as it is drawn, where the house has it, with the veil somebody chose. */
  private photoDrawn(): { file: FoundFile; veil: number | null } | null {
    const photo = this.photoNow();
    const file = photo && this.ctx.files?.find(photo.file, 'photo');
    return photo && file ? { file, veil: photo.veil ?? null } : null;
  }

  /** The photo of the layout behind the page that is open, on this screen. */
  private photoBehindPage() {
    const find = this.ctx.files?.find;
    return find ? photoBehind(this.state.layout, this.state.boardId, { phone: this.ctx.screen?.phone === true, find }) : null;
  }

  // ----- the photos somebody chooses -----

  /** Who may arrange the house, where there are files to choose from. */
  private mayChoosePhotos(): boolean {
    const { files } = this.ctx;
    return this.mayOpenFiles() && files !== undefined && files.source.where !== 'none' && this.controller.status().canArrange !== false;
  }

  /** The window for the photo behind the open dashboard or one of its sections. It is not there in a narrow window. */
  private onOpenBackdrop(what: { kind: 'board' } | { kind: 'section'; sectionId: string }): void {
    if (this.phone || !this.mayChoosePhotos() || !this.openDashboard()) return;
    const dashboardId = this.state.boardId;
    this.openBackdrop(what.kind === 'section' ? { kind: 'section', dashboardId, sectionId: what.sectionId } : { kind: 'board', dashboardId });
  }

  /** One floating panel at a time. */
  private openBackdrop(open: BackdropOpen): void {
    this.controller.closeDevice();
    this.panel = 'none';
    this.editPanel = null;
    this.boardLook = false;
    this.openings += 1;
    this.chosenLights.again();
    this.backdropOpen = open;
    this.closeStale();
  }

  /** The room with that id, for as long as the hub has it and something is in it. */
  private roomOf(id: string): Room | undefined {
    const snapshot = this.store.getSnapshot();
    return snapshot ? roomsOf(snapshot, this.ctx.t).find((room) => room.id === id && room.id !== NO_ROOM) : undefined;
  }

  /** The rooms for the settings, and those that have a photo and nothing in them; null before the hub answered. As they were while the settings are closed. */
  private settingsRooms: SettingsRoom[] | null = null;
  private roomsWithPhotos(): SettingsRoom[] | null {
    if (this.panel === 'settings') this.settingsRooms = this.readRooms();
    return this.settingsRooms;
  }

  private readRooms(): SettingsRoom[] | null {
    const snapshot = this.store.getSnapshot();
    if (!snapshot) return null;
    const cards = roomsOf(snapshot, this.ctx.t).filter(({ id }) => id !== NO_ROOM).map(({ id, name }) => ({ id, name, card: true }));
    const empty = Object.keys(this.state.layout.roomPhotos ?? {}).filter((id) => Object.hasOwn(snapshot.zones, id) && !cards.some((room) => room.id === id));
    return [...cards, ...empty.map((id) => ({ id, name: snapshot.zones[id]!.name, card: false }))];
  }

  /** The window for the photo of a room, over the screen with the rooms: there her card shows what comes of it. On a phone too. */
  private openRoomPhoto(roomId: string): void {
    if (!this.mayChoosePhotos() || !this.controller.canOpen(ROOMS_ID) || !this.roomOf(roomId)) return;
    this.controller.openBoard(ROOMS_ID);
    this.openBackdrop({ kind: 'room', roomId });
    void this.showRoom(roomId);
  }

  private async showRoom(roomId: string): Promise<void> {
    await this.updateComplete;
    const screen = this.dashboardScreen;
    await screen?.updateComplete;
    await screen?.roomsScreen?.updateComplete;
    screen?.roomsScreen?.showRoom(roomId, this.phone ? 'start' : 'nearest');
    this.measureCard();
  }

  /** How large the card is of the room that window is about; null while that is not known. */
  private roomCard: Size | null = null;
  private measureCard(): void {
    const open = this.backdropOpen;
    const now = open?.kind === 'room' ? this.dashboardScreen?.roomsScreen?.cardSize(open.roomId) ?? null : null;
    if (now?.width === this.roomCard?.width && now?.height === this.roomCard?.height) return;
    this.roomCard = now;
    this.requestUpdate();
  }

  /** The room whose lamps are listened to: the veil on her card is another one while a lamp is on. */
  private heardRoom: string | null = null;
  private stopHearing: (() => void)[] = [];
  private followRoom(): void {
    const open = this.backdropOpen;
    const id = open?.kind === 'room' ? open.roomId : null;
    if (id === this.heardRoom) return;
    this.stopRoom();
    this.heardRoom = id;
    this.stopHearing = (id === null ? undefined : this.roomOf(id))?.deviceIds.map((device) => this.store.subscribeDevice(device, () => this.requestUpdate())) ?? [];
  }

  private stopRoom(): void {
    for (const stop of this.stopHearing) stop();
    [this.stopHearing, this.heardRoom] = [[], null];
  }

  private onRoomPhoto(roomId: string, { photo, typing }: RoomPhotoChangeDetail): void {
    if (this.edit({ type: 'set-room-photo', roomId, photo }, typing && `${typing}:${this.openings}`) && photo === null) this.tellPhotoGone();
  }

  /** The step that took a photo away, and the window that was open then: it stays open, and the notice with its button cannot be reached from there with the keyboard. */
  private photoGone: { step: number | null; opening: number } | null = null;
  private tellPhotoGone(): void {
    this.photoGone = { step: this.state.undoId, opening: this.openings };
    this.notifyUndo(this.ctx.t('backdrop.removed'), 'photo_library');
  }

  /** The last that was done is that the photo went, in the window that is still open. */
  private photoComesBack(): boolean {
    const { photoGone } = this;
    return photoGone !== null && photoGone.step === this.state.undoId && photoGone.opening === this.openings;
  }

  /** Closed by whoever had it open: from the photo of a room the focus goes on to her card. */
  private closeBackdrop(): void {
    const open = this.backdropOpen;
    this.backdropOpen = null;
    if (open?.kind === 'room') void this.focusThen(async (screen) => { screen.roomsScreen?.focusRoom(open.roomId); });
  }

  /** How light the photos in that window are, and the one the theme panel says something of. */
  private readonly chosenLights = photoLights(() => this.requestUpdate());

  /** The weakest veil that text reads on over a photo, in each mode this device can show it in; empty for as long as the photo is not measured. */
  private leastVeils(file: string, under: Under, own: string | null = null): Partial<Record<Mode, number | null>> {
    const light = lightByName(this.ctx.files?.find, this.chosenLights)(file);
    if (!light) return {};
    const [chosen, now] = [this.chosenLook().mode, this.shownMode()];
    const modes: Mode[] = chosen === 'auto' || chosen === 'sun' ? ['light', 'dark'] : [now];
    // the card of a room is drawn as the page it lies on is
    const over = under === 'page' || under === 'section' || this.photoNow() !== null;
    const style = over ? overPhoto(this.shownStyle()) : this.shownStyle();
    return Object.fromEntries(modes.map((mode) => [mode, veilUnder(light, coloursOn(style, this.shownSeed(), mode, own), under)]));
  }

  private poorNow: PoorBackdrop | null = null;
  /** The open dashboard, when the veil that was chosen for the photo behind it is too weak in the look that is shown or tried out, or no veil is enough. */
  private poorBackdrop(): PoorBackdrop | null {
    const board = this.panel === 'theme' ? this.openDashboard() : undefined;
    const photo = board && this.photoBehindPage()?.backdrop;
    const poor = photo && Object.values(this.leastVeils(photo.file, 'page')).some((least) => least === null || (photo.veil ?? least) < least);
    const next = board && poor ? { name: boardTitle(board, this.ctx.t), reachable: !this.phone && this.mayChoosePhotos() } : null;
    if (JSON.stringify(next) !== JSON.stringify(this.poorNow)) this.poorNow = next;
    return this.poorNow;
  }

  private onBackdropChange({ backdrop, scope, house, typing }: BackdropChangeDetail): void {
    const open = this.backdropOpen;
    if (!open || open.kind === 'room') return;
    const { dashboardId } = open;
    const edit: LayoutEdit = open.kind === 'section' ? { type: 'set-section-backdrop', dashboardId, sectionId: open.sectionId, backdrop }
      : scope === 'all' ? { type: 'set-backdrop', dashboardId, backdrop: null, all: backdrop }
        : { type: 'set-backdrop', dashboardId, backdrop, ...(house === undefined ? {} : { all: house }) };
    if (this.edit(edit, typing && `${typing}:${this.openings}`) && backdrop === null) this.tellPhotoGone();
  }

  /** What that window is about, with the photo there is, whose photo that is, and what it lies under. */
  private behindWhat(): { subject: BackdropSubject | null; photo?: RoomPhoto | null; backdrop?: Backdrop | null; ofHouse?: boolean; under?: Under; seed?: string | null } {
    const { backdropOpen: open, state: { layout, sectionSeeds, roomsOpen }, ctx, ctx: { t } } = this;
    if (open?.kind === 'room') {
      const room = this.roomOf(open.roomId);
      if (!room) return { subject: null };
      const photo = Object.hasOwn(layout.roomPhotos ?? {}, room.id) ? layout.roomPhotos![room.id]! : null;
      return { subject: { kind: 'room', name: room.name, icon: room.icon, popup: roomsOpen === 'popup', card: this.roomCard }, photo, under: roomNow(room, ctx)?.lit ? 'card-lit' : 'card' };
    }
    if (open?.kind === 'section') {
      const section = this.sectionOf(open.sectionId);
      return section ? { subject: { kind: 'section', name: sectionTitle(section, t) }, backdrop: section.backdrop ?? null, under: 'section', seed: sectionSeeds[section.id] ?? null } : { subject: null };
    }
    const board = open ? this.openDashboard() : undefined;
    if (!board) return { subject: null };
    const backdrop = board.backdrop ?? layout.backdrop ?? null;
    return { subject: { kind: 'board', name: boardTitle(board, t) }, backdrop, ofHouse: backdrop !== null && !board.backdrop, under: 'page' };
  }

  private renderBackdrop() {
    const { backdropOpen: open, ctx: { t, files } } = this;
    const { subject, photo = null, backdrop = null, ofHouse = false, under = 'page', seed = null } = this.behindWhat();
    const file = (photo ?? backdrop)?.file;
    return this.window('mh-backdrop-panel', subject !== null, () => this.closeBackdrop(), (shown, close) => html`<mh-backdrop-panel .t=${t} ?hidden=${this.phone && open !== null && open.kind !== 'room'} .subject=${shown ? subject : null} .backdrop=${backdrop} .photo=${photo} scope=${ofHouse ? 'all' : 'board'}
      .house=${this.state.layout.backdrop ?? null} .measured=${file === undefined ? {} : this.leastVeils(file, under, seed)} mode=${this.shownMode()} .files=${files} ?undoable=${this.photoComesBack()}
      @undo=${() => { if (this.photoComesBack()) this.undo(); }} @backdrop-change=${(e: CustomEvent<BackdropChangeDetail>) => this.onBackdropChange(e.detail)}
      @room-photo-change=${(e: CustomEvent<RoomPhotoChangeDetail>) => { if (open?.kind === 'room') this.onRoomPhoto(open.roomId, e.detail); }} @close=${close}></mh-backdrop-panel>`);
  }

  /** A choice in the theme panel, for this device or the whole house; a theme that is hard to read is asked about first for the house. */
  private onLookChoose({ target, theme, seed, mode }: LookChoose): void {
    const { look } = this.state;
    const { device } = look;
    const house = look.house;
    if (target === 'house') {
      const change = { ...(theme === undefined ? {} : { theme }), ...(seed === undefined ? {} : { seed }), ...(mode === undefined ? {} : { mode }) };
      const file = theme === undefined ? undefined : look.themes.find((item) => item.id === theme);
      const poor = file ? poorPlaces(file, shownSeed(file, seed ?? house?.seed ?? null) ?? rustigExpressive.color.defaultSeed, this.lightOfTheme) : 0;
      if (poor > 0) this.askPoorHouse(poor, this.ctx.t('theme.useAnyway'), () => this.controller.setHouse(change));
      else this.controller.setHouse(change);
      return;
    }
    // a style of its own takes the colour along that it had from the house, and the other way round
    const fromHouse = look.role !== 'own' && device.followStyle && house !== null;
    if (theme !== undefined || seed !== undefined) {
      this.controller.setDeviceLook({ followStyle: false, theme: theme ?? (fromHouse ? house.theme : device.theme), seed: seed ?? (fromHouse ? house.seed : device.seed) });
      if (fromHouse) this.followAsHouse(seed !== undefined);
    }
    if (mode !== undefined) this.controller.setDeviceLook({ followMode: false, mode });
  }

  /** "Voor wie": the whole house, or this device with what the house has now. */
  private onLookTarget(target: LookTarget): void {
    const house = this.state.look.house;
    if (target === 'house') { this.controller.followHouse(); return; }
    if (!house) return;
    this.controller.setDeviceLook({ followStyle: false, followMode: false, theme: house.theme, seed: house.seed, mode: house.mode });
    this.followAsHouse();
  }

  /** A device that gets a style of its own goes on with what the base colour of the house follows, with its lamp; `fixed`: a colour was chosen instead, and that follows nothing. */
  private followAsHouse(fixed = false): void {
    const { look: { live, follow }, layout: { houseSlots = {} } } = this.controller.getState();
    const seed = fixed ? null : live?.house?.seed ?? null;
    if (seed === null && follow === null) return;
    const slot = seed?.slot ?? LAMP_SLOT;
    this.controller.setFollow('device', seed);
    this.controller.setFollowLamp(seed?.source === 'lamp' && Object.hasOwn(houseSlots, slot) ? houseSlots[slot]! : null);
  }

  /** What the base colour follows from now on, for this device, for the house or in a theme. */
  private onLookFollow({ place, themeId, seed }: LookFollow): void {
    const { role, device, house } = this.controller.getState().look;
    // a style of its own goes with it, as with a colour
    if (place === 'device' && role !== 'own' && device.followStyle && house) this.onLookChoose({ target: 'device', theme: house.theme });
    this.tellFollow(this.controller.setFollow(place, seed, themeId));
  }

  /** The lamp it follows: on this device, or in the layout beside the other devices of the house or of that theme. */
  private onLookLamp({ place, themeId = '', deviceId }: LookLamp): void {
    const { look: { live }, layout: { houseSlots, themeSlots } } = this.controller.getState();
    if (place === 'device') {
      this.tellFollow(this.controller.setFollowLamp({ deviceId }));
      return;
    }
    const ofHouse = place === 'house';
    const [slots, slot = LAMP_SLOT] = ofHouse ? [houseSlots, live?.house?.seed?.slot] : [themeSlots?.[themeId], live?.themes?.[themeId]?.seed?.slot];
    if (slots?.[slot]?.deviceId === deviceId) return;
    const next = { ...slots, [slot]: { deviceId } };
    this.tellFollow(this.edit(ofHouse ? { type: 'set-house-slots', slots: next } : { type: 'set-theme-slots', themeId, slots: next }));
  }

  private tellFollow(done: boolean): void {
    if (!done) this.notify({ text: this.ctx.t('follow.failed'), icon: 'error', tone: 'error' });
  }

  /** A theme made or taken in: kept, and used; for the whole house only after a question when it is hard to read. A copy follows what the theme it is `from` does, with the same devices. */
  private onLookSave(detail: LookSave, starts?: LiveTheme): void {
    const { file, poor = 0, cssFrom, takenIn = false, from = file.id } = detail;
    // the editor of all values says what follows the house, null being nothing; elsewhere a copy keeps what it is made from
    const living = starts ?? (detail.live !== undefined ? detail.live : from === file.id ? undefined : this.state.look.live?.themes?.[from]);
    const { look, layout: { themeSlots } } = this.state;
    // in the example house it counts as CSS of this house, and nothing of it is kept
    if (this.env.synced && look.role === 'edit' && this.state.phase !== 'demo' && hasCss(file)) {
      const { text, version } = file.css;
      const storage = safeStorage(() => window.localStorage);
      // away from home the hub keeps CSS that is new as someone else's: this page, where it was written, allows it itself, so
      // it looks the same here before and after
      if (cssFrom !== 'other') allowCss(storage, file.id, text, true, version);
      // allowed is also what somebody allowed of someone else: that this CSS is of this page is noted apart
      noteWrittenCss(storage, file.id, text, cssFrom !== 'other' && !takenIn);
    }
    if (!this.controller.saveTheme(file, cssFrom, takenIn, living)) {
      if (living) this.tellFollow(false);
      return;
    }
    const had = themeSlots?.[file.id];
    const slots = this.controller.status().canArrange === false ? undefined : detail.slots ?? (from === file.id || had ? undefined : themeSlots?.[from]);
    if (slots && JSON.stringify(slots) !== JSON.stringify(had ?? {})) this.tellFollow(this.edit({ type: 'set-theme-slots', themeId: file.id, slots }));
    if (from !== file.id) void this.copyTemplates(file.id, from);
    if (poor > 0 && lookTarget(look.role, look.device) === 'house') this.askPoorHouse(poor, this.ctx.t('import.save'), () => this.useTheme(file.id));
    else this.useTheme(file.id);
  }

  /** What a theme chose for its tiles counts for a copy of it as well. */
  private async copyTemplates(copy: string, from: string): Promise<void> {
    const { t } = this.ctx;
    if (await this.templates.copyChoices(copy, from)) return;
    this.notify({ text: t('theme.copyTemplates'), icon: 'error', tone: 'error', action: { label: t('files.again'), run: () => { void this.copyTemplates(copy, from); } } });
  }

  /** The house or this device goes over to a theme, whichever of the two is chosen for here. */
  private useTheme(theme: string): void {
    const { look } = this.controller.getState();
    const target = lookTarget(look.role, look.device);
    if (target === 'house') this.controller.setHouse({ theme });
    else this.onLookChoose({ target, theme });
  }

  /** A theme goes, with the files that somebody chose to go along with it. */
  private async onLookRemove(id: string, names: readonly string[]): Promise<void> {
    if (!this.controller.removeTheme(id)) return;
    this.templates.withoutTheme(id);
    if (names.length > 0) await this.forPacks((packs) => packs.removeFiles(names));
  }

  // ----- packages: a theme with its templates, its files and what it follows -----

  private packs: AppPacks | null = null;
  /** Hardly anybody ever needs this, so it comes when it does; fails when the page cannot get it. */
  private async withPacks(): Promise<AppPacks> {
    const { createAppPacks } = await import('./packs');
    const { env, controller, templates } = this;
    return this.packs ??= createAppPacks({
      controller, templates, files: () => this.ctx.files?.source ?? null, storage: safeStorage(() => window.localStorage),
      slots: (themeId, slots) => { if (this.controller.status().canArrange !== false) this.tellFollow(this.edit({ type: 'set-theme-slots', themeId, slots })); },
      use: (theme) => this.useTheme(theme),
      t: () => this.ctx.t, notify: (message) => this.notify(message), announce: (message) => this.announce(message), watched: () => this.panel === 'theme',
      link: env.synced?.link, later: env.setTimeout,
    });
  }

  /** What the page to share a theme on asks of the house. */
  private readonly panelPacks: PanelPacks = {
    names: () => {
      const snapshot = this.store.getSnapshot();
      if (!snapshot) return { rooms: [], devices: [], zones: [] };
      return { rooms: roomsOf(snapshot, this.ctx.t).flatMap(({ id, name }) => (id === NO_ROOM ? [] : [name])), devices: Object.values(snapshot.devices).map(({ name }) => name), zones: Object.values(snapshot.zones).map(({ name }) => name), dashboards: ownBoardNames(this.state.layout.dashboards, this.ctx.t) };
    },
    tiles: () => this.templates.onTiles(),
  };

  /** A package is coming in: whatever goes wrong with it, the window it came in by tells. */
  private taking = false;

  /** All of a package comes in, or nothing of it; for the whole house only after a question when it is hard to read. */
  private onPackTake({ plan, answers, files, done }: PackTake): void {
    const go = async (): Promise<void> => {
      this.taking = true;
      try {
        done(await (await this.withPacks()).take(plan, answers, files));
      } catch {
        // the page could not get what it needs for this: nothing was begun
        done({ ok: false, at: 'files', reason: 'unreachable' });
      } finally {
        this.taking = false;
      }
    };
    const { look } = this.state;
    if (plan.poor > 0 && lookTarget(look.role, look.device) === 'house') this.askPoorHouse(plan.poor, this.ctx.t('import.save'), () => { void go(); }, () => done(null));
    else void go();
  }

  /** A theme that came as a package goes with all that came along, and can be put back as it was. */
  private onPackRemove({ id, files }: PackRemove): Promise<void> {
    return this.forPacks((packs) => packs.remove(id, files));
  }

  private async forPacks(run: (packs: AppPacks) => Promise<void>): Promise<void> {
    try {
      await run(await this.withPacks());
    } catch {
      this.notify({ text: this.ctx.t('files.no.bad'), icon: 'error', tone: 'error' });
    }
  }

  /** Whether the whole house gets a theme that is hard to read in some places. */
  private askPoorHouse(poor: number, ok: string, run: () => void, no?: () => void): void {
    const { t } = this.ctx;
    this.ask({ heading: t('theme.forWho.house'), text: poor === 1 ? t('import.poorHouseOne') : t('import.poorHouse', { count: poor }), ok, run, ...(no ? { no } : {}) });
  }

  /** The danger question, the pairing screen, the theme panel and the files always in Rustig, in the page's colour and light or dark; the pairing screen never in one that follows something. */
  private keepSafe(): void {
    if (!this.state) return;
    const settings = { ...this.state.theme, seed: this.shownSeed(), mode: this.shownMode(), density: this.shownDensity() };
    const key = `${settings.seed} ${settings.mode} ${settings.density}`;
    const followed = this.live.shown()?.seed ?? null;
    for (const element of this.renderRoot.querySelectorAll<HTMLElement>('mh-dialog.confirm, mh-pair-screen, mh-theme-panel, mh-files-panel')) {
      const live = element.localName === 'mh-pair-screen' ? null : followed;
      if (this.safeApplied.get(element) === `${key} ${live}`) continue;
      safeLook(element, settings, false, live);
      this.safeApplied.set(element, `${key} ${live}`);
    }
  }

  static override styles = [sharedStyles, css`
    :host { display: block; }
    /* under the window of a template: that is judged on the tiles beside it */
    [data-clear] { --scrim: transparent; }
    /* two windows over each other would leave nothing of those tiles on a phone */
    [data-under] { --sheet-seen: hidden; }
    /* the steps in the windows of the card "Verder inrichten", numbered in a cookie as on the pair screen */
    .next-steps { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-14); counter-reset: step; color: var(--c-on-surface); }
    .next-steps > li { display: grid; grid-template-columns: var(--connect-step-size) minmax(0, 1fr); gap: var(--space-12); align-items: start; }
    .next-steps > li > div { padding-top: var(--space-6); overflow-wrap: break-word; }
    .next-steps > li::before {
      counter-increment: step; content: counter(step); width: var(--connect-step-size); height: var(--connect-step-size); display: grid; place-items: center;
      background: var(--c-primary); color: var(--c-on-primary); clip-path: var(--shape-cookie); font-weight: var(--weight-strong);
    }
    .next-steps b { font-weight: var(--weight-strong); }
    .panel-confirm { display: grid; gap: var(--space-16); }
    .panel-confirm p { margin: 0; }
    .panel-confirm-pick { display: grid; gap: var(--space-8); }
    .panel-confirm h3 { margin: 0; font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); font-weight: var(--weight-strong); color: var(--c-on-surface-variant); }
    .panel-confirm-list { max-height: var(--icon-scroll-height); overflow: auto; }
    @media (prefers-reduced-motion: reduce) { .next-steps > li::before { clip-path: var(--shape-circle); } }
  `];

  /** The screen shown last: when it changes, the focus moves into the new screen so it never gets lost. */
  private shownScreen: 'connect' | 'onboarding' | 'dashboard' | null = null;
  /** The dashboard shown last: another one begins at the top of the page, as a page does. */
  private shownBoard: string | null = null;

  /**
   * Hears of the devices that can raise an alarm, and of the limits of tiles: with Fully Kiosk, for they light the screen
   * at night, and while anything of own CSS keeps moving, for that stands still then. Otherwise of nothing.
   */
  private hearAlarms(): void {
    for (const stop of this.alarmsHeard) stop();
    this.alarmsHeard = [];
    if (!this.fully && !this.playFollows) return;
    const { store } = this;
    const heard = (): void => { this.applyScreen(); this.applyPlay(); };
    this.alarmsHeard = [
      store.subscribeStructure(() => { this.hearAlarms(); heard(); }),
      ...store.getDevices().filter(canAlarm).map(({ id }) => store.subscribeDevice(id, heard)),
      this.smart.subscribe(heard),
    ];
  }

  /** An alarm goes on: of a device, or of a limit somebody chose. An empty battery is none: that can last for weeks. */
  private alarming(): boolean {
    return this.store.getDevices().some((device) => dangerAlarms(device).some((one) => one.baseId !== BATTERY.alarm))
      || this.smart.pastLimits().some((past) => past.level === 'alarm');
  }

  /** The screen can be switched off here: a page of the app on the hub, which a flow can wake, with Fully that can switch it. */
  private canOff(): boolean {
    return this.env.served !== undefined && canSwitch(this.fully);
  }

  /** A page that starts at night with Off chosen and the screen off was preceded by one that switched it off: the night image. */
  private startsDark(): boolean {
    return this.canOff() && this.state.wall.on && offAtNight(this.state.wall.screen) && this.wall.night && this.screen.isOn() === false;
  }

  /** The screen came on by the power button or by Fully itself: somebody is there, and sees the night image a while. */
  private screenWoken(): void {
    this.trial.outside();
    this.litUntil = Date.now() + NIGHT_REST_MS;
    this.requestUpdate();
  }

  /** Whether something keeps the screen on at night now; it is looked at again when that is over. */
  private screenLit(): boolean {
    const now = Date.now();
    const until = Math.max(this.litUntil, this.wallMessage || this.wallCamera ? this.messageLitUntil : 0);
    if (until !== this.litTimerAt) {
      if (this.litTimer !== null) this.env.clearTimeout(this.litTimer);
      [this.litTimer, this.litTimerAt] = [null, until];
      if (until > now) this.litTimer = this.env.setTimeout(() => { [this.litTimer, this.litTimerAt] = [null, 0]; this.requestUpdate(); }, until - now);
    }
    return until > now;
  }

  /** The light of the screen as the rest screen, the night and an alarm at night want it; at night perhaps off. */
  private applyScreen(): void {
    if (!this.fully || !this.state) return;
    const { leaving } = this.wall;
    // the brightness comes back as soon as it begins to go
    const shown = leaving ? 'none' : this.wall.shown;
    // arranging, or a window as narrow as a phone, has no rest screen and is not dimmed at night either
    const look = shown === 'none' && (this.handheld || this.state.editing) ? 'day' : this.wall.look;
    const alarm = this.alarming();
    // an alarm breaks a trial off: the screen is wanted on for it, day or night
    if (this.trial.trying && alarm) this.trial.abort();
    const wanted = screenWanted(shown, look, this.state.wall.screen, look === 'night' && alarm, { can: this.canOff(), lit: this.screenLit(), trying: this.trial.trying });
    this.screen.apply(wanted);
    // Fully that would not switch the screen off: the trial did not work
    if (this.trial.trying && !wanted.on && !this.screen.off) this.trial.outside();
  }

  /** Off for a minute and a half, to see whether Off works on this tablet; only where the screen can be switched off. */
  private tryOff(): void {
    if (this.canOff() && !this.trial.busy) this.trial.start(this.state.wall.screen.offTried);
  }

  /** A trial of the screen off, kept at once on this device and in its settings; null: none. */
  private keepTried(tried: OffTried | null): void {
    const storage = safeStorage(() => window.localStorage);
    try {
      if (tried === null) storage.removeItem(TRIED_KEY);
      else storage.setItem(TRIED_KEY, JSON.stringify(tried));
    } catch {
      // the settings keep it as well
    }
    const { wall } = this.state;
    this.controller.setWall({ ...wall, screen: { ...wall.screen, offTried: tried } });
  }

  /**
   * A page that stopped during a trial kept its mark, perhaps not its settings: once they were read, the newer one counts.
   * Not before: what is chosen before the settings are read goes over them.
   */
  private readTried(): void {
    if (this.triedRead || this.state.phase !== 'dashboard' || !this.canOff()) return;
    this.triedRead = true;
    let kept: OffTried | null = null;
    try {
      kept = normalizeTried(JSON.parse(safeStorage(() => window.localStorage).getItem(TRIED_KEY) ?? 'null'));
    } catch {
      return;
    }
    const { wall } = this.state;
    const now = wall.screen.offTried;
    if (kept && (now === null || kept.at > now.at || (kept.at === now.at && kept.ok !== now.ok))) this.controller.setWall({ ...wall, screen: { ...wall.screen, offTried: kept } });
  }

  protected override updated(): void {
    if (this.started && this.state) {
      this.readTried();
      this.readThemePhotos();
      this.measureCard();
    }
    // the editor tells that it closes, not that it went with the whole dashboard: the next one asks for itself
    if (this.boxesAsked && this.renderRoot.querySelector('mh-theme-panel')?.open !== true) this.boxesAsked = false;
    this.applyScreen();
    if (this.started && this.state) {
      this.applyPlay();
      this.followFrames();
    }
    // a rest screen makes it a wall tablet that flows can reach, a phone has none; with the screen off it listens on
    if (this.started && this.state) this.env.served?.wall?.set({ rest: this.state.wall.on && !this.handheld, fully: this.fully !== null, dark: this.screen.off });
    // at rest, as on a wall tablet, a page paired from outside looks at the hub less often
    if (this.started) this.env.synced?.link.rest(this.wall.shown !== 'none');
    if (this.started) this.tellResting();
    if (this.started) this.followFaces();
    // a question of a widget that went without a yes
    if (this.widgetQuestion && (!this.asking || this.question !== this.widgetQuestion.question)) this.endWidgetQuestion(false);
    this.followReads();
    if (!this.state) return;
    this.watchOpen();
    // over a pop-up every window and question has a step of its own, so going back closes that first
    if (this.started) this.popups.overlays(this.overlays().length);
    this.keepSafe();
    this.followTaking();
    if (this.state.phase === 'connect' && this.env.served) this.fetchStartEarly();
    // until it is there it is no screen of its own
    if (this.onboarding && !this.startShown) return;
    const screen = this.state.phase === 'connect' ? 'connect' : this.onboarding ? 'onboarding' : 'dashboard';
    const board = screen === 'dashboard' ? this.state.boardId : null;
    if (board !== this.shownBoard) toTopOfPage();
    this.shownBoard = board;
    const previous = this.shownScreen;
    this.shownScreen = screen;
    this.fetchLater();
    if (previous === null || previous === screen) return;
    const target = this.renderRoot.querySelector<HTMLElement & { updateComplete?: Promise<unknown>; focusContent?: () => void }>(screen === 'connect' ? 'mh-connect-screen, mh-pair-screen' : screen === 'onboarding' ? 'mh-onboarding' : 'mh-dashboard');
    void (target?.updateComplete ?? Promise.resolve()).then(() => {
      if (screen === 'dashboard') target?.focusContent?.();
      else target?.focus({ preventScroll: true });
    });
  }

  /** All blocks of the open dashboard in flowing or left-then-right order. */
  private boardBlocks(): Block[] {
    return this.state.board ? (this.state.board.blocks ?? [...this.state.board.left, ...this.state.board.right]) : [];
  }

  /** What the change makes meaningless goes for good: a pop-up, panel or dialog without its subject, a notice whose step is not the next to undo. */
  private closeStale(): void {
    this.popups.refresh();
    void this.closeMenuOfNothing();
    const { editPanel, state } = this;
    const blocks = this.boardBlocks();
    const inPanel = state.board?.arrangement?.kind === 'panel';
    const stale = editPanel === null ? false
      : editPanel.kind === 'news' ? state.editing || state.news.length === 0
        : editPanel.kind === 'own' ? state.wall.kiosk
        : !state.editing || (editPanel.kind === 'layout' ? this.openDashboard() === undefined
          : editPanel.kind === 'add' ? (editPanel.sectionId === null ? !inPanel : !this.sectionOf(editPanel.sectionId))
            : editPanel.kind === 'tile' ? this.findTile(editPanel.tileId) === null
              : editPanel.kind === 'show' ? (editPanel.target === 'tile' ? this.findTile(editPanel.id) === null : !this.sectionOf(editPanel.id))
                : !blocks.some((b) => b.type === 'hero' && b.id === editPanel.sectionId));
    if (stale) this.editPanel = null;
    if (this.listOpen && !this.listSpec()) this.listOpen = null;
    const renamed = this.sectionDialog?.sectionId ?? null;
    if (this.sectionDialog && (!state.editing || (renamed !== null && !this.sectionOf(renamed)))) this.sectionDialog = null;
    const named = this.boardDialog === 'new' ? null : this.boardDialog;
    if (!state.editing || (named && named.dashboardId !== state.boardId)) this.boardDialog = null;
    if (!state.editing || this.greetingOpen !== state.boardId) this.greetingOpen = null;
    if (this.panelConfirm && (!state.editing || this.panelConfirm.dashboardId !== state.boardId)) this.panelConfirm = null;
    const behind = this.backdropOpen;
    if (behind && (behind.kind === 'room' ? state.boardId !== ROOMS_ID || !this.roomOf(behind.roomId)
      : behind.dashboardId !== state.boardId || !this.openDashboard() || (behind.kind === 'section' && (!state.editing || !this.sectionOf(behind.sectionId))))) this.backdropOpen = null;
    this.closeStalePlan();
    const notice = this.undoNotice;
    if (!notice || notice.step === state.undoId) return;
    this.undoNotice = null;
    const bar = this.renderRoot.querySelector<MhSnackbar>('mh-snackbar');
    if (bar?.message === notice.message) bar.hide();
  }

  /** Nobody can draw on a plan that is not there any more, or that this device may not change: it closes, and that is told to who did not do it. */
  private closeStalePlan(): void {
    const { planEdit, state } = this;
    if (!planEdit) return;
    const there = state.layout.dashboards.find(({ id }) => id === planEdit.boardId)?.sections?.some(({ id, plan }) => id === planEdit.sectionId && plan) === true;
    const may = this.controller.status().canArrange !== false;
    if (there && may && state.boardId === planEdit.boardId) return;
    this.planEdit = null;
    if (!this.undoing && (!there || !may)) this.notify({ text: this.ctx.t(there ? 'plan.closed.mayNot' : 'plan.closed.gone'), icon: 'info' });
  }

  /**
   * What a menu hangs from can go with a change of the layout, and with what a condition or another screen hides. It goes
   * only when the page is drawn again: by then that is done.
   */
  private async closeMenuOfNothing(): Promise<void> {
    if (!this.floatMenu?.open) return;
    await this.focusThen(async () => {
      if (!this.floatMenu?.open || !this.menuAt || !isGoing(this.menuAt)) return;
      this.floatMenu.dismiss(false);
      this.keepFocus();
    });
  }

  /** The rail and the header labels open a panel; a dashboard closes it. One floating panel at a time. */
  private navigate(to: RailTarget, at: TemplateKind | null = null): void {
    const fromPopup = this.popups.isOpen;
    this.afterPopups(() => {
      this.sizing = false;
      if (to === 'theme' || to === 'settings') {
        if (this.state.wall.kiosk) return;
        this.controller.closeDevice();
        this.editPanel = null;
        this.backdropOpen = null;
        this.panel = to;
        this.kindAt = at;
        return;
      }
      this.panel = 'none';
      const id = to.slice('board:'.length);
      // only there while arranging, so that goes on
      const arranging = this.state.editing && (id === PANELS_ID || this.isPanel(id));
      this.controller.openBoard(id === PANELS_ID ? (this.isPanel(this.state.boardId) ? this.state.boardId : this.panels()[0]?.id ?? OVERVIEW_ID) : id);
      if (arranging) this.controller.setEditing(true);
      // the tile the focus went back to went with its dashboard
      if (fromPopup) this.keepFocus();
    });
  }

  private startSizing(): void {
    this.afterPopups(() => {
      this.panel = 'none';
      this.controller.closeDevice();
      this.sizing = true;
    });
  }

  private toggleEdit(): void {
    // on the panel itself its pages are only used
    if (this.phone || (this.hangs && !this.state.editing && this.isPanel(this.state.boardId))) return;
    this.afterPopups(() => {
      // that is about the dashboard, so it is there again
      this.planEdit = null;
      if (!this.state.editing) {
        this.pointing = false;
        this.markNext('edit');
      }
      this.controller.setEditing(!this.state.editing);
    });
  }

  /** The dashboard for a small panel that this device starts with: then it is one, however wide its window is. */
  private get ownPanel(): DashboardLayout | null {
    const board = this.state?.layout.dashboards.find(({ id }) => id === this.state.startBoard);
    return board && isPages(board) ? board : null;
  }

  /** This device is a small panel on the wall, also while the dashboard it is for is gone. */
  private get hangs(): boolean {
    return this.ownPanel !== null || this.panelLost;
  }

  /** As narrow as a phone, and no small panel: such a window has no rest screen and no night. */
  private get handheld(): boolean {
    return this.phone && !this.hangs;
  }

  /** Whether its dashboard went, on another device too: then it is asked again which one it is. One that comes back opens again. */
  private followPanel(): void {
    const { phase, startBoard, layout, boardId, editing } = this.state;
    if (phase !== 'dashboard' || this.controller.status().demo) return;
    const own = this.ownPanel?.id ?? null;
    if (own !== null && this.kept(PANEL_KEY) !== own) this.keep(PANEL_KEY, own);
    const lost = startBoard !== null && !layout.dashboards.some(({ id }) => id === startBoard) && this.kept(PANEL_KEY) === startBoard;
    if (lost === this.panelLost) return;
    this.panelLost = lost;
    if (lost) this.panelAsked = false;
    else if (own !== null && !editing && boardId === OVERVIEW_ID) queueMicrotask(() => this.controller.openBoard(own));
  }

  private readonly nameOfTile = (tileId: string): string => this.tileName(tileId);

  private addPage(): void {
    const id = `own:${this.controller.newId('s')}`;
    this.edit({ type: 'add-section', dashboardId: this.state.boardId, section: { id, kind: 'own', column: 'left', name: null, icon: null, tiles: [], hero: null }, index: Infinity });
    void this.focusThen((screen) => screen.focusSection(id));
  }

  /** Whether to ask which small panel this is: once, on a small screen that is about square, before anything else was chosen. */
  private get asksPanel(): boolean {
    const { startBoard, phase, editing } = this.state;
    if (phase !== 'dashboard' || (startBoard !== null && !this.panelLost) || editing || this.panelAsked || this.wall.shown !== 'none' || this.controller.status().demo) return false;
    const [side, long] = [window.screen.width, window.screen.height].sort((a, b) => a - b) as [number, number];
    return side > 0 && side <= PHONE_SIDE_MAX_PX && long <= side * SQUARE && screenTouch().touched && this.panels().length > 0 && (this.panelLost || this.kept(PANEL_ASKED_KEY) !== 'yes');
  }

  /** `id`: undefined when nobody answered, so that it is asked again the next time. */
  private onPanelChosen(id: string | null | undefined): void {
    this.panelAsked = true;
    if (id === undefined) { this.requestUpdate(); return; }
    this.keep(PANEL_ASKED_KEY, 'yes');
    if (id !== null) this.onPagesGo({ board: id });
    else if (this.panelLost) this.controller.setStartBoard(null);
    this.requestUpdate();
  }

  private onPagesGo(go: PagesGo): void {
    if (go === 'settings') { this.navigate('settings'); return; }
    if (go !== 'usual') this.controller.setStartBoard(go.board);
    this.navigate(`board:${go === 'usual' ? OVERVIEW_ID : go.board}`);
  }

  /** What kind of screen this is, for everything that asks: a wall tablet, else what somebody said it is, else what it looks like. */
  private screenNow(): ScreenKind {
    return screenKind({ wall: this.state.wall.on || this.hangs, ...screenTouch(), chosen: this.chosenScreen });
  }

  private get chosenScreen(): DeviceKind | null {
    if (this.screenChoice !== undefined) return this.screenChoice;
    const kept = this.kept(SCREEN_KIND_KEY);
    return kept === 'phone' || kept === 'tablet' || kept === 'laptop' ? kept : null;
  }

  private chooseScreen(kind: DeviceKind | null): void {
    this.screenChoice = kind;
    this.keep(SCREEN_KIND_KEY, kind);
  }

  /** What the settings say of this screen. */
  private thisScreen(): ThisScreen {
    const { touched, side } = screenTouch();
    return { chosen: this.chosenScreen, guess: kindOf(touched, side), wall: this.state.wall.on };
  }

  /** Whether this is a phone: however wide its window is now, and not when it hangs on the wall. */
  private isPhone(): boolean {
    return this.screenNow() === 'phone';
  }

  /** Whether a finger that goes across changes the dashboard here: on a phone with the bar below, unless it was switched off. */
  private swipes(): boolean {
    return this.phone && this.isPhone() && !this.state.wall.kiosk && this.swipeOn();
  }

  private swipeOn(): boolean {
    return this.swipeChoice ?? this.kept(SWIPE_KEY) !== 'off';
  }

  private chooseSwipe(on: boolean): void {
    this.swipeChoice = on;
    this.keep(SWIPE_KEY, on ? null : 'off');
  }

  /** Whether it is still to be told that it does. */
  private tellsSwipe(): boolean {
    return this.swipes() && !this.swipeKnown && this.kept(SWIPE_TIP_KEY) !== 'seen';
  }

  private knowSwipe(): void {
    this.swipeKnown = true;
    this.keep(SWIPE_TIP_KEY, 'seen');
  }

  /** The titles in a sketch, filled in at the moment it is made: it follows nothing. */
  private readonly sketchTexts = new FilledTexts(this, { ctx: () => this.ctx, uses: () => [], clock: false });

  /** What shows of a dashboard, or of the rooms, while a finger swipes to it. */
  private readonly sketchOf = (boardId: string): BoardSketch | null => {
    const { ctx } = this;
    const snapshot = this.store.getSnapshot();
    if (boardId === ROOMS_ID) return snapshot ? roomsSketch(roomsOf(snapshot, ctx.t), ctx.t('nav.rooms')) : null;
    this.sketchTexts.now = new Date();
    return boardSketch(this.controller.peekBoard(boardId), this.nameOfBoard(boardId), (id) => ctx.smart?.sectionHidden(id) === true,
      (section) => this.sketchTexts.fill(titleUse(sectionHere(section, ctx), ctx), sectionTitle(section, ctx.t)),
      (section) => ctx.style?.ownLetters === true && titleReadsReal(sectionHere(section, ctx), ctx));
  };

  /** Whether tiles can be made wider or narrower here: on a phone that may arrange, on a dashboard of its own. */
  private canSize(): boolean {
    return this.phone && this.state.phase !== 'connecting' && this.controller.status().canArrange !== false && this.openDashboard() !== undefined && this.state.board?.arrangement?.kind !== 'panel';
  }

  /** A tap on a tile while sizing: its other width on a phone, or why that cannot be. */
  private onTileSize({ tileId, wide, lock, name }: TileSizeDetail): void {
    const { t } = this.ctx;
    if (lock !== null) {
      this.notify({ text: t(SIZE_LOCKS[lock]), icon: 'info' });
      return;
    }
    this.edit({ type: 'set-phone-size', dashboardId: this.state.boardId, tileId, size: wide ? 'single' : 'wide' });
    this.announce(t(wide ? 'sizing.nowSingle' : 'sizing.nowWide', { name }));
  }

  private openDashboard(): DashboardLayout | undefined {
    return this.state.layout.dashboards.find((d) => d.id === this.state.boardId);
  }

  /** A tile of the open dashboard as it is drawn, and its section. */
  private findTile(tileId: string): { spec: TileSpec; section: Section } | null {
    for (const block of this.boardBlocks()) {
      const spec = block.type === 'section' ? block.section.tiles.find((tile) => tile.id === tileId) : undefined;
      if (spec && block.type === 'section') return { spec, section: block.section };
    }
    const panel = this.state.board?.panel;
    if (panel?.tile?.id === tileId && panel.sectionId) {
      return {
        spec: panel.tile,
        section: { id: panel.sectionId, kind: 'own', titleKey: 'tileSettings.panelSub', name: this.ctx.t('tileSettings.panelSub'), icon: 'grid_view', tiles: [panel.tile] },
      };
    }
    return null;
  }

  /** A tile as it is stored; on an automatic dashboard as freezing would store it. */
  private storedTile(tileId: string, spec: TileSpec): TileLayout {
    const board = this.state.layout.dashboards.find((d) => d.id === this.state.boardId);
    return board?.sections?.flatMap((section) => section.tiles).find((tile) => tile.id === tileId)
      ?? { id: tileId, spec, size: spec.size, label: null, icon: null, source: 'device' };
  }

  /** The name on a tile of the open dashboard. */
  private tileName(tileId: string): string {
    const spec = this.findTile(tileId)?.spec;
    if (!spec) return '';
    if (spec.kind === 'flow') return flowView(spec, this.store.getSnapshot()?.flows.find((f) => f.id === spec.flowId), this.ctx.t).name;
    if (spec.kind === 'widget') return widgetName(spec, this.ctx.t, (ref) => this.ownWidgetName(ref) || undefined);
    return tileView(spec, this.store.getDevice(spec.deviceId), this.ctx.t).name;
  }

  private notify(message: SnackbarMessage): void {
    this.renderRoot.querySelector<MhSnackbar>('mh-snackbar')?.show(message);
  }

  /** A short notice with "Ongedaan maken". */
  private notifyUndo(text: string, icon: IconName): void {
    const step = this.state.undoId;
    const message: SnackbarMessage = { text, icon, action: { label: this.ctx.t('edit.undo'), run: () => { if (this.state.undoId === step) this.undo(); } } };
    this.undoNotice = { step, message };
    this.notify(message);
  }

  private get dashboardScreen(): MhDashboard | null {
    return this.renderRoot.querySelector('mh-dashboard');
  }

  /** A step is being taken back: what goes with that is no surprise. */
  private undoing = false;
  private undo(): void {
    this.undoing = true;
    try { this.controller.undo(); } finally { this.undoing = false; }
    this.announce(this.ctx.t('edit.undone'));
    this.keepFocus();
  }

  /** Puts the focus somewhere on the dashboard once the panels and dialogs that close have given it back. */
  private async focusThen(act: (screen: MhDashboard) => Promise<void>): Promise<void> {
    await this.updateComplete;
    await new Promise((done) => { this.env.setTimeout(() => done(null), 0); });
    const screen = this.dashboardScreen;
    if (screen) await act(screen);
  }

  /** When what had the focus was taken away, it goes to the start of the content, or to the pop-up, instead of to nowhere. */
  private keepFocus(): void {
    void this.focusThen(async (screen) => {
      await screen.updateComplete;
      if (document.activeElement === null || document.activeElement === document.body) this.focusContent();
    });
  }

  private notifyFull(): void {
    this.notify({ text: this.ctx.t('edit.full'), icon: 'info' });
  }

  /** `called`: the name of a tile that goes, when nothing on the dashboard can say that. */
  private onEdit(edit: LayoutEdit, called?: string): void {
    if (edit.type === 'set-panel-tile' && edit.tile === null) {
      const { tile: prev, plan } = this.state.board?.panel ?? {};
      const name = plan ? planTitle(plan.name ?? this.ctx.t('section.own'), this.ctx.t) : prev ? this.tileName(prev.id) : '';
      this.edit(edit);
      if (plan ?? prev) this.notifyUndo(this.ctx.t('edit.tile.removed', { name }), 'delete');
      this.keepFocus();
      return;
    }
    if (edit.type !== 'remove-tile') {
      this.edit(edit);
      return;
    }
    const name = called ?? this.tileName(edit.tileId);
    const section = this.findTile(edit.tileId)?.section;
    const index = section?.tiles.findIndex((tile) => tile.id === edit.tileId) ?? 0;
    this.edit(edit);
    this.notifyUndo(this.ctx.t('edit.tile.removed', { name }), 'delete');
    if (section) void this.focusThen((screen) => screen.focusTileAt(section.id, index));
    else this.keepFocus();
  }

  // ----- making a floor plan -----

  /** Whether the app on the hub keeps what came with panels over the whole screen and floor plans; one of before would leave it out. Null: there is none. */
  private keepsPlans(): boolean {
    const { served, synced } = this.env;
    return served ? served.can?.()?.includes('panel-full') === true : synced ? synced.can()?.includes('panel-full') === true : true;
  }

  /** The same of a dashboard for a small panel: one of before would make an ordinary dashboard of it. */
  private keepsPages(): boolean {
    const { served, synced } = this.env;
    return served ? served.can?.()?.includes('pages') === true : synced ? synced.can()?.includes('pages') === true : true;
  }

  private mayPlan(): boolean {
    const { canArrange, kiosk } = this.controller.status();
    return canArrange !== false && kiosk !== true && this.keepsPlans();
  }

  /** Draws on the plan of a section, in the place of the dashboard. */
  private openPlan(open: PlanEditing): void {
    this.afterPopups(() => {
      if (!this.mayPlan() || !this.sectionOf(open.sectionId)?.plan) return;
      this.controller.closeDevice();
      this.panel = 'none';
      this.editPanel = this.backdropOpen = null;
      this.sizing = false;
      this.openings += 1;
      this.planEdit = { ...open, boardId: this.state.boardId };
    });
  }

  /**
   * What is drawn on now, for the dashboard. The editor is a window that comes later as the others, though it stands in the
   * page: until its script is there the dashboard stays, and whoever waits is told so.
   */
  private planShown(connecting: boolean): PlanEdit | null {
    let there = false;
    this.window('mh-plan-editor', !connecting && this.planEdit !== null, () => { this.planEdit = null; }, (shown) => { there = shown; return nothing; });
    return there ? this.planEdit : null;
  }

  /** A change in the editor. It is told when it is not taken, as the picture goes back to what it was. */
  private onPlanEdit({ edit, group }: PlanEditDetail): void {
    if (!this.edit(edit, group && `plan-${group}:${this.openings}`)) this.notify({ text: this.ctx.t('plan.notKept'), icon: 'error', tone: 'error' });
  }

  private askPlan({ question, ...ask }: PlanAskDetail): void {
    this.ask({
      ...question,
      run: () => {
        const { planEdit, state, ctx: { t } } = this;
        const plan = planEdit && this.sectionOf(planEdit.sectionId)?.plan?.view;
        const edit = this.dashboardScreen?.planAnswer(ask);
        if (!plan || !edit || state.boardId !== planEdit.boardId) return;
        const floor = plan.floors.find(({ id }) => id === ask.floorId);
        if (!this.edit(edit)) this.notify({ text: t('plan.notKept'), icon: 'error', tone: 'error' });
        else if (ask.what === 'remove-floor' && floor) this.notifyUndo(t('plan.floor.gone', { name: floorName(plan, floor, t) }), 'delete');
      },
    });
  }

  private askRemovePlan({ edit, question }: PlanRemoval): void {
    this.ask({
      ...question,
      run: () => {
        if (this.edit(edit)) this.notifyUndo(this.ctx.t('plan.removed'), 'delete');
        this.keepFocus();
      },
    });
  }

  /** A floor plan from the window to add something: a new one is drawn on at once, a copy fills the panel as it is. */
  private onAddPlan(from: SectionLayout | null): void {
    const { state: { boardId: dashboardId, board }, ctx: { t } } = this;
    this.editPanel = null;
    const { edit, open } = planAdded({ dashboardId, panel: board?.arrangement?.kind === 'panel', newId: `own:${this.controller.newId('s')}` }, from, t);
    if (!this.edit(edit)) { this.notifyFull(); return; }
    if (open) { this.openPlan(open); return; }
    this.notifyUndo(t('add.added', { name: planTitle(from?.name ?? t('section.own'), t), section: t('tileSettings.panelSub') }), 'check_circle');
    this.keepFocus();
  }

  /** A section of the open dashboard. */
  private sectionOf(sectionId: string): Section | undefined {
    return this.boardBlocks().flatMap((b) => (b.type === 'section' ? [b.section] : [])).find((section) => section.id === sectionId);
  }

  /** What a section of the open dashboard is called; a page without a name by its number, as where it is arranged. */
  private nameOfSection(section: Section): string {
    const at = section.name === null && this.isPanel(this.state.boardId) ? (this.openDashboard()?.sections ?? []).filter(isPage).findIndex(({ id }) => id === section.id) : -1;
    return at < 0 ? sectionTitle(section, this.ctx.t) : this.ctx.t('pages.page', { n: at + 1 });
  }

  /** Where a section or hero of the open dashboard stands. */
  private placeOfBlock(id: string): { column: Column; index: number } | null {
    if (this.state.board?.blocks) {
      const index = this.state.board.blocks.findIndex((b) => (b.type === 'hero' ? b.id : b.section.id) === id);
      return index === -1 ? null : { column: 'left', index };
    }
    for (const column of ['left', 'right'] as const) {
      const index = this.state.board?.[column].findIndex((b) => (b.type === 'hero' ? b.id : b.section.id) === id) ?? -1;
      if (index !== -1) return { column, index };
    }
    return null;
  }

  /** One floating panel at a time. */
  private openEditPanel(panel: EditPanel): void {
    this.controller.closeDevice();
    this.panel = 'none';
    this.backdropOpen = null;
    this.openings += 1;
    this.addAt = null;
    this.editPanel = panel;
  }

  /** Whoever waits for the answer to a question that is not there any more hears that there is none. */
  private endQuestion(): void {
    const { no } = this.question;
    delete this.question.no;
    no?.();
  }

  private ask(question: Question): void {
    this.endQuestion();
    this.question = question;
    this.asking = true;
  }

  /** A short tap on something dangerous. */
  private askDanger({ deviceId, capabilityId, value }: DangerDetail): void {
    const device = this.store.getDevice(deviceId);
    if (!device || !isGuarded(device, capabilityId)) return;
    const question: Question = { ...dangerQuestion(device, capabilityId, value, this.ctx.t), dangerAt: Date.now(), run: () => this.ctx.actions.guard(deviceId, capabilityId, value) };
    this.ask(question);
    this.env.setTimeout(() => { if (this.question === question) this.asking = false; }, ASK_MS);
  }

  /**
   * A tile's own tap that starts a flow: at once and said so, or on a guarded device after a question, unless it was held.
   * Where no flow can start the question is not asked: starting says why not.
   */
  private tileFlow({ flowId, flowKind, name: called, guardedBy, held }: FlowTapDetail): void {
    const { t } = this.ctx;
    const name = called.trim() || t('flows.unnamed');
    const start = (): void => {
      void this.ctx.actions.startFlow(flowId, flowKind).then((started) => { if (started) this.notify({ text: t('notify.flowStarted', { name }), icon: 'check_circle' }); });
    };
    const { route, canStartFlows } = this.controller.status();
    if (guardedBy === null || held || route === null || (!canStartFlows && !isButton(flowId))) { start(); return; }
    const question: Question = { heading: t('smart.tap.ask', { name }), text: t('smart.tap.askText', { device: guardedBy }), ok: t('smart.tap.start'), dangerAt: Date.now(), run: start };
    this.ask(question);
    this.env.setTimeout(() => { if (this.question === question) this.asking = false; }, ASK_MS);
  }

  // ----- widgets that draw tiles -----

  /** Hands out their places and does what is chosen; null: as long as the house has none. */
  private faces: TileWidgets | null = null;
  private facesComing = false;

  /** Fetches what they need once there is one, and tells it what lies over the page. */
  private followFaces(): void {
    this.faces?.follow(this.windowOpen(), this.wall.shown !== 'none');
    const library = this.widgetLibrary!;
    if (this.faces || this.facesComing || !library.list().some((widget) => drawsKinds(widget).length > 0)) return;
    this.facesComing = true;
    const { signal } = this.gone;
    void import('./tile-widgets').then(({ createTileWidgets }) => {
      if (signal.aborted) return;
      this.faces = createTileWidgets({ library, signal, ctx: () => this.ctx, inBrowser: !this.env.served && !this.env.synced, notify: (message) => this.notify(message), renew: () => this.renew() });
      this.ctx.widgets!.pool = this.faces.pool;
      this.renew();
    }).catch(() => {}).finally(() => { this.facesComing = false; });
  }

  private onSetFace(detail: SetFace): void {
    if (this.faces) { void this.faces.set(detail); return; }
    // what it takes did not come: the window drops the choice
    this.renew();
    this.notify({ text: this.ctx.t('ownWidgets.unreachable'), icon: 'error' });
  }

  /** Every part draws again with what it asks of the app. */
  private renew(): void {
    this.ctx = { ...this.ctx };
    this.requestUpdate();
  }

  /** The kind of tile whose page Theme opens at. */
  private kindAt: TemplateKind | null = null;

  // ----- the workbench, and own widgets that come into the house -----

  /** Where the window with own widgets is to go at once; null: it begins as it always does. */
  private addAt: OwnStand | null = null;
  /** Whether that window is one to read in, also while it goes away. */
  private addReads = false;

  /** Whether this screen can only read what the own widgets are made of: too narrow to make one, or not allowed to. */
  private readsWidgets(): boolean {
    return (this.phone || this.controller.status().canArrange === false) && (this.widgetLibrary?.list().length ?? 0) > 0;
  }

  /** Work of somebody else that was changed in the workbench: it comes in as any code does, after the window told what it wants. */
  private takeIn(code: string): void {
    if (this.editPanel?.kind !== 'add') {
      this.controller.setEditing(true);
      this.openAdd();
    }
    this.addAt = { kind: 'import', given: code };
    this.requestUpdate();
  }

  /** What was made in the workbench: into the house, only at home and by who may arrange. */
  private readonly installMade = async ({ widget, stores }: InstallWidget): Promise<boolean> => {
    const no = this.env.synced ? 'ownWidgets.atHome' : this.controller.status().canArrange === false ? 'ownWidgets.refused' : null;
    if (no === null) return this.installWidget({ widget, ...(stores ? { stores } : {}) }, true);
    this.notify({ text: this.ctx.t(no), icon: 'error' });
    return false;
  };

  private renderWorkbench() {
    const { served, synced } = this.env;
    const ask = this.benchOpen;
    return this.window('mh-workbench-host', ask !== null, () => { this.benchOpen = null; }, (shown, close) => html`<mh-workbench-host .ctx=${this.ctx} .ask=${shown ? ask : null} .from=${this.widgetFrom}
      .look=${{ style: this.shownStyle(), seed: this.shownSeed(), mode: this.shownMode(), density: this.shownDensity() }} ?readonly=${this.controller.status().canArrange === false}
      ?atHome=${served !== undefined} ?keyOnly=${!served && !synced} .can=${served?.can?.() ?? null} .install=${this.installMade}
      @close=${close} @notice=${(e: CustomEvent<WorkbenchNotice>) => this.notify(e.detail)} @take-in=${(e: CustomEvent<{ code: string }>) => this.takeIn(e.detail.code)}></mh-workbench-host>`);
  }

  /**
   * An own widget into the house; false when it did not come, which is told. `made`: it was made here, and who made it tells
   * that it came; nothing that comes in with a code or a file is ever that.
   */
  private async installWidget({ widget, stores }: InstallWidget, made = false): Promise<boolean> {
    const { t } = this.ctx;
    const { served, synced } = this.env;
    const isIn = (): boolean => this.widgetLibrary?.list().some((kept) => kept.id === widget.id) ?? false;
    const fresh = stores === 'new';
    const here = !served && !synced;
    // the app on the hub begins with new storage in one go; without it the page does, and only for one that there is room for
    const begins = fresh && here && (isIn() || (this.widgetLibrary?.list().length ?? 0) < MAX_WIDGETS);
    const back = begins ? await this.beginStores(widget) : null;
    if (begins && !back) return false;
    const done = await this.widgetLibrary?.change([{ add: widget, ...(fresh ? { fresh } : {}), ...(made ? { made } : {}) }]) ?? 'refused';
    if (done !== 'ok') await back?.();
    const name = widgetText(widget.name, t.language);
    // a full list takes nothing in, and says so
    if (done === 'ok' && !isIn()) { this.notify({ text: t('ownWidgets.full'), icon: 'error' }); return false; }
    if (done === 'ok' && made) return true;
    // an app of before says no to a widget of the second version; a page that opened before the hub answered did not know it is one
    const old = done === 'refused' && widget.version === 2 && served !== undefined && !served.can?.()?.includes('widgets-2');
    this.notify(done === 'ok' ? { text: t('ownWidgets.installed', { name }), icon: 'check_circle' }
      : { text: t(old ? 'ownWidgets.oldApp' : done !== 'refused' ? 'ownWidgets.unreachable' : here ? 'stores.failedHere' : 'ownWidgets.refused'), icon: 'error' });
    return done === 'ok';
  }

  /**
   * New storage for every tile of an own widget, where this browser keeps it: first the tiles, then what was there is
   * closed, so whatever still points at it reads nothing. The new version comes only when both are done; what this gives
   * puts everything back when it cannot come after all, as then the one that was there still runs. Null: nothing began.
   */
  private async beginStores({ id }: WidgetFile): Promise<(() => Promise<void>) | null> {
    const [widget, client, before] = [`own:${id}`, this.stores.client(), new Map<string, string>()];
    const other = (was: string): string => {
      const now = newStoreId();
      before.set(now, was);
      return now;
    };
    if (client && this.controller.freshStores(widget, other)) {
      const open = client.infos.get()?.filter((one) => one.widget === widget && !one.closed).map((one) => one.id) ?? [...before.values()];
      const back = async (): Promise<void> => {
        for (const store of open) await client.manage({ open: store });
        this.controller.freshStores(widget, (now) => before.get(now) ?? now);
      };
      if (await client.manage({ close: widget }) === 'ok') return back;
      await back();
    }
    this.notify({ text: this.ctx.t('stores.failedHere'), icon: 'error' });
    return null;
  }

  /** On how many tiles the own widget with this id stands, on every dashboard together; also when the house does not have it. */
  private placesOf(id: string): number {
    const ref = `own:${id}`;
    return this.state.layout.dashboards.flatMap((d) => d.sections ?? []).flatMap((s) => s.tiles).filter((tile) => tile.spec.kind === 'widget' && tile.spec.widget === ref).length;
  }

  /** An own widget out of the house, after a question that says where it is placed. */
  private askRemoveWidget({ widget, goes }: RemoveWidget): void {
    const { t } = this.ctx;
    // paired from outside: own widgets are only changed at home
    if (this.env.synced) { this.notify({ text: t('ownWidgets.atHome'), icon: 'home' }); return; }
    const name = widgetText(widget.name, t.language);
    this.ask({
      heading: t('ownWidgets.removeTitle', { name }), text: goes, ok: t('ownWidgets.remove'),
      run: () => {
        void this.widgetLibrary?.change([{ remove: widget.id }]).then((done) => {
          this.notify(done === 'ok' ? { text: t('ownWidgets.removed', { name }), icon: 'delete' } : { text: t(done === 'refused' ? 'ownWidgets.refused' : 'ownWidgets.unreachable'), icon: 'error' });
        });
      },
    });
  }

  /** What the settings of a widget that are open read from the hub is read meanwhile, and they are drawn again when it comes. */
  private followReads(): void {
    const wanted = this.readsWanted;
    this.readsWanted = new Set();
    for (const [kind, stop] of this.readsHeard) if (!wanted.has(kind)) { stop(); this.readsHeard.delete(kind); }
    for (const kind of wanted) {
      if (this.readsHeard.has(kind)) continue;
      // what is known already was drawn: only what comes after
      let drawn = false;
      this.readsHeard.set(kind, this.hubSources[kind].listen(() => { if (drawn) this.requestUpdate(); }));
      drawn = true;
    }
  }

  /** A variable changed from a widget: only to a value of its own kind; read again once the hub has it. */
  private async setVariableForWidget(variable: Variable, value: boolean | number): Promise<boolean> {
    const allowed = variableChange(variable, value);
    if (allowed === null) return false;
    const done = await this.controller.setVariable(variable.id, allowed);
    if (done) this.hubSources.variables.refresh();
    return done;
  }

  /** A new number for a variable, asked in its small window: the number after Done, null otherwise. */
  private askNumber(variable: Variable): Promise<number | null> {
    if (variable.type !== 'number' || typeof variable.value !== 'number') return Promise.resolve(null);
    // one window at a time: one that was open ends without a number
    this.numberAsk?.done(null);
    return new Promise((done) => {
      const asked = { variable, done: (value: number | null) => { if (this.numberAsk === asked) { this.numberAsk = null; this.requestUpdate(); } done(value); } };
      this.numberAsk = asked;
      this.requestUpdate();
    });
  }

  /** A question a widget brought up, and how it ends: yes, or anything else. */
  private widgetQuestion: { question: Question; done(yes: boolean): void } | null = null;

  /** Something dangerous a widget wants: the same question as a tap on a tile, which says which widget asks. */
  private askForWidget(deviceId: string, capabilityId: string, value: CapabilityValue, widgetName: string): Promise<boolean> {
    const device = this.store.getDevice(deviceId);
    if (!device || !isGuarded(device, capabilityId) || this.asking) return Promise.resolve(false);
    return new Promise((done) => {
      const asked = dangerQuestion(device, capabilityId, value, this.ctx.t);
      const question: Question = { ...asked, text: this.ctx.t('widget.asks', { name: widgetName, text: asked.text }), dangerAt: Date.now(), run: () => { this.endWidgetQuestion(true); } };
      this.widgetQuestion = { question, done };
      this.ask(question);
      this.env.setTimeout(() => { if (this.question === question) this.asking = false; }, ASK_MS);
    });
  }

  /**
   * A mood from a widget. Held, it is set at once. A tap reads that mood afresh and works out again what it sets: something
   * guarded, or a device the page does not know, is asked about first, whatever the key may do itself, since a mood
   * needs only its own right. The app on the hub that wants the question after all gets it too.
   */
  private async setMoodForWidget(mood: Mood, held: boolean): Promise<boolean> {
    if (held) return (await this.controller.setMood(mood.id, true)) === 'set';
    const fresh = await this.controller.readMood(mood.id);
    // what it sets now cannot be told: never set blind
    if (fresh === null) { this.notify({ text: this.ctx.t('moodWidget.failed'), icon: 'error', tone: 'error' }); return false; }
    const now = fresh ?? mood;
    const guards = moodGuards(now, (id) => this.store.getDevice(id));
    if (guards.length === 0) {
      const done = await this.controller.setMood(now.id, false);
      if (done !== 'confirm') return done === 'set';
    }
    if (!(await this.askMood(now, guards))) return false;
    return (await this.controller.setMood(now.id, true)) === 'set';
  }

  /** Whether a mood may be set: asked with the names of what it also sets; yes, or anything else. */
  private askMood(mood: Mood, guards: readonly MoodGuard[]): Promise<boolean> {
    if (this.asking) return Promise.resolve(false);
    const { t } = this.ctx;
    const names = [...new Set(guards.map((guard) => guard.name ?? t('moodWidget.unknownDevice')))];
    const text = names.length === 0 ? t('moodWidget.askSome', { name: mood.name })
      : t('moodWidget.askText', { name: mood.name, devices: new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(names) });
    return new Promise((done) => {
      const question: Question = { heading: t('moodWidget.ask', { name: mood.name }), text, ok: t('moodWidget.set'), dangerAt: Date.now(), run: () => { this.endWidgetQuestion(true); } };
      this.widgetQuestion = { question, done };
      this.ask(question);
      this.env.setTimeout(() => { if (this.question === question) this.asking = false; }, ASK_MS);
    });
  }

  private endWidgetQuestion(yes: boolean): void {
    const pending = this.widgetQuestion;
    this.widgetQuestion = null;
    pending?.done(yes);
  }

  private renderQuestion() {
    // the second tap of a double one neither answers it nor waves it away; below zero: the clock was set back
    const justAsked = (): boolean => {
      const { dangerAt } = this.question;
      const age = dangerAt === undefined ? SURE_MS : Date.now() - dangerAt;
      return age >= 0 && age < SURE_MS;
    };
    const close = () => { if (!justAsked()) this.asking = false; };
    const answer = () => {
      if (justAsked()) return;
      this.asking = false;
      delete this.question.no;
      this.question.run();
    };
    return html`<mh-dialog class="confirm" ?open=${this.asking} heading=${this.question.heading} @cancel=${(e: CustomEvent<{ by?: string } | null>) => { if (e.detail?.by === 'key') this.asking = false; else close(); }}>${this.question.text}
      <mh-button slot="actions" variant="text" data-autofocus @click=${close}>${this.ctx.t('section.dialog.cancel')}</mh-button>
      <mh-button slot="actions" @click=${answer}>${this.question.ok || this.ctx.t('section.remove.confirm')}</mh-button>
    </mh-dialog>`;
  }

  /** A section or the hero of the open dashboard goes; one with tiles in it is asked about first (5.3). */
  private onRemoveSection(sectionId: string): void {
    const { t } = this.ctx;
    const section = this.sectionOf(sectionId);
    const name = section ? this.nameOfSection(section) : t('hero.title');
    // the tiles that are stored, also those of a device that is away for a moment (6.2)
    const count = this.openDashboard()?.sections?.find((other) => other.id === sectionId)?.tiles.length ?? section?.tiles.length ?? 0;
    const remove = (): void => {
      this.editPanel = null;
      const place = this.placeOfBlock(sectionId);
      this.edit({ type: 'remove-section', dashboardId: this.state.boardId, sectionId });
      this.notifyUndo(t('section.removed', { name }), 'delete');
      if (place) void this.focusThen((screen) => screen.focusSectionAt(place.column, place.index));
    };
    if (count === 0) remove();
    else this.ask({ heading: t('section.remove.title', { name }), text: count === 1 ? t('section.remove.textOne') : t('section.remove.textMany', { count }), ok: t('section.remove.confirm'), run: remove });
  }

  /** Adds a section at the end of its column, or gives one its name and icon. */
  private onSectionDialog({ kind, name, icon, ...texts }: Named): void {
    const dialog = this.sectionDialog;
    this.sectionDialog = null;
    if (!dialog) return;
    const dashboardId = this.state.boardId;
    if (dialog.sectionId !== null) {
      this.edit({ type: 'set-section', dashboardId, sectionId: dialog.sectionId, name, icon, ...texts });
      return;
    }
    const { title, counter } = texts;
    const section: SectionLayout = kind === 'hero'
      ? { id: heroSectionId(dashboardId), kind: 'hero', column: dialog.column, name: null, icon: null, tiles: [], hero: null }
      : { id: `own:${this.controller.newId('s')}`, kind: 'own', column: dialog.column, name, icon, tiles: [], hero: null, ...(title ? { title } : {}), ...(counter === false ? { counter } : {}) };
    const before = this.state.layout;
    const group = dialog.placeRef === undefined ? undefined : `place:${dialog.placeRef}`;
    this.edit({ type: 'add-section', dashboardId, section, index: Infinity }, group);
    if (this.state.layout === before) { this.notifyFull(); return; }
    void this.focusThen((screen) => screen.focusSection(section.id));
    if (dialog.placeRef !== undefined && kind === 'own') this.controller.placeNew(dialog.placeRef, section.id, group);
  }

  /** The dialog was left without adding; when it was opened from a notice the edit mode ends with it. */
  private cancelSectionDialog(): void {
    const fromNotice = this.sectionDialog?.placeRef !== undefined;
    this.sectionDialog = null;
    if (fromNotice) this.controller.setEditing(false);
  }

  private renderSectionDialog() {
    const { t } = this.ctx;
    const dialog = this.sectionDialog;
    const section = dialog?.sectionId ? this.sectionOf(dialog.sectionId) : undefined;
    const ofApp = section !== undefined && section.kind !== 'own';
    const hero = this.boardBlocks().some((b) => b.type === 'hero');
    return this.window('mh-name-icon-dialog', dialog !== null && (dialog.sectionId === null || section !== undefined), () => this.cancelSectionDialog(), (shown, close) => html`<mh-name-icon-dialog .t=${t} ?hidden=${this.phone} ?open=${shown} heading=${t(section ? 'section.dialog.edit' : 'section.dialog.add')}
      confirmLabel=${t(section ? 'section.dialog.confirmSave' : 'section.dialog.confirmAdd')} .ctx=${this.ctx} .section=${section ?? null} .name=${section?.name ?? ''} .value=${section?.title ?? null} ?counter=${section?.counter !== false}
      namePlaceholder=${ofApp ? sectionTitle({ ...section, name: null }, t) : t('section.dialog.namePlaceholder')}
      .icon=${ofApp ? section.icon ?? null : section ? shownSectionIcon(section) : sectionIcon('own')} .autoIcon=${ofApp ? sectionIcon(section.kind) : null}
      kindChoice=${section || dialog?.placeRef !== undefined ? 'none' : 'section'} ?heroTaken=${hero}
      @confirm=${(e: CustomEvent<Named>) => this.onSectionDialog(e.detail)}
      @cancel=${close}></mh-name-icon-dialog>`);
  }

  /** A hero on the open dashboard, from its empty state. */
  private addHero(): void {
    this.sectionDialog = { sectionId: null, column: 'left' };
    this.onSectionDialog({ kind: 'hero', name: null, icon: null });
  }

  /** A new dashboard opens empty in the edit mode; the one that was open gets its name and icon. */
  private onBoardDialog({ name, icon, arrangement }: { name: string | null; icon: string | null; arrangement?: BoardArrangement | null }): void {
    const dialog = this.boardDialog;
    this.boardDialog = null;
    if (dialog === null) return;
    if (dialog !== 'new') {
      this.edit({ type: 'set-dashboard', dashboardId: dialog.dashboardId, name, icon });
      return;
    }
    const id = this.controller.newId('d');
    this.editPanel = null;
    this.edit({ type: 'add-dashboard', dashboard: { id, name, icon, sections: arrangement?.kind === 'pages' ? [{ id: `own:${this.controller.newId('s')}`, kind: 'own', column: 'left', name: null, icon: null, tiles: [], hero: null }] : [], ...(arrangement ? { arrangement } : {}) } });
    this.controller.openBoard(id);
    this.controller.setEditing(true);
  }

  private renderBoardDialog() {
    const { t } = this.ctx;
    const dialog = this.boardDialog;
    const board = dialog === null || dialog === 'new' ? undefined : this.state.layout.dashboards.find((one) => one.id === dialog.dashboardId);
    const overview = board?.id === OVERVIEW_ID;
    return this.window('mh-name-icon-dialog', dialog !== null, () => { this.boardDialog = null; }, (shown, close) => html`<mh-name-icon-dialog class="board" .t=${t} ?hidden=${this.phone} ?open=${shown} heading=${t(board ? 'board.edit.title' : 'board.new.title')} text=${board ? '' : t('board.new.text')}
      confirmLabel=${t(board ? 'section.dialog.confirmSave' : 'board.create')} .name=${board?.name ?? ''} namePlaceholder=${overview ? t('nav.overview') : t('board.namePlaceholder')}
      .icon=${overview ? board.icon : board ? boardIconOf(board) : 'dashboard'} .autoIcon=${overview ? 'dashboard' : null} kindChoice="none" ?chooseArrangement=${dialog === 'new'} ?choosePages=${this.keepsPages()}
      @confirm=${(e: CustomEvent<{ name: string | null; icon: string | null; arrangement?: BoardArrangement | null }>) => this.onBoardDialog(e.detail)} @cancel=${close}></mh-name-icon-dialog>`, 'mh-name-icon-dialog:board');
  }

  /** The window for the greeting; only while the dashboard is edited, so who looks at it has nothing of it in the page. */
  private renderGreeting() {
    if (!this.state.editing) return nothing;
    const { dashboards } = this.state.layout;
    const of = (id: string | null): ValueText | null => dashboards.find((board) => board.id === id)?.greeting ?? null;
    const dashboardId = this.greetingOpen;
    return this.window('mh-greeting-dialog', dashboardId !== null, () => { this.greetingOpen = null; }, (shown, close) => html`<mh-greeting-dialog .ctx=${this.ctx} ?hidden=${this.phone} ?open=${shown} .greeting=${of(dashboardId)} ?follows=${dashboardId !== OVERVIEW_ID} .overview=${of(OVERVIEW_ID)}
      @confirm=${(e: CustomEvent<ValueText | null>) => {
        this.greetingOpen = null;
        if (dashboardId !== null) this.edit({ type: 'set-greeting', dashboardId, greeting: e.detail });
      }}
      @cancel=${close}></mh-greeting-dialog>`);
  }

  /** The same window for what stands beside the time on a small panel. */
  private renderPagesValue() {
    if (!this.state.editing) return nothing;
    const dashboardId = this.valueOpen;
    const value = pagesOf(this.state.layout.dashboards.find((board) => board.id === dashboardId))?.value ?? null;
    return this.window('mh-greeting-dialog', dashboardId !== null, () => { this.valueOpen = null; }, (shown, close) => html`<mh-greeting-dialog class="beside-time" strip .ctx=${this.ctx} ?hidden=${this.phone} ?open=${shown} .greeting=${value}
      @confirm=${(e: CustomEvent<ValueText | null>) => {
        this.valueOpen = null;
        if (dashboardId !== null) this.edit({ type: 'set-pages-value', dashboardId, value: e.detail });
      }}
      @cancel=${close}></mh-greeting-dialog>`, 'mh-greeting-dialog:strip');
  }

  private renderBoardLook() {
    const board = this.openDashboard();
    const { look } = this.state;
    // the colour of this device or the house: a theme with a colour of its own shows that one itself
    const seed = lookChoice(look.role, look.device, look.house).seed;
    return this.window('mh-board-look-panel', this.boardLook && board !== undefined, () => { this.boardLook = false; }, (shown, close) => html`<mh-board-look-panel .t=${this.ctx.t} ?open=${shown} name=${board ? boardTitle(board, this.ctx.t) : ''}
      .theme=${board ? look.boards[board.id] ?? null : null} .themes=${look.themes} role=${look.role} seed=${seed} mode=${this.shownMode()} .files=${this.ctx.files} .backdrop=${(board?.backdrop ?? this.state.layout.backdrop)?.file ?? null} .reachable=${!this.phone && this.mayChoosePhotos()}
      @board-theme=${(e: CustomEvent<{ theme: string | null }>) => { if (board) this.controller.setBoardTheme(board.id, e.detail.theme); }}
      @close=${close}></mh-board-look-panel>`);
  }

  private boardMenu(board: DashboardLayout | undefined) {
    if (!board) return [];
    if (isPages(board)) return panelMenuGroups(boardTitle(board, this.ctx.t), this.ctx.t);
    const { dashboards } = this.state.layout;
    const overview = board.id === OVERVIEW_ID ? { automatic: board.sections === null } : null;
    return boardMenuGroups(boardTitle(board, this.ctx.t), { index: dashboards.indexOf(board), count: dashboards.length, inBar: inBar(board) }, overview, this.ctx.t);
  }

  private onBoardAction(action: BoardAction): void {
    const { dashboards } = this.state.layout;
    const dashboardId = this.state.boardId;
    const index = dashboards.findIndex((d) => d.id === dashboardId);
    switch (action) {
      case 'rename': this.boardDialog = { dashboardId }; return;
      case 'greeting': this.greetingOpen = dashboardId; return;
      case 'layout': this.openEditPanel({ kind: 'layout' }); return;
      case 'look': this.boardLook = true; return;
      case 'up': this.moveBoard(index - 1); return;
      case 'down': this.moveBoard(index + 1); return;
      case 'bar': if (dashboards[index]) this.edit({ type: 'set-in-bar', dashboardId, shown: !inBar(dashboards[index]) }); return;
      case 'reset': this.askReset(); return;
      case 'remove': this.askRemoveBoard(); return;
    }
  }

  /** Whether the open dashboard can be over the whole screen; an app on the hub of before would not keep that it was chosen. */
  private fullChoice(): FullChoice {
    const { board } = this.state;
    if (!board?.panel || !this.keepsPlans()) return 'none';
    const view = fullPanel({ corner: 'br', ...board.panel, full: true }, this.ctx, { ...this.fullHere, safe: false, editing: false, popup: false });
    if (view.full) return 'yes';
    return view.why === 'fully' ? 'fully' : board.panel.full ? 'tile' : 'none';
  }

  private onSetArrangement(arrangement: BoardArrangement | null): void {
    const dashboardId = this.state.boardId;
    const open = this.openDashboard();
    if (!open) return;
    if (arrangement?.kind !== 'panel' || open.arrangement?.kind === 'panel') {
      this.edit({ type: 'set-arrangement', dashboardId, arrangement });
      return;
    }
    const blocks = this.boardBlocks();
    const drawnTiles = blocks.flatMap((b) => (b.type === 'section' ? b.section.tiles : []));
    const hasHero = open.sections !== null ? open.sections.some((s) => s.kind === 'hero') : blocks.some((b) => b.type === 'hero');
    const totalTiles = open.sections !== null ? open.sections.reduce((n, s) => n + s.tiles.length, 0) : drawnTiles.length;
    const { t } = this.ctx;
    const options = drawnTiles.map((spec): ChoiceOption => {
      const label = this.tileName(spec.id);
      return widgetSpan(spec, this.widgetLibrary?.list())?.panel === false ? { id: spec.id, label: `${label} · ${t('ownWidgets.noPanel')}`, disabled: true } : { id: spec.id, label };
    });
    const plans = plansToKeep(this.state.layout, dashboardId, t);
    if (plans.alone) {
      this.edit({ type: 'set-arrangement', dashboardId, arrangement, ...keepFor(plans.options[0]!.id) });
      return;
    }
    options.unshift(...plans.options);
    const first = options.find((option) => !option.disabled);
    if (plans.options.length === 0 && !hasHero && totalTiles <= 1 && (first || options.length === 0)) {
      this.edit({ type: 'set-arrangement', dashboardId, arrangement });
      return;
    }
    const choice = this.renderRoot.querySelector('mh-board-layout-panel')?.shadowRoot?.querySelector<HTMLElement & { value: string }>('mh-choice-group');
    if (choice) choice.value = open.arrangement?.kind ?? 'standard';
    this.panelConfirm = { dashboardId, arrangement, tileId: first?.id ?? (options.length === 0 ? '' : null), options, plans: plans.options.length > 0 };
  }

  private renderPanelConfirm() {
    const c = this.panelConfirm;
    const { t } = this.ctx;
    const none = c?.tileId === null;
    const pick = t(c?.plans ? 'plan.keep' : 'boardLayout.panelConfirmPick');
    const pickMany = !none && (c?.options.length ?? 0) > 1;
    const cancel = (): void => {
      const choice = this.renderRoot.querySelector('mh-board-layout-panel')?.shadowRoot?.querySelector<HTMLElement & { value: string }>('mh-choice-group');
      if (choice) choice.value = this.openDashboard()?.arrangement?.kind ?? 'standard';
      this.panelConfirm = null;
    };
    const go = (): void => {
      if (!c) return;
      this.panelConfirm = null;
      this.edit({ type: 'set-arrangement', dashboardId: c.dashboardId, arrangement: c.arrangement, ...keepFor(c.tileId) });
    };
    return html`<mh-dialog class="panel-confirm-dialog" ?hidden=${this.phone} ?form=${pickMany} ?open=${c !== null} heading=${t('boardLayout.panelConfirmTitle')} @cancel=${cancel}>
      <div class="panel-confirm">
        <p>${t(none ? 'ownWidgets.panelNone' : c?.plans ? 'plan.keep.text' : 'boardLayout.panelConfirmBody')}</p>
        ${pickMany && c ? html`<div class="panel-confirm-pick">
          <h3>${pick}</h3>
          <div class="panel-confirm-list">
            <mh-radio-list label=${pick} .value=${c.tileId} .options=${c.options}
              @change=${(e: CustomEvent<{ value: string }>) => { if (this.panelConfirm) this.panelConfirm = { ...this.panelConfirm, tileId: e.detail.value }; }}></mh-radio-list>
          </div>
        </div>` : nothing}
      </div>
      <mh-button slot="actions" variant="text" data-autofocus @click=${cancel}>${t('section.dialog.cancel')}</mh-button>
      <mh-button slot="actions" @click=${go}>${t('boardLayout.panelConfirmGo')}</mh-button>
    </mh-dialog>`;
  }

  private onSetPanelTile(tile: TileLayout | undefined, name: string): void {
    if (!tile) return;
    this.editPanel = null;
    const before = this.state.layout;
    this.edit({ type: 'set-panel-tile', dashboardId: this.state.boardId, tile });
    if (this.state.layout === before) { this.notifyFull(); return; }
    this.showFresh([tile.id]);
    const appRow = tile.spec.kind === 'widget' ? this.appRows.get(tile.spec.widget) : undefined;
    const settable = tile.spec.kind === 'widget' && (wantsSettings(tile.spec.widget) || (appRow !== undefined && appSettings(appRow, this.ctx.t.language, '').length > 0));
    if (settable) this.openEditPanel({ kind: 'tile', tileId: tile.id });
    this.notifyUndo(this.ctx.t('add.added', { name, section: this.ctx.t('tileSettings.panelSub') }), 'check_circle');
  }

  private moveBoard(index: number): void {
    this.edit({ type: 'move-dashboard', dashboardId: this.state.boardId, index });
    const { dashboards } = this.state.layout;
    const board = this.openDashboard();
    if (board) this.announce(this.ctx.t('board.moved', { name: boardTitle(board, this.ctx.t), index: dashboards.indexOf(board) + 1, count: dashboards.length }));
  }

  /** The open dashboard goes, after a question; then the first one opens. */
  private askRemoveBoard(): void {
    const { t } = this.ctx;
    const board = this.openDashboard();
    if (!board) return;
    const name = boardTitle(board, this.ctx.t);
    this.ask({
      heading: t('board.remove.title', { name }), text: t('board.remove.text'), ok: t('board.remove.confirm'),
      run: () => {
        this.editPanel = null;
        this.edit({ type: 'remove-dashboard', dashboardId: board.id });
        this.notifyUndo(t('board.removed', { name }), 'delete');
      },
    });
  }

  /** New tiles at the end of a section: they light up, and a notice says where they are. */
  private onAddTiles(sectionId: string, tiles: TileLayout[], name: string): void {
    const section = this.sectionOf(sectionId);
    if (!section) return;
    const before = this.state.layout;
    const page = this.isPanel(this.state.boardId) ? this.openDashboard()?.sections?.find(({ id }) => id === sectionId) : undefined;
    this.edit({ type: 'add-tiles', dashboardId: this.state.boardId, sectionId, tiles: page ? ontoPage(page.tiles, tiles) : tiles });
    if (this.state.layout === before) {
      if (page) this.notify({ text: this.ctx.t('pages.fullTell'), icon: 'info' });
      else this.notifyFull();
      return;
    }
    this.showFresh(tiles.map((tile) => tile.id));
    // a widget that is no use before it is set up opens its settings at once
    const [first] = tiles;
    const appRow = first?.spec.kind === 'widget' ? this.appRows.get(first.spec.widget) : undefined;
    const settable = first?.spec.kind === 'widget' && (wantsSettings(first.spec.widget) || (appRow !== undefined && appSettings(appRow, this.ctx.t.language, '').length > 0));
    if (tiles.length === 1 && first && settable) this.openEditPanel({ kind: 'tile', tileId: first.id });
    this.notifyUndo(this.ctx.t('add.added', { name, section: this.nameOfSection(section) }), 'check_circle');
  }

  /** The layout as a file in the downloads: a Blob and a link that is clicked and taken away again. */
  private saveLayout(how?: { plans: boolean } | null): void {
    const file = this.controller.exportLayout(new Date(), how ?? {});
    if (!file) { this.notify({ text: this.ctx.t('settings.offline'), icon: 'cloud_off' }); return; }
    const { fileName, text } = file;
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    link.click();
    link.remove();
    // the browser needs the address until the download has begun
    this.env.setTimeout(() => URL.revokeObjectURL(url), FRESH_MS);
    this.notify({ text: this.ctx.t('settings.exported', { file: fileName }), icon: 'download' });
  }

  /** A chosen file replaces the dashboards, colours and theme, after a question; one that is no layout changes nothing. */
  private loadLayout(file: { name: string; text: string }): void {
    const { t } = this.ctx;
    const refuse = (): void => this.notify({ text: t('settings.importBad'), icon: 'error', tone: 'error' });
    if (!readLayoutFile(file.text)) { refuse(); return; }
    if (!this.store.getSnapshot()) { this.notify({ text: t('settings.offline'), icon: 'cloud_off' }); return; }
    this.ask({
      heading: t('settings.importConfirm.title'), text: t('settings.importConfirm.text', { file: file.name }), ok: t('settings.importConfirm.ok'),
      run: () => {
        const result = this.controller.importLayout(file.text);
        if (!result.ok) { refuse(); return; }
        this.panel = 'none';
        const text = result.dropped === 0 ? t('settings.imported') : result.dropped === 1 ? t('settings.importedDroppedOne') : t('settings.importedDropped', { count: result.dropped });
        const { files } = this.ctx;
        const missing = files ? missingText(this.state.layout, files.source, t) : '';
        this.notifyUndo(missing === '' ? text : `${text} ${missing}`, 'upload');
      },
    });
  }

  /** "Overzicht terug naar automatisch", from the settings or the menu of the Overzicht; asked about first. */
  private askReset(): void {
    const { t } = this.ctx;
    this.ask({
      heading: t('settings.resetConfirm.title'), text: t('settings.resetConfirm.text'), ok: t('settings.resetAction'),
      run: () => {
        this.controller.resetOverview();
        this.notifyUndo(t('settings.resetDone'), 'restart_alt');
      },
    });
  }

  /** Something new goes to a section, or (null) to the suggested one: it lights up, and a notice says where it is. */
  private onPlace(ref: string, target: string | null): void {
    const item = this.state.news.find((n) => n.ref === ref);
    if (!item) return;
    const { added } = this.placing(() => this.controller.placeNew(ref, target));
    this.keepFocus();
    if (added.length === 0) { this.notifyFull(); return; }
    const section = this.findTile(added[0]!)?.section;
    this.notifyUndo(this.ctx.t('news.placed', { name: item.name, section: section ? sectionTitle(section, this.ctx.t) : '' }), 'check_circle');
  }

  /** Everything new goes to its suggested place, in one step to undo. */
  private onPlaceAll(news: NewItem[]): void {
    this.editPanel = null;
    this.openings += 1;
    const group = `place-all:${this.openings}`;
    const { added } = this.placing(() => { for (const item of news) this.controller.placeNew(item.ref, null, group); });
    this.keepFocus();
    const left = news.some((item) => this.state.news.some((other) => other.ref === item.ref));
    if (left) this.notifyFull();
    else if (added.length > 0) this.notifyUndo(this.ctx.t('news.allPlaced'), 'check_circle');
  }

  /** The tiles that came onto the open dashboard by doing something; they light up. */
  private placing(act: () => void): { added: string[] } {
    const ids = (): string[] => this.boardBlocks().flatMap((b) => (b.type === 'section' ? b.section.tiles.map((tile) => tile.id) : []));
    const before = new Set(ids());
    act();
    const added = ids().filter((id) => !before.has(id));
    if (added.length > 0) this.showFresh(added);
    return { added };
  }

  private onSkip(ref: string): void {
    this.controller.dismissNew(ref);
    this.notifyUndo(this.ctx.t('news.skipped'), 'info');
    this.keepFocus();
  }

  /** A new section for something new: the edit mode with the dialog; confirming puts it in there. */
  private onNewSection(ref: string): void {
    const item = this.state.news.find((n) => n.ref === ref);
    if (!item) return;
    this.editPanel = null;
    this.controller.setEditing(true);
    this.sectionDialog = { sectionId: null, column: isLeftKind(item.suggest) ? 'left' : 'right', placeRef: ref };
  }

  private showFresh(ids: string[]): void {
    if (this.freshTimer !== null) this.env.clearTimeout(this.freshTimer);
    this.freshTiles = ids;
    this.freshTimer = this.env.setTimeout(() => { this.freshTiles = []; this.freshTimer = null; }, FRESH_MS);
  }

  private railBoards(): RailBoard[] {
    return this.state.layout.dashboards.map((board) => ({
      id: board.id, name: boardTitle(board, this.ctx.t), icon: boardIconOf(board), badge: board.id === OVERVIEW_ID && this.state.news.length > 0 && this.controller.status().canArrange !== false,
      ...(inBar(board) ? {} : { hidden: true as const }),
    }));
  }

  /** The dashboards, also those outside the bar, and, when there are rooms to speak of, the screen with those. */
  private places(): RailBoard[] {
    const { hasRooms, roomsShown } = this.state;
    return [...this.railBoards(), ...(hasRooms && roomsShown ? [{ id: ROOMS_ID, name: this.ctx.t('nav.rooms'), icon: 'meeting_room' as const, badge: false }] : [])];
  }

  private isPanel(boardId: string): boolean {
    return isPages(this.state.layout.dashboards.find(({ id }) => id === boardId));
  }

  /** The dashboards for a small panel on the wall. */
  private panels(): { id: string; name: string }[] {
    return this.state.layout.dashboards.filter(isPages).map((board) => ({ id: board.id, name: boardTitle(board, this.ctx.t) }));
  }

  /** What stands in the bar. Outside it, yet there: every dashboard while editing, to be found, and the one that is open. */
  private barBoards(): RailBoard[] {
    const editing = this.state.editing && !this.phone;
    const own = this.ownPanel?.id;
    const boards = this.places().filter((board) => (this.isPanel(board.id) ? board.id === own : !board.hidden || editing || board.id === this.state.boardId));
    // all of those for a small panel under one name, only for who arranges them
    if (!this.phone && this.panels().length > 0 && (editing || (this.isPanel(this.state.boardId) && this.state.boardId !== own))) boards.push({ id: PANELS_ID, name: this.ctx.t('pages.nav'), icon: 'tablet', badge: false });
    return boards;
  }

  /** What the window of a tile asks about its gestures; what they can open is worked out only when it does. */
  private gestureFacts(tileId: string, snapshot: HomeySnapshot): GestureFacts {
    const { layout, dashboard } = this.state;
    return {
      popups: (gesture) => popupChoices({ layout, dashboard, snapshot, t: this.ctx.t }, tileId, gesture),
      popupName: (target) => this.popupViews.find(target)?.name ?? null,
    };
  }

  /** The panels of the edit mode; one whose section or tile is gone is closed. */
  private renderEditPanels(boardName: string) {
    const s = this.state;
    const open = s.editing ? this.editPanel : null;
    const newsOpen = !s.editing && this.editPanel?.kind === 'news' && s.news.length > 0;
    const panel = s.board?.arrangement?.kind === 'panel';
    // its one tile is the panel; one of a floor plan is a tile in a section, as on every page
    const inPanel = panel && !s.board?.panel?.plan;
    const addTo = open?.kind === 'add' && open.sectionId !== null ? this.sectionOf(open.sectionId) : undefined;
    const panelPick = open?.kind === 'add' && open.sectionId === null && panel;
    const reads = this.editPanel?.kind === 'own';
    const adds = addTo !== undefined || panelPick || reads;
    if (adds) this.addReads = reads;
    const openBoard = this.openDashboard();
    const tile = open?.kind === 'tile' ? this.findTile(open.tileId) : null;
    const hero = open?.kind === 'hero' ? this.boardBlocks().find((b) => b.type === 'hero' && b.id === open.sectionId) : undefined;
    const heroId = hero?.type === 'hero' ? hero.id : null;
    const show = open?.kind === 'show' ? open : null;
    const showTile = show?.target === 'tile' ? this.findTile(show.id) : null;
    const showSection = show?.target === 'section' ? this.sectionOf(show.id) : undefined;
    const now = this.screenNow();
    const setShow = (show: ShowRule[] | null): void => {
      if (showTile) this.edit({ type: 'set-tile', dashboardId: s.boardId, tileId: showTile.spec.id, patch: { show } });
      else if (showSection) this.edit({ type: 'set-section-show', dashboardId: s.boardId, sectionId: showSection.id, show });
    };
    const setScreens = (screens: ScreenKind[] | null): void => {
      if (showTile) this.edit({ type: 'set-tile', dashboardId: s.boardId, tileId: showTile.spec.id, patch: { screens } });
      else if (showSection) this.edit({ type: 'set-section-screens', dashboardId: s.boardId, sectionId: showSection.id, screens });
    };
    // keystrokes in one field are one step to undo: the name, or the field of a limit that `typing` names
    const setTile = (patch: TilePatch, typing: boolean | string = false): void => {
      if (!tile) return;
      const { photo } = this.storedTile(tile.spec.id, tile.spec);
      const done = this.edit({ type: 'set-tile', dashboardId: s.boardId, tileId: tile.spec.id, patch }, typing ? `${typing === true ? 'label' : typing}:${tile.spec.id}:${this.openings}` : undefined);
      if (done && photo && patch.photo === null) this.tellPhotoGone();
      if (!done && (patch.cols !== undefined || patch.rows !== undefined) && this.isPanel(s.boardId)) {
        this.notify({ text: this.ctx.t('pages.fullTell'), icon: 'info' });
        // what was chosen there is not so
        for (const panel of this.renderRoot.querySelectorAll<HTMLElement & { requestUpdate(): void }>('mh-tile-panel, mh-widget-panel')) panel.requestUpdate();
      }
    };
    // the name and the line are two fields, so two steps
    const setPlaces = (e: CustomEvent<SetPlaces>): void => { e.stopPropagation(); this.edit({ type: 'set-places', ...e.detail }); };
    const setHero = (choice: HeroChoice | null, typing: boolean | 'line' = false): void => {
      this.edit({ type: 'set-hero', dashboardId: s.boardId, hero: choice }, typing ? `hero-${typing === 'line' ? 'line' : 'name'}:${this.openings}` : undefined);
    };
    const { canStartFlows, served } = this.ctx.status();
    const snapshot = this.store.getSnapshot();
    const flowsNote = this.ctx.t(!served ? 'flows.locked' : snapshot?.flowAccess === 'refused' ? 'flows.refused' : 'flows.lockedServed');
    const tileSectionName = inPanel ? this.ctx.t('tileSettings.panelSub') : tile ? this.nameOfSection(tile.section) : '';
    const removeTile = () => {
      this.editPanel = null;
      if (tile) this.onEdit(inPanel ? { type: 'set-panel-tile', dashboardId: s.boardId, tile: null } : { type: 'remove-tile', dashboardId: s.boardId, tileId: tile.spec.id });
    };
    return html`${this.window('mh-panel-ask', this.asksPanel, () => this.onPanelChosen(undefined), (shown) => html`<mh-panel-ask .t=${this.ctx.t} ?open=${shown} .panels=${this.panels()} @panel-chosen=${(e: CustomEvent<{ id: string | null }>) => this.onPanelChosen(e.detail.id)}></mh-panel-ask>`)}${this.window('mh-add-panel', adds, () => { if (this.editPanel?.kind === 'add' || this.editPanel?.kind === 'own') [this.editPanel, this.addAt] = [null, null]; }, (shown, close) => html`<mh-add-panel .ctx=${this.ctx} ?hidden=${this.phone && !this.addReads} .workbench=${this.addReads ? 'read' : 'yes'} .at=${this.addAt} ?open=${shown} ?single=${panelPick}
        sectionName=${panelPick ? this.ctx.t('tileSettings.panelSub') : addTo ? this.nameOfSection(addTo) : ''} boardName=${boardName} .board=${s.board}
        .newId=${this.newTileId} @close=${close} .layout=${s.layout} ?canPlan=${!reads && (panelPick || !panel) && this.mayPlan()} @add-plan=${(e: CustomEvent<{ from: SectionLayout | null }>) => this.onAddPlan(e.detail.from)}
        @add-tiles=${(e: CustomEvent<{ tiles: TileLayout[]; name: string }>) => {
          if (panelPick) this.onSetPanelTile(e.detail.tiles[0], e.detail.name);
          else if (addTo) this.onAddTiles(addTo.id, e.detail.tiles, e.detail.name);
        }}
        .from=${this.widgetFrom} @install-widget=${(e: CustomEvent<InstallWidget>) => { void this.installWidget(e.detail); }}
        @open-workbench=${(e: CustomEvent<OpenWorkbench>) => { this.benchOpen = e.detail; }}
        @remove-widget=${(e: CustomEvent<RemoveWidget>) => this.askRemoveWidget(e.detail)} @choose-face=${(e: CustomEvent<ChooseFace>) => this.navigate('theme', e.detail.kind)}
        @told=${(e: CustomEvent<string>) => this.notify({ text: e.detail, icon: 'check_circle' })}></mh-add-panel>`)}
      ${this.window('mh-widget-panel', tile?.spec.kind === 'widget', () => { this.editPanel = null; }, (shown, close) => html`<mh-widget-panel .t=${this.ctx.t} .ctx=${this.ctx} ?hidden=${this.phone} ?away=${this.ctx.widgets?.ownAtHomeOnly?.() ?? false} ?open=${shown} ?inPanel=${inPanel} .tile=${tile?.spec.kind === 'widget' ? this.storedTile(tile.spec.id, tile.spec) : null}
        .settings=${tile?.spec.kind === 'widget' ? this.widgetSettings(tile.spec.widget, tile.spec) : []} .picks=${this.widgetPicks(tile?.spec.kind === 'widget' ? tile.spec.widget : null)}
        .span=${(tile && widgetSpan(tile.spec, this.widgetLibrary?.list())) ?? null}
        widgetTitle=${tile?.spec.kind === 'widget' ? this.ownWidgetName(tile.spec.widget) : ''}
        .sizes=${tile?.spec.kind === 'widget' ? this.widgetSizes(tile.spec.widget) : []} sectionName=${tileSectionName}
        .snapshot=${snapshot} .board=${s.board} .names=${s.layout.names} now=${now}
        @close=${close} @set-tile=${(e: CustomEvent<{ patch: TilePatch; typing?: boolean }>) => setTile(e.detail.patch, e.detail.typing)}
        @set-store-title=${(e: CustomEvent<{ store: string; title: string; typing: boolean }>) => {
          const { store, title, typing } = e.detail;
          this.edit({ type: 'set-store-title', store, title }, typing ? `store-title:${store}:${this.openings}` : undefined);
        }}
        @set-store=${(e: CustomEvent<{ tileId: string; store: string }>) => this.setStore(e.detail.tileId, e.detail.store)} @told=${(e: CustomEvent<string>) => this.notify({ text: e.detail })}
        @remove=${removeTile}></mh-widget-panel>`)}
      ${this.window('mh-tile-panel', tile !== null && tile.spec.kind !== 'widget', () => { this.editPanel = null; }, (shown, close) => html`<mh-tile-panel ?onPage=${this.isPanel(s.boardId)} .t=${this.ctx.t} .ctx=${this.ctx} .library=${this.templates.library} .files=${this.ctx.files} ?ownIcons=${true} ?editor=${true} @template-edit=${this.onTemplateEdit} ?data-clear=${this.templateOpen !== null} ?data-under=${this.templateUp} ?hidden=${this.phone} ?open=${shown} ?inPanel=${inPanel} .tile=${tile ? this.storedTile(tile.spec.id, tile.spec) : null} sectionName=${tileSectionName}
        .device=${tile && isDeviceTile(tile.spec) ? this.store.getDevice(tile.spec.deviceId) : undefined} @close=${close}
        .snapshot=${snapshot} .board=${s.board} .boards=${this.ctx.widgets?.boards() ?? []} .canStartFlows=${canStartFlows} flowsNote=${flowsNote} .names=${s.layout.names}
        .gestures=${tile && isDeviceTile(tile.spec) && snapshot ? this.gestureFacts(tile.spec.id, snapshot) : undefined} now=${now}
        @set-tile=${(e: CustomEvent<{ patch: TilePatch; typing?: boolean | string }>) => setTile(e.detail.patch, e.detail.typing)}
        @set-places=${setPlaces} @remove=${removeTile}></mh-tile-panel>`)}
      ${this.window('mh-board-layout-panel', open?.kind === 'layout' && openBoard !== undefined, () => { if (this.editPanel?.kind === 'layout') this.editPanel = null; }, (shown, close) => html`<mh-board-layout-panel .t=${this.ctx.t} ?hidden=${this.phone} ?open=${shown}
        boardName=${boardName} .arrangement=${openBoard?.arrangement ?? null} full=${this.fullChoice()} ?isOverview=${openBoard?.id === OVERVIEW_ID} ?automatic=${openBoard?.sections === null}
        @close=${close}
        @set-arrangement=${(e: CustomEvent<{ arrangement: BoardArrangement | null }>) => this.onSetArrangement(e.detail.arrangement)}></mh-board-layout-panel>`)}
      ${this.window('mh-hero-panel', heroId !== null, () => { this.editPanel = null; }, (shown, close) => html`<mh-hero-panel .ctx=${this.ctx} ?hidden=${this.phone} ?open=${shown} .choice=${this.heroChoice(heroId)} .automatic=${heroId !== null ? this.automaticHero() : null} .board=${s.board} boardName=${boardName}
        @close=${close} @remove=${() => { if (heroId !== null) this.onRemoveSection(heroId); }}
        @set-places=${setPlaces} @set-hero=${(e: CustomEvent<{ hero: HeroChoice | null; typing?: boolean | 'line' }>) => setHero(e.detail.hero, e.detail.typing)}></mh-hero-panel>`)}
      ${this.window('mh-show-panel', showTile !== null || showSection !== undefined, () => { this.editPanel = null; }, (shown, close) => html`<mh-show-panel .t=${this.ctx.t} ?hidden=${this.phone} ?open=${shown} ?section=${showSection !== undefined}
        name=${showTile ? this.tileName(showTile.spec.id) : showSection ? sectionTitle(showSection, this.ctx.t) : ''}
        .rules=${showTile ? this.storedTile(showTile.spec.id, showTile.spec).show ?? [] : showSection?.show ?? []}
        .screens=${showTile ? this.storedTile(showTile.spec.id, showTile.spec).screens : showSection?.screens} now=${now} @set-screens=${(e: CustomEvent<{ screens: ScreenKind[] | null }>) => setScreens(e.detail.screens)}
        .snapshot=${snapshot} .board=${s.board} .names=${s.layout.names} @close=${close}
        @set-show=${(e: CustomEvent<{ show: ShowRule[] | null }>) => setShow(e.detail.show)}></mh-show-panel>`)}
      ${this.window('mh-news-panel', newsOpen, () => { this.editPanel = null; }, (shown, close) => html`<mh-news-panel .ctx=${this.ctx} ?hidden=${this.phone} ?open=${shown} .news=${s.news} .sections=${this.placeOptions()} .sectionName=${this.sectionNameOf}
        @close=${close} @place-all=${() => this.onPlaceAll(s.news)} @place=${(e: CustomEvent<{ ref: string; sectionId: string | null }>) => this.onPlace(e.detail.ref, e.detail.sectionId)}
        @skip=${(e: CustomEvent<{ ref: string }>) => this.onSkip(e.detail.ref)} @new-section=${(e: CustomEvent<{ ref: string }>) => this.onNewSection(e.detail.ref)}></mh-news-panel>`)}`;
  }

  private ownWidgetOf(ref: string): WidgetFile | undefined {
    const id = ownWidgetId(ref);
    return id === null ? undefined : this.widgetLibrary?.list().find((widget) => widget.id === id);
  }

  /** The widths of a widget that says so in words: one of the app, or an own one of the first version of its file. */
  private widgetSizes(ref: string): readonly TileSize[] {
    const own = this.ownWidgetOf(ref);
    return builtInWidget(ref)?.sizes ?? (own?.version === 1 ? own.sizes : ['single', 'wide']);
  }

  /** What the file of an own widget calls it; empty for any other widget. */
  private ownWidgetName(ref: string): string {
    return widgetText(this.ownWidgetOf(ref)?.name ?? {}, this.ctx.t.language);
  }

  /** The same, undefined when the house does not have it. */
  private readonly nameOfOwn = (ref: string): string | undefined => this.ownWidgetName(ref) || undefined;

  /** What a widget lets the owner set: one of the app, or what an own widget's file describes. */
  private widgetSettings(ref: string, spec?: WidgetTileSpec): SettingDef[] {
    const row = this.appRows.get(ref);
    if (row) return appSettings(row, this.ctx.t.language, this.ctx.t('widget.setting.devices'));
    const own = this.ownWidgetOf(ref);
    if (own) return ownSettings(own, this.ctx.t.language);
    if (ref === 'people') {
      this.readsWanted.add('people');
      return this.waiting(peopleSettings(this.hubSources.people.get().value ?? [], this.ctx.t), this.hubSources.people.get(), 'peopleWidget');
    }
    if (ref === 'timeline') {
      this.readsWanted.add('owners');
      return this.waiting(timelineSettings(this.hubSources.owners.get().value ?? [], this.ctx.t), this.hubSources.owners.get(), 'timelineWidget');
    }
    if (ref === 'logic') {
      this.readsWanted.add('variables');
      return this.waiting(logicSettings(this.hubSources.variables.get().value ?? [], this.ctx.t), this.hubSources.variables.get(), 'logicWidget');
    }
    if (ref === 'mood') {
      this.readsWanted.add('moods');
      const zones = Object.values(this.store.getSnapshot()?.zones ?? {}).map(({ id, name }) => ({ id, name }));
      return this.waiting(moodSettings(this.hubSources.moods.get().value ?? [], zones, spec?.settings['zone'], this.ctx.t), this.hubSources.moods.get(), 'moodWidget');
    }
    const defs = builtInSettings(ref, this.ctx.t, this.calendarSource.get().value?.calendars ?? []);
    if (ref !== 'chart' || !spec) return defs;
    // a chart can only draw its values together when they share a unit
    const choice = chartChoice(spec.settings);
    const units = choice.values.flatMap((ref) => {
      const device = this.store.getDevice(ref.deviceId);
      return device && Object.hasOwn(device.capabilities, ref.capabilityId) ? [device.capabilities[ref.capabilityId]!.units] : [];
    });
    return chartSettings(defs, units, choice.form, this.ctx.t);
  }

  /** While the list of a widget that reads the hub is not read, or cannot be, its settings say so instead of showing it. */
  private waiting(defs: SettingDef[], read: ReadState<unknown>, widget: HubWidget): SettingDef[] {
    const waiting = pickWaiting(read, widget, this.ctx.t, this.ctx.status().served ?? false);
    return waiting === null ? defs : defs.map((def) => (def.type === 'pick' ? { ...def, waiting } : def));
  }

  /** Reads which values have history, for the settings of a chart; the list is redrawn when it changed. */
  private readHistoryPicks(): void {
    const history = this.ctx.history;
    if (!history) return;
    const said = (text: string): void => {
      if (Array.isArray(this.historyPicks)) return;
      this.historyPicks = text;
      this.requestUpdate();
    };
    void (history.listed ? history.listed() : history.sources()).then((sources) => {
      // what was read stays while the hub cannot be reached
      if (sources === null) { said(this.ctx.t('chip.offline')); return; }
      const seen = new Set<string>();
      const picks = sources.flatMap((source) => {
        const id = valueId(source);
        const device = this.store.getDevice(source.deviceId);
        const cap = device && Object.hasOwn(device.capabilities, source.capabilityId) ? device.capabilities[source.capabilityId] : undefined;
        if (source.type !== 'number' || !device || !cap || seen.has(id)) return [];
        seen.add(id);
        return [{ id, title: `${device.name.trim() || this.ctx.t('tile.unnamed')} · ${cap.title}` }];
      }).sort((a, b) => a.title.localeCompare(b.title, this.ctx.t.locale));
      if (JSON.stringify(picks) === JSON.stringify(this.historyPicks)) return;
      this.historyPicks = picks;
      this.requestUpdate();
    }, () => { said(this.ctx.t('chip.offline')); });
  }

  /** What the settings of a widget can choose from: the dashboards, the devices and their values, the flows. */
  private widgetPicks(ref: string | null = null): WidgetPicks {
    const snapshot = this.store.getSnapshot();
    const byName = (a: PickOption, b: PickOption): number => a.title.localeCompare(b.title, this.ctx.t.locale);
    const devices = Object.values(snapshot?.devices ?? {}).map((device) => ({ id: device.id, title: device.name.trim() || this.ctx.t('tile.unnamed') })).sort(byName);
    const switchable = Object.values(snapshot?.devices ?? {})
      .filter((device) => Object.values(device.capabilities).some((cap) => cap.setable && (cap.baseId === 'onoff' || cap.baseId === 'dim')) && !Object.keys(device.capabilities).some((id) => isGuarded(device, id)))
      .map((device) => ({ id: device.id, title: device.name.trim() || this.ctx.t('tile.unnamed') })).sort(byName);
    return {
      boards: this.ctx.widgets?.boards().filter((board) => board.id !== this.state.boardId) ?? [],
      ...(ref !== null && this.env.served?.appWidgetSearch ? { search: (setting: string, query: string) => appWidgetSearch(this.env.served!.appWidgetSearch!, ref, setting, query) } : {}),
      devices,
      switchable,
      capabilities: (deviceId) => Object.values(this.store.getDevice(deviceId)?.capabilities ?? {}).map((cap) => ({ id: cap.id, title: cap.title })),
      flows: (snapshot?.flows ?? []).map((flow) => ({ id: flow.id, title: flow.name.trim() || this.ctx.t('flows.unnamed') })).sort(byName),
      // only an own widget of the second version of its file chooses a room, a kind or a few devices: they are not counted for any other
      ...(ref !== null && snapshot && this.ownWidgetOf(ref)?.version === 2 ? { rooms: roomPicks(snapshot, this.ctx.t.locale), house: snapshot } : {}),
      ...(this.ctx.widgets?.stores ? { stores: this.ctx.widgets.stores } : {}),
      layout: this.state.layout,
      // a chart offers what has history: read in the background, shown as last read
      ...(ref === 'chart' ? (this.readHistoryPicks(), { history: this.historyPicks ?? this.ctx.t('widget.setting.reading') }) : {}),
    };
  }

  /** The stored choice of the hero of the open dashboard; null is automatic. */
  private heroChoice(sectionId: string | null): HeroChoice | null {
    const board = this.state.layout.dashboards.find((d) => d.id === this.state.boardId);
    return board?.sections?.find((section) => section.id === sectionId)?.hero ?? null;
  }

  private automaticHero() {
    const snapshot = this.store.getSnapshot();
    return snapshot ? pickHero(snapshot, this.ctx.t.locale) : null;
  }

  /** The sections of the open dashboard, to put something new in. */
  private placeOptions() {
    return this.boardBlocks().flatMap((b) => (b.type === 'section' ? [{ id: b.section.id, title: sectionTitle(b.section, this.ctx.t), icon: shownSectionIcon(b.section) }] : []));
  }

  private readonly sectionNameOf = (kind: SectionKind): string => {
    const section = this.sectionOf(sectionId('type', kind));
    return section ? sectionTitle(section, this.ctx.t) : this.ctx.t(`section.${kind}`);
  };

  private readonly nameOfBoard = (id: string): string => {
    const board = this.state.layout.dashboards.find((d) => d.id === id);
    return board ? boardTitle(board, this.ctx.t) : '';
  };

  private readonly newTileId = (): string => this.controller.newId('t');

  /** The tile the window of a camera was opened from, for its lens and its buttons: in the pop-up on top, otherwise on the page. */
  private openCameraTile(popup: PopupView | null): Extract<TileSpec, { kind: 'camera' }> | null {
    const { board, openDeviceId, openTileId } = this.state;
    if (!openDeviceId || !board) return null;
    const page = [...(board.panel?.tile ? [board.panel.tile] : []), ...this.boardBlocks().flatMap((block) => (block.type === 'section' ? block.section.tiles : []))];
    for (const tiles of [popup ? popupTiles(popup) : [], page]) {
      const cameras = tiles.filter((tile): tile is Extract<TileSpec, { kind: 'camera' }> => tile.kind === 'camera' && tile.deviceId === openDeviceId);
      const found = cameras.find((tile) => tile.id === openTileId) ?? cameras[0];
      if (found) return found;
    }
    return null;
  }

  /** `waits`: the first start comes in its place as soon as it is there, so there is nothing to see of it yet. */
  private renderDashboard(waits = false) {
    const s = this.state;
    const status = this.controller.status();
    const chosen = this.chosenLook();
    const connecting = waits || s.phase === 'connecting';
    const phase = connecting ? (s.startUnreachable ? 'unreachable' : 'loading') : 'ready';
    const empty = s.missing.includes('readDevices') ? 'no-right'
      : s.board?.arrangement?.kind === 'panel' || (s.dashboard && (s.dashboard.hero || s.dashboard.sections.length > 0)) ? 'none' : 'no-devices';
    const open = this.openDashboard();
    const inRooms = s.boardId === ROOMS_ID || roomOfBoard(s.boardId) !== null;
    const snapshot = inRooms ? this.store.getSnapshot() : null;
    const rooms = snapshot ? roomsOf(snapshot, this.ctx.t) : [];
    this.fillThemePanel();
    const banner = !connecting && status.route === null ? 'offline' : s.restored ? 'restored' : this.outdated && !s.editing ? 'update' : 'none';
    const popup = this.popupView;
    const list = connecting ? null : this.listSpec();
    return html`<mh-dashboard exportparts=${DASHBOARD_PARTS} .ownCss=${this.ownCssOn} .cssAtBars=${this.cssAtBars} .ctx=${this.ctx} .board=${waits ? null : s.board} .boards=${this.barBoards()} .rooms=${rooms} roomsOpen=${s.roomsOpen} .room=${rooms.find((room) => roomBoardId(room.id) === s.boardId) ?? null} boardName=${open ? boardTitle(open, this.ctx.t) : ''} boardIcon=${open ? boardIconOf(open) : 'dashboard'} .greeting=${greetingOf(s.layout, s.boardId)} .boardMenu=${this.boardMenu(open)}
      ?editing=${s.editing && !this.phone} ?sizing=${this.sizing && this.canSize()} ?sizable=${this.canSize()} ?canUndo=${s.canUndo} ?firstTime=${open?.sections === null} phase=${phase} emptyReason=${empty} banner=${banner}
      ?swipe=${this.swipes()} ?swipeTip=${this.tellsSwipe()} ?overlaid=${this.overlaid()} .sketchOf=${this.sketchOf} @swiped=${() => this.knowSwipe()} @swipe-tip-ok=${() => this.knowSwipe()}
      ?inert=${this.wall.shown !== 'none' || this.popups.isOpen} ?resting=${this.wall.covered} .fullScreen=${this.fullHere} ?panelHere=${this.hangs && this.isPanel(s.boardId)} .panels=${this.panels()} .nameOfTile=${this.nameOfTile} @pages-value=${() => { this.valueOpen = this.state.boardId; }} @add-page=${() => this.addPage()} @pages-full=${() => this.notify({ text: this.ctx.t('pages.fullTell'), icon: 'info' })} @pages-go=${(e: CustomEvent<{ go: PagesGo }>) => this.onPagesGo(e.detail.go)} density=${this.shownDensity()} ?connecting=${connecting && !s.startUnreachable} activePanel=${this.panel === 'wall' ? 'settings' : this.panel}
      .sectionSeeds=${s.sectionSeeds} .heroChart=${open?.chart ?? null} mode=${this.shownMode()} .look=${this.shownStyle()} .baseSeed=${this.shownSeed()} .photo=${this.photoNow()} .roomPhotos=${s.layout.roomPhotos} .roomsBeside=${this.backdropOpen?.kind === 'room'}
      @section-seed=${(e: CustomEvent<{ sectionId: string; seed: string | null }>) => this.controller.setSectionSeed(e.detail.sectionId, e.detail.seed)}
      @hero-chart=${(e: CustomEvent<{ chart: HeroChart | null }>) => this.edit({ type: 'set-chart', dashboardId: s.boardId, chart: e.detail.chart })}
      @navigate=${(e: CustomEvent<{ to: RailTarget }>) => this.navigate(e.detail.to)}
      .freshTiles=${this.freshTiles} .news=${s.news} .gone=${s.gone} .nameOfBoard=${this.nameOfBoard}
      @place=${(e: CustomEvent<{ ref: string; sectionId: string | null }>) => this.onPlace(e.detail.ref, e.detail.sectionId)} @skip=${(e: CustomEvent<{ ref: string }>) => this.onSkip(e.detail.ref)}
      @new-section=${(e: CustomEvent<{ ref: string }>) => this.onNewSection(e.detail.ref)} @view-all=${() => this.openEditPanel({ kind: 'news' })} @gone-ok=${() => { this.controller.acknowledgeGone(); this.keepFocus(); }}
      @open-add=${(e: CustomEvent<{ sectionId: string }>) => this.openEditPanel({ kind: 'add', sectionId: e.detail.sectionId })}
      @open-panel-pick=${() => { if (!this.state.editing) this.controller.setEditing(true); this.openEditPanel({ kind: 'add', sectionId: null }); }}
      @new-board=${() => { this.boardDialog = 'new'; }} @add-hero=${() => this.addHero()} @board-action=${(e: CustomEvent<{ id: BoardAction }>) => this.onBoardAction(e.detail.id)}
      @open-section-dialog=${(e: CustomEvent<{ sectionId: string | null; column: Column }>) => { this.sectionDialog = e.detail; }}
      @remove-section=${(e: CustomEvent<{ sectionId: string }>) => this.onRemoveSection(e.detail.sectionId)}
      @open-hero=${(e: CustomEvent<{ sectionId: string }>) => this.openEditPanel({ kind: 'hero', sectionId: e.detail.sectionId })}
      @open-tile=${(e: CustomEvent<{ tileId: string }>) => this.openEditPanel({ kind: 'tile', tileId: e.detail.tileId })}
      @open-show=${(e: CustomEvent<{ kind: 'tile' | 'section'; id: string }>) => this.openEditPanel({ kind: 'show', target: e.detail.kind, id: e.detail.id })}
      @layout-edit=${(e: CustomEvent<{ edit: LayoutEdit; name?: string }>) => this.onEdit(e.detail.edit, e.detail.name)}
      ?canPlan=${this.mayPlan()} .layout=${s.layout} .dashboard=${s.dashboard} .planEditing=${this.planShown(connecting)} @open-plan=${(e: CustomEvent<PlanEditing>) => this.openPlan(e.detail)}
      @plan-edit=${(e: CustomEvent<PlanEditDetail>) => this.onPlanEdit(e.detail)} @plan-ask=${(e: CustomEvent<PlanAskDetail>) => this.askPlan(e.detail)} @plan-undo=${() => this.undo()} @plan-done=${() => { this.planEdit = null; }}
      @remove-plan=${(e: CustomEvent<PlanRemoval>) => this.askRemovePlan(e.detail)}
      @start-sizing=${() => this.startSizing()} @sizing-done=${() => { this.sizing = false; }}
      @tile-size=${(e: CustomEvent<TileSizeDetail>) => this.onTileSize(e.detail)}
      @toggle-edit=${() => this.toggleEdit()} @done=${() => this.controller.setEditing(false)} @undo=${() => this.undo()}
      .next=${this.nextView()} ?arriving=${this.arriving} ?pointEdit=${this.pointing} @pointer-ok=${() => { this.pointing = false; }}
      @next-step=${(e: CustomEvent<{ step: NextStep }>) => this.onNextStep(e.detail.step)} @next-dismiss=${() => this.dismissNext()}
      @kiosk-held=${() => this.askKioskOff()} @kiosk-hint=${() => this.notify({ text: this.ctx.t('kiosk.hint'), icon: 'lock' })}
      @retry=${() => this.controller.retry()} @reload=${() => this.afterPopups(() => this.env.served?.reload())} @change-connection=${() => this.controller.changeConnection()}></mh-dashboard>
      <mh-popup-screen exportparts=${POPUP_PARTS} .ctx=${this.ctx} ?resting=${this.wall.covered} .view=${popup} ?canBack=${this.popups.stack.length > 1} ?last=${this.popups.stack.length >= MAX_POPUPS} density=${this.shownDensity()} .sectionSeeds=${s.sectionSeeds} mode=${this.shownMode()} .look=${this.shownStyle()}
        .baseSeed=${this.shownSeed()} @close=${() => { void this.popups.closeAll(); }} @back=${() => { void this.popups.back(); }}
        @open-outside=${(e: CustomEvent<{ deviceId: string }>) => this.afterPopups(() => this.controller.actions.openDevice(e.detail.deviceId))}></mh-popup-screen>
      ${this.renderEditPanels(open ? boardTitle(open, this.ctx.t) : '')}
      ${this.renderSectionDialog()}${this.renderBoardDialog()}${this.renderGreeting()}${this.renderPagesValue()}${this.renderBoardLook()}${this.renderBackdrop()}${this.renderQuestion()}${this.renderPanelConfirm()}
      ${this.window('mh-device-panel', !connecting && s.openDeviceId !== null, () => this.controller.closeDevice(), (shown, close) => html`<mh-device-panel .ctx=${withLiveCamera(this.ctx)} .deviceId=${shown ? s.openDeviceId : null} .cameraTile=${connecting ? null : this.openCameraTile(popup)} @close=${close}></mh-device-panel>`)}
      ${this.window('mh-calendar-panel', !connecting && this.calendarOpen !== null, () => { this.calendarOpen = null; this.requestUpdate(); }, (shown, close) => html`<mh-calendar-panel .ctx=${this.ctx} .spec=${shown ? this.calendarOpen : null} @close=${close}></mh-calendar-panel>`)}
      ${this.window('mh-care-panel', !connecting && this.careOpen !== null, () => { this.careOpen = null; this.requestUpdate(); }, (shown, close) => html`<mh-care-panel .ctx=${this.ctx} .spec=${shown ? this.careOpen : null} @close=${close}></mh-care-panel>`)}
      ${this.window('mh-chart-panel', !connecting && this.chartOpen !== null, () => { this.chartOpen = null; this.requestUpdate(); }, (shown, close) => html`<mh-chart-panel .ctx=${this.ctx} .spec=${shown ? this.chartOpen : null} @close=${close}></mh-chart-panel>`)}
      ${this.window('mh-mood-panel', !connecting && this.moodsOpen !== null, () => { this.moodsOpen = null; this.requestUpdate(); }, (shown, close) => html`<mh-mood-panel .ctx=${this.ctx} .spec=${shown ? this.moodsOpen : null} @close=${close}></mh-mood-panel>`)}
      ${this.window('mh-logic-panel', !connecting && this.logicOpen !== null, () => { this.logicOpen = null; this.requestUpdate(); }, (shown, close) => html`<mh-logic-panel .ctx=${this.ctx} .spec=${shown ? this.logicOpen : null} @close=${close}></mh-logic-panel>`)}
      ${this.window('mh-people-panel', !connecting && this.peopleOpen !== null, () => { this.peopleOpen = null; this.requestUpdate(); }, (shown, close) => html`<mh-people-panel .ctx=${this.ctx} .spec=${shown ? this.peopleOpen : null} @close=${close}></mh-people-panel>`)}
      ${this.window('mh-timeline-panel', !connecting && this.timelineOpen !== null, () => { this.timelineOpen = null; this.requestUpdate(); }, (shown, close) => html`<mh-timeline-panel .ctx=${this.ctx} .spec=${shown ? this.timelineOpen : null} @close=${close}></mh-timeline-panel>`)}
      ${this.window('mh-number-dialog', !connecting && this.numberAsk !== null, () => this.numberAsk?.done(null), (shown, close) => html`<mh-number-dialog .t=${this.ctx.t} ?open=${shown} heading=${this.numberAsk ? variableName(this.numberAsk.variable, this.ctx.t) : ''}
        .value=${typeof this.numberAsk?.variable.value === 'number' ? this.numberAsk.variable.value : 0}
        @done=${(e: CustomEvent<{ value: number }>) => this.numberAsk?.done(e.detail.value)} @cancel=${close}></mh-number-dialog>`)}
      ${this.window('mh-theme-panel', this.panel === 'theme', () => { this.panel = 'none'; }, (shown, close) => html`<mh-theme-panel ?data-under=${this.templateUp} .t=${this.ctx.t} .sunDark=${this.sunDarkNow} ?open=${shown} ?phone=${this.phone} .look=${s.look} density=${s.theme.density} .presets=${rustigExpressive.color.presets}
        ?safe=${this.safe} ?trying=${this.draftOver !== null || this.templateOpen !== null} ?away=${this.env.synced !== undefined} ?systemDark=${this.media?.matches ?? false} .boardTheme=${chosen.why === 'board' ? chosen.file.id : null} .found=${this.foundNow} .files=${this.ctx.files} .poorBackdrop=${this.poorBackdrop()} .used=${this.fileUses}
        .at=${this.kindAt} @set-face=${(e: CustomEvent<SetFace>) => this.onSetFace(e.detail)}
        .picks=${this.panelPicks} .templates=${this.panelTemplates} @theme-slots=${(e: CustomEvent<ThemeSlotsDetail>) => { this.edit(e.detail.edit); }}
        @template-css=${this.onTemplateCss} @template-edit=${this.onTemplateEdit}
        .house=${this.panelHouse} .follow=${this.panelFollow} .live=${s.look.live} .stand=${this.panel === 'theme' ? this.skyStand() : null} .snapshot=${this.panel === 'theme' ? this.store.getSnapshot() : null}
        ?liveOff=${!this.liveOn()} ?starters=${true} @look-follow=${(e: CustomEvent<LookFollow>) => this.onLookFollow(e.detail)} @look-lamp=${(e: CustomEvent<LookLamp>) => this.onLookLamp(e.detail)}
        @look-starter=${() => this.onLookSave({ file: { ...SKY_THEME.file, name: this.ctx.t('starter.sky') } }, SKY_THEME.live)}
        @look-boxes=${(e: CustomEvent<{ on: boolean }>) => this.askBoxes(e.detail.on)}
        @look-choose=${(e: CustomEvent<LookChoose>) => this.onLookChoose(e.detail)} @look-target=${(e: CustomEvent<{ target: LookTarget }>) => this.onLookTarget(e.detail.target)}
        @density=${(e: CustomEvent<{ density: Density }>) => this.controller.setTheme({ ...this.state.theme, density: e.detail.density })}
        @follow-house=${() => this.controller.followHouse()} @device-look=${(e: CustomEvent<Partial<DeviceLook>>) => this.controller.setDeviceLook(e.detail)}
        @look-preview=${(e: CustomEvent<LookPreview>) => { this.draftCssFrom = e.detail.cssFrom ?? 'other'; const { file, cssFrom: _css, ...how } = e.detail; this.preview(file, how); }}
        @look-save=${(e: CustomEvent<LookSave>) => this.onLookSave(e.detail)}
        @look-remove=${(e: CustomEvent<{ id: string; files?: string[] }>) => { void this.onLookRemove(e.detail.id, e.detail.files ?? []); }}
        .packs=${this.panelPacks} @pack-take=${(e: CustomEvent<PackTake>) => this.onPackTake(e.detail)} @pack-remove=${(e: CustomEvent<PackRemove>) => { void this.onPackRemove(e.detail); }}
        @pack-colours=${(e: CustomEvent<PackColours>) => this.onLookSave({ ...e.detail, live: null, cssFrom: 'other', takenIn: true })}
        @look-house-css=${(e: CustomEvent<{ id: string }>) => this.controller.houseCss(e.detail.id)}
        @close=${close}></mh-theme-panel>`)}
      ${this.window('mh-settings-panel', this.panel === 'settings', () => { this.panel = 'none'; }, (shown, close) => html`<mh-settings-panel .t=${this.ctx.t} .language=${s.language.choice} ?open=${shown} .status=${status} .stores=${this.stores.client()} .ownWidgetName=${this.nameOfOwn} .missing=${s.missing} .softwareVersion=${s.softwareVersion} appVersion=${__APP_VERSION__}
        .away=${this.awayState()} .pairAway=${this.env.away ? (code: string, name: string) => this.env.away!.pair(code, name) : null}
        @away-paired=${() => this.reloadPage()} @away-unpair=${() => { void this.unpairAway(); }}
        ?overviewAutomatic=${s.layout.dashboards.find((d) => d.id === OVERVIEW_ID)?.sections == null} .plans=${s.layout.dashboards.some(({ sections }) => sections?.some(({ plan }) => plan))} @export=${(e: CustomEvent<{ plans: boolean } | null>) => this.saveLayout(e.detail)} @reset=${() => this.askReset()}
        @import=${(e: CustomEvent<{ name: string; text: string }>) => this.loadLayout(e.detail)}
        @close=${close} @disconnect=${() => { this.panel = 'none'; void this.controller.disconnect(); }}
        @leave-demo=${() => { this.panel = 'none'; this.controller.leaveDemo(); }}
        ?hasRooms=${s.hasRooms} grouping=${s.layout.grouping ?? 'type'} .roomsShown=${s.roomsShown} roomsOpen=${s.roomsOpen}
        @grouping=${(e: CustomEvent<{ grouping: Grouping }>) => this.controller.setGrouping(e.detail.grouping)} @rooms-shown=${(e: CustomEvent<{ shown: boolean }>) => this.controller.setRooms(e.detail.shown)}
        @rooms-open=${(e: CustomEvent<{ as: 'page' | 'popup' }>) => this.controller.setRoomsOpen(e.detail.as)}
        .rooms=${this.roomsWithPhotos()} .roomPhotos=${s.layout.roomPhotos} .files=${this.ctx.files}
        @room-photo=${(e: CustomEvent<{ roomId: string }>) => this.openRoomPhoto(e.detail.roomId)} @room-photo-remove=${(e: CustomEvent<{ roomId: string }>) => this.onRoomPhoto(e.detail.roomId, { photo: null })}
        .boards=${this.places().map((board) => (this.isPanel(board.id) ? { ...board, name: this.ctx.t('tile.join', { a: this.ctx.t('pages.forPanel'), b: board.name }) } : board))} .startBoard=${s.startBoard} @start-board=${(e: CustomEvent<{ id: string }>) => this.controller.setStartBoard(e.detail.id)}
        .wall=${s.wall} ?phone=${this.phone} ?hangs=${this.hangs} @open-wall=${() => this.openWall()} ?readsWidgets=${this.readsWidgets()} @open-own-widgets=${() => this.openEditPanel({ kind: 'own' })}
        .south=${s.look.role === 'use' ? undefined : s.look.live?.house?.south === true} @south-change=${(e: CustomEvent<{ on: boolean }>) => this.tellFollow(this.controller.setSouth(e.detail.on))}
        .swipe=${this.isPhone() ? this.swipeOn() : null} @swipe-change=${(e: CustomEvent<{ on: boolean }>) => this.chooseSwipe(e.detail.on)}
        .screen=${this.thisScreen()} @screen-kind=${(e: CustomEvent<{ kind: DeviceKind | null }>) => this.chooseScreen(e.detail.kind)}
        .live=${this.liveOn()} @live-change=${(e: CustomEvent<{ on: boolean }>) => this.chooseLive(e.detail.on)}
        .calm=${this.calm} @calm=${(e: CustomEvent<{ on: boolean }>) => this.chooseCalm(e.detail.on)}
        @language=${(e: CustomEvent<{ choice: Language | null }>) => { const panel = e.currentTarget as MhSettingsPanel; void this.controller.setLanguage(e.detail.choice).then((done) => { if (!done) panel.requestUpdate(); }); }}></mh-settings-panel>`)}
      ${this.renderWallPanel()}${this.renderNextDialog()}${this.renderTemplateEditor()}${this.renderFiles()}${this.renderWorkbench()}
      ${this.window('mh-list-panel', list !== null, () => { this.listOpen = null; this.requestUpdate(); }, (shown, close) => html`<mh-list-panel .ctx=${this.ctx} .spec=${shown ? list : null} ?done=${this.listOpen?.done ?? false} @close=${close}></mh-list-panel>`)}
      ${this.takes ? html`<mh-take-lists .t=${this.ctx.t} .from=${this.stores.taking()} .layout=${s.fromHub ? s.layout : null} .boardId=${s.boardId} .mayArrange=${status.canArrange !== false}
        .held=${this.overlaid()} @told=${(e: CustomEvent<string>) => this.notify({ text: e.detail })}></mh-take-lists>` : nothing}
      <mh-float-menu .t=${this.ctx.t}></mh-float-menu>`;
  }

  /** Pairs this device with the code; then the app starts as it does with a saved connection. */
  private async pair(code: string, name: string): Promise<void> {
    if (!this.env.served || this.pairing) return;
    this.pairing = true;
    const result = await this.env.served.pair(code, name);
    this.pairing = false;
    this.pairIssue = result === 'ok' ? 'none' : result;
    if (result !== 'ok') return;
    // a first start that was left under way is not this one's
    if (!this.env.served.fresh?.()) this.keep(PROGRESS_KEY, null);
    this.justPaired = true;
    await this.controller.start();
    this.followOnboarding();
  }

  // ----- the first start of a hub -----

  private kept(key: string): string | null {
    try { return safeStorage(() => window.localStorage).getItem(key); } catch { return null; }
  }

  private keep(key: string, value: string | null): void {
    const storage = safeStorage(() => window.localStorage);
    try { if (value === null) storage.removeItem(key); else storage.setItem(key, value); } catch { /* best effort: it lasts as long as the page */ }
  }

  /** The hubs this browser did or skipped the first start of. */
  private onboarded(): string[] {
    try {
      const list: unknown = JSON.parse(this.kept(ONBOARDED_KEY) ?? '[]');
      return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
    } catch { return []; }
  }

  /** May this device arrange the hub, as far as is known now. */
  private mayArrangeHub(): boolean {
    return this.env.served?.knownRole() === 'edit' && this.env.served.mayArrange();
  }

  /**
   * The first start follows the app: it begins or goes on as soon as the hub is known, before the dashboard is drawn;
   * it ends quietly when this device is taken away or may only use.
   */
  private followOnboarding(): void {
    if (!this.env.served || this.safe) return;
    if (this.state.phase === 'connect') {
      if (this.onboarding) this.keep(PROGRESS_KEY, null);
      this.onboarding = null;
      return;
    }
    if (this.onboarding && this.env.served.knownRole() === 'use') {
      this.keep(PROGRESS_KEY, null);
      this.onboarding = null;
      return;
    }
    if (this.justPaired && this.beginOnboarding()) this.justPaired = false;
    this.resumeOnboarding();
  }

  /** Just paired here: the first device of a hub that nobody arranged gets the first start. False until the hub is known. */
  private beginOnboarding(): boolean {
    const hub = this.controller.hubId();
    if (hub === null) return false;
    // what the page kept from before is not looked for again
    this.progressRead = true;
    if (!this.env.served?.fresh?.() || this.env.served.knownRole() !== 'edit' || this.onboarded().includes(hub)) return true;
    this.onboarding = { hub, step: 'welcome', choices: defaultChoices(this.state.look.house?.seed ?? rustigExpressive.color.defaultSeed), since: Date.now() };
    this.keep(PROGRESS_KEY, writeProgress(this.onboarding));
    this.fetchStart();
    void this.readForOnboarding();
    return true;
  }

  /** Loaded anew halfway: it goes on where it was, with the choices of then. What is of another hub, or too old, goes. */
  private resumeOnboarding(): void {
    if (this.progressRead || !this.env.served) return;
    const hub = this.controller.hubId();
    if (hub === null) return;
    this.progressRead = true;
    const text = this.kept(PROGRESS_KEY);
    if (text === null) return;
    const progress = readProgress(text, hub, Date.now());
    if (!progress || this.env.served.knownRole() !== 'edit') { this.keep(PROGRESS_KEY, null); return; }
    this.onboarding = progress;
    this.fetchStart();
    void this.readForOnboarding();
    // the choices were being applied when the page went: once more, which changes nothing that is there already
    if (progress.step === 'build' || progress.step === 'practice') this.applyOnboarding(progress.choices);
  }

  /** Its script comes already while the code is typed, so there is nearly never anything to wait for. Without it the dashboard is shown, and the next time the page is loaded it goes on. */
  private fetchStart(): void {
    if (this.startComes || this.scripts.isThere('mh-onboarding')) return;
    this.startComes = true;
    let over = false;
    const end = (there: boolean): void => {
      if (over) return;
      over = true;
      this.startComes = false;
      this.env.clearTimeout(timer);
      if (!there && this.onboarding && !this.scripts.isThere('mh-onboarding')) {
        this.onboarding = null;
        this.notify({ text: this.ctx.t('onboarding.failed'), tone: 'error' });
      }
      this.requestUpdate();
    };
    const timer = this.env.setTimeout(() => end(false), GIVE_UP_MS);
    this.scripts.load('mh-onboarding').then(() => end(true), () => end(false));
  }

  /** Whoever pairs may be the first. */
  private fetchStartEarly(): void {
    if (this.startAsked) return;
    this.startAsked = true;
    this.scripts.load('mh-onboarding').catch(() => { /* it is asked for again when it is needed */ });
  }

  /** The first start goes on, and can be drawn. */
  private get startShown(): Progress | null {
    return this.onboarding && this.scripts.isThere('mh-onboarding') ? this.onboarding : null;
  }

  /** Whether the hub has weather and energy to fill their widgets, and whether it is dark there. */
  private async readForOnboarding(): Promise<void> {
    const [weatherRaw, energyRaw] = await Promise.all([this.controller.readWeather().catch(() => null), this.controller.readEnergy('day').catch(() => null)]);
    const weather = readWeather(weatherRaw);
    const energy = readEnergyReport(energyRaw);
    this.reads = { extras: [...(weather ? ['weather' as const] : []), ...(energy ? ['energy' as const] : [])], sunDark: weather?.daylight == null ? null : !weather.daylight };
  }

  private onOnboardingChange({ step, choices }: { step: StepId; choices: Choices }): void {
    if (!this.onboarding) return;
    const before = this.onboarding.step;
    // the choices are applied when the dashboard is made: not without the right to arrange, or before the hub answered
    if (step === 'build' && before !== 'build' && (!this.mayArrangeHub() || this.store.getSnapshot() === null)) return;
    this.onboarding = { ...this.onboarding, step, choices };
    this.keep(PROGRESS_KEY, writeProgress(this.onboarding));
    if (step === 'build' && before !== 'build') this.applyOnboarding(choices);
  }

  /** The choices, through the ways the theme panel and the settings use; the Overzicht only while it is automatic. */
  private applyOnboarding(choices: Choices): void {
    const { controller } = this;
    controller.setHouse({ theme: choices.theme, seed: choices.seed, mode: choices.mode });
    controller.followHouse();
    if (!this.phone && choices.density !== this.state.theme.density) controller.setTheme({ ...this.state.theme, density: choices.density });
    controller.setGrouping(choices.grouping);
    controller.setRooms(choices.rooms);
    const snapshot = this.store.getSnapshot();
    const automatic = this.state.layout.dashboards.find((d) => d.id === OVERVIEW_ID)?.sections == null;
    if (!snapshot || !automatic) return;
    const arranged = arrangeOverview(snapshot, choices, { locale: this.ctx.t.locale, today: this.ctx.t('onboarding.today'), newId: (prefix) => controller.newId(prefix) });
    if (arranged) controller.arrangeOverview(arranged);
  }

  /** Done or skipped: never again on this device for this hub; the dashboard comes in, with the pointer and the card. */
  private endOnboarding(): void {
    const progress = this.onboarding;
    if (!progress) return;
    this.keep(PROGRESS_KEY, null);
    this.keep(ONBOARDED_KEY, JSON.stringify([...new Set([...this.onboarded(), progress.hub])]));
    this.next ??= startNext();
    this.keep(NEXT_KEY, writeNext(this.next));
    this.onboarding = null;
    this.pointing = !this.phone && this.controller.status().canArrange !== false;
    this.arriving = true;
    if (this.arriveTimer !== null) clearTimeout(this.arriveTimer);
    this.arriveTimer = setTimeout(() => { this.arriveTimer = null; this.arriving = false; }, ARRIVE_MS);
  }

  private renderOnboarding(progress: Progress) {
    const snapshot = this.store.getSnapshot();
    const steps = stepsFor({ hasRooms: snapshot !== null && hasRooms(snapshot) });
    // a step this house has not, such as the rooms, is passed over
    const step = steps.includes(progress.step) ? progress.step : 'first';
    const touch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    return html`<mh-onboarding .t=${this.ctx.t} .snapshot=${snapshot} .steps=${steps} step=${step} .choices=${progress.choices} .presets=${rustigExpressive.color.presets}
      .extras=${this.reads.extras} .sunDark=${this.reads.sunDark} ?phone=${this.phone} ?systemDark=${this.media?.matches ?? false} ?touch=${touch} ?ready=${snapshot !== null && this.mayArrangeHub()}
      @onboarding-change=${(e: CustomEvent<{ step: StepId; choices: Choices }>) => this.onOnboardingChange(e.detail)}
      @onboarding-skip=${() => this.endOnboarding()} @onboarding-finish=${() => this.endOnboarding()}></mh-onboarding>`;
  }

  // ----- the card "Verder inrichten" -----

  /** What the card shows on this device now; null without one, and in kiosk mode, whose way out is the lock alone. */
  private nextView(): { steps: NextStep[]; done: NextStep[] } | null {
    const { next } = this;
    if (!next || next.dismissed || this.state.wall.kiosk) return null;
    const steps = nextSteps({ phone: this.phone, mayArrange: this.controller.status().canArrange !== false });
    const done = [...next.done, ...(hasWidget(this.state.layout) ? ['widget' as const] : [])];
    return { steps, done: steps.filter((step) => done.includes(step)) };
  }

  private markNext(step: NextStep): void {
    if (!this.next || this.next.dismissed) return;
    const next = withDone(this.next, step);
    if (next === this.next) return;
    this.next = next;
    this.keep(NEXT_KEY, writeNext(next));
  }

  private dismissNext(): void {
    if (!this.next) return;
    this.next = { ...this.next, dismissed: true };
    this.keep(NEXT_KEY, writeNext(this.next));
  }

  private onNextStep(step: NextStep): void {
    if (step === 'pair' || step === 'away') { this.nextDialog = step; return; }
    if (step === 'wall') { this.openWall(); return; }
    this.pointing = false;
    this.controller.setEditing(true);
    this.markNext('edit');
    if (step === 'widget') this.openAdd();
  }

  /** The window to add something, for the first section of this dashboard or for its panel. */
  private openAdd(): void {
    if (this.state.board?.arrangement?.kind === 'panel') { this.openEditPanel({ kind: 'add', sectionId: null }); return; }
    const first = this.boardBlocks().find((block) => block.type === 'section');
    if (first?.type === 'section') this.openEditPanel({ kind: 'add', sectionId: first.section.id });
  }

  private renderNextDialog() {
    const { t } = this.ctx;
    const which = this.nextDialog;
    const close = (done: boolean) => { if (done && which) this.markNext(which); this.nextDialog = null; };
    const lines = which === 'away'
      ? [t('next.awayDialog.step1'), t('next.awayDialog.step2', { address: PAGES_TEXT }), t('next.awayDialog.step3')]
      : [t('next.pairDialog.step1', { address: location.host }), t('next.pairDialog.step2'), t('next.pairDialog.step3')];
    return html`<mh-dialog class="next" form ?open=${which !== null} heading=${which === null ? '' : t(which === 'away' ? 'next.awayDialog.title' : 'next.pairDialog.title')}
      @cancel=${() => close(false)}><ol class="next-steps">${lines.map((line) => html`<li><div>${richText(line)}</div></li>`)}</ol>
      ${which === 'away' ? html`<mh-button slot="actions" variant="text" @click=${() => { window.open(PAGES_URL, '_blank', 'noopener'); }}>${t('next.awayDialog.open')}</mh-button>` : nothing}
      <mh-button slot="actions" data-autofocus @click=${() => close(true)}>${t('next.ok')}</mh-button>
    </mh-dialog>`;
  }

  private renderPairing() {
    return html`<mh-pair-screen .t=${this.ctx.t} issue=${this.pairIssue} scanned=${this.scanned} kind=${this.env.served?.kind() ?? 'laptop'} ?busy=${this.pairing} ?revoked=${this.state.connectIssue === 'revoked'}
      @pair=${(e: CustomEvent<{ code: string; name: string }>) => { void this.pair(e.detail.code, e.detail.name); }}></mh-pair-screen>`;
  }

  /** A page with a key: where it stands with the app on its hub, for the settings; null where that does not count. */
  private awayState(): AwayState | null {
    const { away, synced } = this.env;
    if (!away) return null;
    if (!synced) return { paired: false, role: null, up: false, mismatch: null };
    return { paired: true, role: synced.knownRole(), up: synced.up(), mismatch: synced.mismatch() };
  }

  /** Takes this page off the hub; the copy of the dashboards here stays, and the page starts anew without the hub. */
  private async unpairAway(): Promise<void> {
    await this.env.away?.unpair();
    this.reloadForgotten();
  }

  /** The page started anew because the hub took its pairing away: said once. */
  private sayAwayGone(): void {
    let gone = false;
    try {
      gone = window.sessionStorage.getItem(AWAY_GONE_KEY) !== null;
      window.sessionStorage.removeItem(AWAY_GONE_KEY);
    } catch { /* best effort */ }
    // once the page has its snackbar
    if (gone) void this.updateComplete.then(() => this.notify({ text: this.ctx.t('sync.gone'), icon: 'link_off' }));
  }

  /** Inside a frame of another website: the default theme on the page and the language of the browser, nothing else. */
  private showFramed(): void {
    const languages = navigator.languages?.length ? [...navigator.languages] : [navigator.language];
    this.framedT ??= createTranslate(resolveLanguage(null, languages));
    document.documentElement.lang = this.framedT.language;
    applyThemeTo(document.documentElement, createDefaultConfig().theme, this.media?.matches ?? false);
    this.requestUpdate();
  }

  override render() {
    // the address without what the other website put behind it
    if (this.framed) return html`<mh-framed-screen .t=${this.framedT} address=${`${location.origin}${location.pathname}`}></mh-framed-screen>`;
    if (!this.state) return nothing;
    this.applyTheme();
    const phase = this.state.phase;
    const s = this.state;
    const body = phase === 'connect' && this.env.served ? this.renderPairing() : phase === 'connect'
      ? html`<mh-connect-screen .t=${this.ctx.t} issue=${s.connectIssue} ?busy=${s.busy} ?waitingForPermission=${s.waitingForPermission} .review=${s.review} address=${s.savedAddress}
          @connect=${(e: CustomEvent<{ address: string; apiKey: string }>) => { void this.controller.connect(e.detail.address, e.detail.apiKey); }}
          @continue=${() => this.controller.continueWithMissingRights()} @other-key=${() => { void this.controller.useOtherKey(); }}
          @demo=${(e: CustomEvent<{ which?: Demo } | null>) => { void this.controller.startDemo(e.detail?.which ?? 'camper'); }}
          @cancel=${() => { this.controller.cancelConnect(); }}></mh-connect-screen>`
      : this.startShown ? this.renderOnboarding(this.startShown) : this.renderDashboard(this.onboarding !== null);
    return html`${body}<mh-snackbar></mh-snackbar>${this.renderMessage()}${this.renderCamera()}${this.renderRest()}`;
  }
}

const begin = (): void => { if (!customElements.get('mh-app')) customElements.define('mh-app', MhApp); };
/** The language that was chosen in this browser, before anything else of it is read. */
const chosenLanguage = (): Language | null => { try { return createLocalConfigStore(safeStorage(() => window.localStorage)).peek().language; } catch { return null; } };
// nobody sees another language first; without its texts it is in Dutch, and still there
const spoken = resolveLanguage(chosenLanguage(), typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language ?? '']);
if (hasLanguage(spoken)) begin();
else void fetchLanguage(spoken).then(begin, begin);

declare global {
  interface HTMLElementTagNameMap { 'mh-app': MhApp }
}
