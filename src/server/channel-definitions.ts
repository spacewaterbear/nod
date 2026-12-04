import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  ChannelSetupFailure,
  telegramSecret,
  telegramUserId,
  type ChannelSetupVerifier,
} from '../ports/channel-settings.ts';
import type { ChannelPairingRequest } from '../ports/messaging.ts';
import type {
  ChannelLinkStatus,
  ChannelProvider,
  ChannelSetupSummary,
} from '../shared/contracts.ts';

export const linkedModes = new Set(['linked', 'bot', 'self-chat']);
export type ChannelObservationState =
  'disabled' | 'setup_pending' | 'connected' | 'configured_unverified';

export type PairingContext = {
  verifier: ChannelSetupVerifier;
  linkStatus?(): Promise<ChannelLinkStatus>;
};
type ChannelDefinition = {
  fields: Set<string>;
  defaultMode: string;
  modes: readonly string[];
  managedReady(values: Record<string, string>): boolean;
  state(channel: ChannelSetupSummary): ChannelObservationState;
  pairing: {
    sender: z.ZodType;
    ownerFields: readonly string[];
    owner(request: ChannelPairingRequest): {
      settings: Record<string, string>;
      summary?: Partial<ChannelSetupSummary>;
    };
    account?(configured: Record<string, string>): string | undefined;
    startOnSave: boolean;
    start(
      summary: ChannelSetupSummary,
      context: PairingContext,
    ): Promise<{ code: string; url: string }>;
  };
};

function pairingCode() {
  return randomBytes(24).toString('base64url');
}

