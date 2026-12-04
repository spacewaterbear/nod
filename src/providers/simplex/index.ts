import type { ChannelSetupVerifier } from '../../ports/channel-settings.ts';
import type { MessagingTransport } from '../../ports/messaging.ts';
import { createSimplexClient, type SimplexSocketFactory } from './client.ts';
import { createSimplexSetupVerifier } from './settings.ts';
import { createSimplexTransport, type SimplexDrop } from './transport.ts';

export function createSimplex(options: { url: string; socket?: SimplexSocketFactory }): {
  verifier: ChannelSetupVerifier;
  transport(options: { owner?: string; onDrop(drop: SimplexDrop): void }): MessagingTransport;
  close(): void;
} {
  const client = createSimplexClient({ url: options.url, socket: options.socket });
  return {
    verifier: createSimplexSetupVerifier({ client }),
    transport: (transport) => createSimplexTransport({ client, ...transport }),
    close: () => client.close(),
  };
}
