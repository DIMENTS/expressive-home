import { request as httpRequest, type ClientRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { turn } from './turn';
import { until } from './until';

// The server of the app and a page of it are in one process in a test, with a real connection between them. How long that takes
// says nothing: on a busy computer the process stands still for a while at any moment. So nothing here waits for a time; it waits
// for what was sent to come.

/** What a page has open with the server. */
export interface LiveStream {
  /** What came, in the order it was sent. */
  events: [string, unknown][];
  /** Whether the server ended it. */
  ended(): boolean;
  response: IncomingMessage;
  /**
   * Waits until everything the server sent until now has come, and what it began that waits for nothing outside the process. A
   * mark goes behind it over the same stream, where nothing can pass it: what did not come before the mark was not sent by
   * then. What would only be sent a while later, by a clock, it does not see.
   */
  arrived(): Promise<void>;
}

let opened = 0;

/** Opens the live stream of a paired device, and gives it when what the server greets with has come. */
export async function liveStream(server: Server, cookie: string): Promise<LiveStream> {
  const { port } = server.address() as AddressInfo;
  const number = String(opened += 1);
  const end = new Promise<ServerResponse>((done) => {
    const look = (request: IncomingMessage, answer: ServerResponse): void => {
      if (request.headers['x-test-stream'] !== number) return;
      server.off('request', look);
      done(answer);
    };
    server.on('request', look);
  });
  const response = await new Promise<IncomingMessage>((done, fail) => {
    httpRequest({ host: '127.0.0.1', port, path: '/api/events', headers: { host: `127.0.0.1:${port}`, cookie, 'x-test-stream': number } }, done).on('error', fail).end();
  });
  const sender = await end;
  const events: [string, unknown][] = [];
  const marks = new Map<string, () => void>();
  let [ended, rest] = [false, ''];
  response.setEncoding('utf8').on('data', (part: string) => {
    rest += part;
    for (let at = rest.indexOf('\n\n'); at !== -1; at = rest.indexOf('\n\n')) {
      const [event = '', data = ''] = rest.slice(0, at).split('\n');
      rest = rest.slice(at + 2);
      if (event.startsWith(':')) marks.get(event)?.();
      else events.push([event.replace('event: ', ''), JSON.parse(data.replace('data: ', ''))]);
    }
  });
  response.on('error', () => {});
  response.on('end', () => { ended = true; });
  const closed = new Promise<void>((done) => { response.on('close', () => done()); });
  const arrived = async (): Promise<void> => {
    await turn();
    // the last word was said: nothing can follow it
    if (sender.writableEnded || sender.destroyed) return closed;
    const mark = `: ${marks.size + 1}`;
    const came = new Promise<void>((done) => { marks.set(mark, done); });
    sender.write(`${mark}\n\n`);
    await Promise.race([came, closed]);
  };
  await arrived();
  return { events, ended: () => ended, response, arrived };
}

/** The connections of a server as it has them itself; asked for before it listens. */
export function socketsOf(server: Server): Socket[] {
  const sockets: Socket[] = [];
  server.on('connection', (socket) => { sockets.push(socket); });
  return sockets;
}

/** Waits until the server read all that was sent of a question until now, so that something can happen before the rest. */
export async function received(sockets: readonly Socket[], sending: ClientRequest): Promise<void> {
  // what is written goes to the connection a moment later
  await turn();
  await until('the server read what was sent', () => {
    const { localPort, bytesWritten = 0 } = sending.socket ?? {};
    return bytesWritten > 0 && sockets.some((socket) => socket.remotePort === localPort && socket.bytesRead === bytesWritten);
  });
}
