// The page of a wall tablet and the app on the hub: the page says per stream what it is, so that a flow can reach it,
// and says that what came was done.

import type { LinkEvents } from './link';
import type { WallAction } from '../wall/message';

/** What this page is, apart from its stream. */
export interface WallPage {
  /** It has a rest screen: the wall tablet is on, and it is no phone. */
  rest: boolean;
  /** The page is in sight. */
  visible: boolean;
  /** Fully Kiosk lets it reach the screen. */
  fully: boolean;
}

/** Which version of what the app sends this page knows: 2 knows cameras. */
export const WALL_CARDS = 2;

type ChannelEvents = Pick<LinkEvents, 'open' | 'wall' | 'lost'>;

/** The part of the link that is used. */
export interface WallChannelLink {
  on<K extends keyof ChannelEvents>(type: K, listener: (value: ChannelEvents[K]) => void): () => void;
  request(method: 'POST', path: string, body: unknown): Promise<unknown>;
}

export interface WallChannelDeps {
  link: WallChannelLink;
  /** What the page is now. */
  page(): WallPage;
}

export function createWallChannel(deps: WallChannelDeps) {
  let stream: string | null = null;
  /** What this stream was last told, as text; '' when it is to be told. */
  let told = '';
  /** One telling at a time: what changes meanwhile is told after it, so that the hub keeps the last word. */
  let sending = false;
  let again = false;
  let act: ((action: WallAction) => boolean) | null = null;
  /** Counts every stream that went or came anew: what was asked over one before cannot come over this one. */
  let life = 0;

  async function tell(): Promise<void> {
    if (stream === null) return;
    if (sending) {
      again = true;
      return;
    }
    const { rest, visible, fully } = deps.page();
    const body = { stream, rest, visible, fully, cards: WALL_CARDS };
    const text = JSON.stringify(body);
    if (text === told) return;
    told = text;
    sending = true;
    try {
      await deps.link.request('POST', 'api/wall', body);
    } catch {
      // told again at the next change, or with the next stream
      if (told === text) told = '';
    } finally {
      sending = false;
      if (again) {
        again = false;
        void tell();
      }
    }
  }

  deps.link.on('open', (open) => {
    if (open.stream === undefined) return;
    if (open.stream !== stream) {
      stream = open.stream;
      told = '';
      life += 1;
    }
    void tell();
  });
  deps.link.on('lost', () => { life += 1; });
  deps.link.on('wall', ({ id, ...action }) => {
    const { rest, visible } = deps.page();
    // a tab in the background, or a phone, leaves it to a wall tablet in sight
    if (!rest || !visible || act === null || !act(action)) return;
    deps.link.request('POST', 'api/wall', { ack: id }).catch(() => {});
  });

  return {
    /** What the page is may be another thing now. */
    changed(): void {
      void tell();
    },
    /** What a flow has this wall tablet do; true when it was done. */
    onAction(listener: (action: WallAction) => boolean): void {
      act = listener;
    },
    /**
     * A trial of the screen off: the app on the hub is asked to wake this page over its stream when it is over. Null
     * when there is no stream or the app did not take it; otherwise it says, when asked, whether the stream lived all
     * the while.
     */
    async tryOff(seconds: number): Promise<{ lived(): boolean } | null> {
      if (stream === null) return null;
      const asked = life;
      try {
        await deps.link.request('POST', 'api/wall', { stream, try: seconds });
      } catch {
        return null;
      }
      return { lived: () => life === asked };
    },
  };
}

export type WallChannel = ReturnType<typeof createWallChannel>;
