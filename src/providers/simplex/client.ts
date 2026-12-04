import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export type SimplexEvent = { type: string } & Record<string, unknown>;

export type SimplexSocketFactory = (
  url: string,
  handlers: { open(): void; message(data: string): void; close(): void },
) => { send(data: string): void; close(): void };

export class SimplexError extends Error {
  constructor(
    readonly reason: 'unreachable' | 'timeout' | 'closed' | 'command_failed',
    message: string,
    readonly types: readonly string[] = [],
  ) {
    super(message);
  }
}

export interface SimplexClient {
  readonly connected: boolean;
  readonly error: string | undefined;
  request(cmd: string, signal?: AbortSignal): Promise<SimplexEvent>;
  subscribe(listener: (event: SimplexEvent) => void): () => void;
  onStatus(listener: () => void): () => void;
  close(): void;
}

const frameSchema = z.object({
  corrId: z.string().optional(),
  resp: z.looseObject({ type: z.string().min(1) }),
});
const errorTypes = z.looseObject({
  type: z.string().optional(),
  errorType: z.looseObject({ type: z.string() }).optional(),
  storeError: z.looseObject({ type: z.string() }).optional(),
  agentError: z.looseObject({ type: z.string() }).optional(),
});
const bufferLimit = 500;

const webSocket: SimplexSocketFactory = (url, handlers) => {
  const socket = new WebSocket(url);
  socket.addEventListener('open', handlers.open);
  socket.addEventListener('message', (event) => {
    if (typeof event.data === 'string') handlers.message(event.data);
  });
  socket.addEventListener('close', handlers.close);
  return socket;
};

function commandFailure(resp: SimplexEvent) {
  const parsed = errorTypes.safeParse(resp.chatError);
  const types = parsed.success
    ? [
        parsed.data.type,
        parsed.data.errorType?.type,
        parsed.data.storeError?.type,
        parsed.data.agentError?.type,
      ].filter((type): type is string => Boolean(type))
    : [];
  return new SimplexError(
    'command_failed',
    `The SimpleX command failed${types.length ? ` (${types.join('/')})` : ''}.`,
    types,
  );
}

export function createSimplexClient(options: {
  url: string;
  socket?: SimplexSocketFactory;
  requestTimeoutMs?: number;
  retryDelaysMs?: readonly number[];
}): SimplexClient {
  const factory = options.socket ?? webSocket;
  const timeout = options.requestTimeoutMs ?? 15_000;
  const delays = options.retryDelaysMs ?? [1000, 2000, 5000, 10000, 30000];
  const pending = new Map<
    string,
    {
      resolve(event: SimplexEvent): void;
      reject(error: Error): void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const listeners = new Set<(event: SimplexEvent) => void>();
  const statusListeners = new Set<() => void>();
  const buffered: SimplexEvent[] = [];
  let socket: ReturnType<SimplexSocketFactory> | undefined;
  let connected = false;
  let error: string | undefined;
  let closed = false;
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  function changed() {
    for (const listener of statusListeners) listener();
  }
  function settle(corrId: string) {
    const entry = pending.get(corrId);
    if (entry) {
      clearTimeout(entry.timer);
      pending.delete(corrId);
    }
    return entry;
  }
  function failAll(failure: SimplexError) {
    for (const corrId of [...pending.keys()]) settle(corrId)?.reject(failure);
  }
  function receive(data: string) {
    let parsed;
    try {
      parsed = frameSchema.safeParse(JSON.parse(data));
    } catch {
      return;
    }
    if (!parsed.success) return;
    const { corrId, resp } = parsed.data;
    if (corrId) {
      const entry = settle(corrId);
      if (entry)
        resp.type === 'chatCmdError' ? entry.reject(commandFailure(resp)) : entry.resolve(resp);
      return;
    }
    if (listeners.size) for (const listener of listeners) listener(resp);
    else {
      buffered.push(resp);
      if (buffered.length > bufferLimit) buffered.shift();
    }
  }
  function lost(current: ReturnType<SimplexSocketFactory> | undefined, wasConnected: boolean) {
    if (socket !== current) return;
    socket = undefined;
    connected = false;
    error = wasConnected
      ? 'The SimpleX service closed the connection.'
      : 'The SimpleX service could not be reached.';
    failAll(new SimplexError('closed', 'The SimpleX connection closed before the reply.'));
    changed();
    if (!closed) retry = setTimeout(connect, delays[Math.min(attempt++, delays.length - 1)]);
  }
  function connect() {
    if (closed) return;
    let current: ReturnType<SimplexSocketFactory> | undefined;
    let opened = false;
    try {
      current = factory(options.url, {
        open() {
          if (socket !== current) return;
          opened = true;
          attempt = 0;
          connected = true;
          error = undefined;
          changed();
        },
        message(data) {
          if (socket === current) receive(data);
        },
        close() {
          lost(current, opened);
        },
      });
      socket = current;
    } catch {
      socket = undefined;
      lost(undefined, false);
    }
  }

  connect();
  return {
    get connected() {
      return connected;
    },
    get error() {
      return error;
    },
    request(cmd, signal) {
      const current = socket;
      if (!current || !connected)
        return Promise.reject(
          new SimplexError('unreachable', error ?? 'The SimpleX service is not connected.'),
        );
      const corrId = randomUUID();
      return new Promise<SimplexEvent>((resolve, reject) => {
        const timer = setTimeout(() => {
          settle(corrId);
          reject(new SimplexError('timeout', 'The SimpleX service did not reply in time.'));
        }, timeout);
        pending.set(corrId, { resolve, reject, timer });
        signal?.addEventListener(
          'abort',
          () => {
            if (settle(corrId)) reject(signal.reason);
          },
          { once: true },
        );
        current.send(JSON.stringify({ corrId, cmd }));
      });
    },
    subscribe(listener) {
      listeners.add(listener);
      for (const event of buffered.splice(0)) listener(event);
      return () => listeners.delete(listener);
    },
    onStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    close() {
      closed = true;
      clearTimeout(retry);
      const current = socket;
      socket = undefined;
      connected = false;
      failAll(new SimplexError('closed', 'The SimpleX connection closed before the reply.'));
      current?.close();
    },
  };
}