export const channelDefinitions: Record<ChannelProvider, ChannelDefinition> = {
  telegram: {
    fields: new Set([
      'TELEGRAM_ENABLED',
      'TELEGRAM_BOT_TOKEN',
      'TELEGRAM_ALLOWED_USER_ID',
      'TELEGRAM_WEBHOOK_SECRET_TOKEN',
      'TELEGRAM_MODE',
      'TELEGRAM_PAIRING_CODE_HASH',
      'TELEGRAM_PAIRING_EXPIRES_AT',
      'TELEGRAM_PAIRING_CANDIDATE',
    ]),
    defaultMode: 'polling',
    modes: ['polling', 'webhook'],
    managedReady: (values) =>
      /^\d+:[A-Za-z0-9_-]+$/.test(values.TELEGRAM_BOT_TOKEN ?? '') &&
      telegramSecret.test(values.TELEGRAM_WEBHOOK_SECRET_TOKEN ?? ''),
    state: (telegram) =>
      !telegram.allowedUserId || telegram.webhookStatus === 'registration_pending'
        ? 'setup_pending'
        : telegram.mode === 'polling' ||
            (telegram.mode === 'webhook' && telegram.webhookStatus === 'registered')
          ? 'connected'
          : 'configured_unverified',
    pairing: {
      sender: z.object({ senderId: z.string().regex(telegramUserId) }),
      ownerFields: ['TELEGRAM_ALLOWED_USER_ID'],
      owner: (request) => ({
        settings: { TELEGRAM_ALLOWED_USER_ID: request.senderId },
        summary: { allowedUserId: request.senderId },
      }),
      account: (configured) => configured.TELEGRAM_BOT_TOKEN?.split(':')[0],
      startOnSave: true,
      async start(summary) {
        const handle = summary.accountHandle;
        if (!handle || !/^@[A-Za-z0-9_]{1,64}$/.test(handle))
          throw new ChannelSetupFailure('verification_failed');
        const code = pairingCode();
        return { code, url: `https://t.me/${handle.slice(1)}?start=${code}` };
      },
    },
  },
  whatsapp: {
    fields: new Set([
      'WHATSAPP_ENABLED',
      'WHATSAPP_MODE',
      'WHATSAPP_POLICY_CONFIRMED',
      'WHATSAPP_ACCESS_TOKEN',
      'WHATSAPP_APP_SECRET',
      'WHATSAPP_PHONE_NUMBER_ID',
      'WHATSAPP_ALLOWED_NUMBER',
      'WHATSAPP_ALLOWED_LID',
      'WHATSAPP_VERIFY_TOKEN',
      'WHATSAPP_PAIRING_CODE_HASH',
      'WHATSAPP_PAIRING_EXPIRES_AT',
    ]),
    defaultMode: 'cloud',
    modes: [...linkedModes, 'cloud'],
    managedReady: (values) =>
      values.WHATSAPP_POLICY_CONFIRMED === 'true' &&
      (linkedModes.has(values.WHATSAPP_MODE ?? '') ||
        (values.WHATSAPP_MODE === 'cloud' &&
          [
            'WHATSAPP_ACCESS_TOKEN',
            'WHATSAPP_APP_SECRET',
            'WHATSAPP_PHONE_NUMBER_ID',
            'WHATSAPP_ALLOWED_NUMBER',
            'WHATSAPP_VERIFY_TOKEN',
          ].every((name) => Boolean(values[name])) &&
          /^\d+$/.test(values.WHATSAPP_PHONE_NUMBER_ID ?? '') &&
          /^\d{7,15}$/.test(values.WHATSAPP_ALLOWED_NUMBER ?? ''))),
    state: (whatsapp) =>
      whatsapp.mode === 'linked'
        ? whatsapp.connectionState === 'connected'
          ? 'connected'
          : 'setup_pending'
        : whatsapp.mode === 'webhook'
          ? 'configured_unverified'
          : 'setup_pending',
    pairing: {
      sender: z.object({
        senderId: z.string().regex(/^(?:\d{7,15}|\d{1,32}@lid)$/),
        threadId: z.string().regex(/^\d{1,32}@(?:s\.whatsapp\.net|lid)$/),
      }),
      ownerFields: ['WHATSAPP_ALLOWED_NUMBER', 'WHATSAPP_ALLOWED_LID'],
      owner: (request) => ({
        settings: {
          ...(request.senderId.endsWith('@lid')
            ? {}
            : { WHATSAPP_ALLOWED_NUMBER: request.senderId }),
          ...(request.threadId.endsWith('@lid') ? { WHATSAPP_ALLOWED_LID: request.threadId } : {}),
        },
      }),
      startOnSave: false,
      async start(summary, context) {
        const link =
          summary.mode === 'linked'
            ? await context.linkStatus?.().catch(() => undefined)
            : undefined;
        if (link?.state !== 'connected') throw new ChannelSetupFailure('pairing_unavailable');
        const number = link.accountHandle;
        if (!number || !/^\+\d{7,15}$/.test(number))
          throw new ChannelSetupFailure('pairing_unavailable');
        const code = pairingCode();
        return { code, url: `https://wa.me/${number.slice(1)}?text=${code}` };
      },
    },
  },
  simplex: {
    fields: new Set([
      'SIMPLEX_ENABLED',
      'SIMPLEX_ALLOWED_CONTACT_ID',
      'SIMPLEX_PAIRING_CODE_HASH',
      'SIMPLEX_PAIRING_EXPIRES_AT',
    ]),
    defaultMode: 'bot',
    modes: ['bot'],
    managedReady: () => false,
    state: (simplex) => (simplex.pairedUser ? 'connected' : 'setup_pending'),
    pairing: {
      sender: z.object({ senderId: z.string().regex(/^\d{1,20}$/) }),
      ownerFields: ['SIMPLEX_ALLOWED_CONTACT_ID'],
      owner: (request) => ({ settings: { SIMPLEX_ALLOWED_CONTACT_ID: request.senderId } }),
      startOnSave: true,
      async start(_summary, context) {
        if (!context.verifier.invite) throw new ChannelSetupFailure('pairing_unavailable');
        const { code, link } = await context.verifier.invite('simplex');
        return { code, url: link };
      },
    },
  },
};
