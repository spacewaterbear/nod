import type { ChannelProvider } from '../../shared/contracts';
import type { ChannelPanel } from './channel-panel';
import { simplexPanel } from './simplex-panel';
import { telegramPanel } from './telegram-panel';
import { whatsappPanel } from './whatsapp-panel';

export const channelPanels: Record<ChannelProvider, ChannelPanel> = {
  telegram: telegramPanel,
  whatsapp: whatsappPanel,
  simplex: simplexPanel,
};
