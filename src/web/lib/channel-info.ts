import type { ChannelProvider, ChannelSetupSummary } from '../../shared/contracts';
import type { ChannelSettings } from './secondary-pages';

export function telegramState(setup: ChannelSetupSummary | undefined) {
  const saved = Boolean(setup?.enabled);
  const needsDelivery = saved && setup?.webhookStatus === 'registration_pending';
  const ready = saved && !needsDelivery;
  const paired = Boolean(ready && setup?.allowedUserId);
  const expiry = saved ? setup?.pairingExpiresAt : undefined;
  const expired = Boolean(expiry && Date.parse(expiry) <= Date.now());
  return {
    saved,
    needsDelivery,
    ready,
    paired,
    expired,
    waiting: Boolean(ready && expiry && !expired),
  };
}

export function pairingOpen(setup: ChannelSetupSummary | undefined) {
  const expiry = setup?.pairingExpiresAt;
  return Boolean(expiry && Date.parse(expiry) > Date.now());
}

export interface ChannelInfo {
  name: string;
  description: string;
  pairingRoute: string;
  avatar: 'bot' | 'person';
  finishSetup: 'panel' | 'callback';
  needsPairing(setup: ChannelSetupSummary): boolean;
  watch(setup: ChannelSetupSummary | undefined): boolean;
  connected(setup: ChannelSetupSummary): boolean;
  reopenAfterReconnect(setup: ChannelSetupSummary | undefined): boolean;
  prepare?(actions: {
    load(): Promise<ChannelSettings | undefined>;
    pairingLink(): Promise<string | null>;
  }): Promise<void>;
}

export const channelInfo: Record<ChannelProvider, ChannelInfo> = {
  telegram: {
    name: 'Telegram',
    description: 'Message Nod in a private chat with your bot.',
    pairingRoute: '/api/channel-settings/telegram/pairing',
    avatar: 'bot',
    finishSetup: 'panel',
    needsPairing: (setup) => !setup.allowedUserId,
    watch: (setup) => telegramState(setup).waiting,
    connected: (setup) => telegramState(setup).paired,
    reopenAfterReconnect: () => false,
    async prepare({ load, pairingLink }) {
      const latest = await load();
      if (!latest?.ready) return;
      const state = telegramState(
        latest.channels.find((channel) => channel.provider === 'telegram'),
      );
      if (state.saved && !state.paired && !state.waiting) await pairingLink();
    },
  },
  whatsapp: {
    name: 'WhatsApp',
    description: 'Chat with Nod in WhatsApp.',
    pairingRoute: '/api/channel-settings/whatsapp/phone',
    avatar: 'person',
    finishSetup: 'callback',
    needsPairing: () => false,
    watch: (setup) => Boolean(setup?.enabled && setup.mode === 'linked'),
    connected: (setup) => setup.mode !== 'linked',
    reopenAfterReconnect: (setup) => setup?.mode === 'linked',
  },
  simplex: {
    name: 'SimpleX',
    description: 'Chat with Nod in SimpleX.',
    pairingRoute: '/api/channel-settings/simplex/pairing',
    avatar: 'bot',
    finishSetup: 'panel',
    needsPairing: (setup) => !setup.pairedUser,
    watch: (setup) => Boolean(setup?.enabled && !setup.pairedUser && pairingOpen(setup)),
    connected: (setup) => Boolean(setup.pairedUser),
    reopenAfterReconnect: () => false,
    async prepare({ load, pairingLink }) {
      const latest = await load();
      const setup = latest?.channels.find((channel) => channel.provider === 'simplex');
      if (latest?.ready && setup?.enabled && !setup.pairedUser) await pairingLink();
    },
  },
};
