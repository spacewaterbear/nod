import type { ReactNode } from 'react';
import type { ChannelSetupSummary } from '../../shared/contracts';
import type { ChannelSettings } from '../lib/secondary-pages';

export interface ChannelPanelProps {
  setup?: ChannelSetupSummary;
  lastMessageAt?: string | null;
  ready: boolean;
  busy: boolean;
  loading: boolean;
  error: string;
  loadError: string;
  pairingUrl: string | null;
  updating: boolean;
  save(body: object): Promise<{ ok: boolean; channel?: ChannelSetupSummary }>;
  pairingLink(): Promise<string | null>;
  load(): Promise<ChannelSettings | undefined>;
  update(): void;
  close(): void;
  disconnect(): void;
}

export interface ChannelPanel {
  Setup(props: ChannelPanelProps): ReactNode;
  Manage(props: ChannelPanelProps): ReactNode;
}
