import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, CircleCheck, Settings, Unlink, UserRound } from '../components/icons';
import { IntegrationCard } from '../components/integration-card';
import type { ChannelPanelProps } from '../components/channel-panel';
import { channelPanels } from '../components/channel-panels';
import {
  channelProviders,
  type ChannelProvider,
  type ChannelSetupSummary,
} from '../../shared/contracts';
import { useChannelSettings } from '../hooks/use-channel-settings';
import { channelInfo } from '../lib/channel-info';
import { formatDateTime } from '../lib/date-format';
import {
  AlertDialog,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Loading,
  Notice,
} from '../components/ui';

const providers = channelProviders.map((id) => ({ id, ...channelInfo[id] }));
const channelStatus = {
  'needs-setup': 'Needs setup',
  'coming-soon': 'Coming soon',
  'connection-failed': 'Connection failed',
  connecting: 'Connecting',
};
function ChannelCard({
  provider,
  setup,
  configured,
  connected,
  busy,
  onConnect,
  onPair,
  onReconnect,
  available,
  error,
  lastMessageAt,
}: {
  provider: (typeof providers)[number];
  setup?: ChannelSetupSummary;
  configured: boolean;
  connected: boolean;
  busy: boolean;
  onConnect(): void;
  onPair(): void;
  onReconnect(): void;
  available?: boolean;
  error?: string;
  lastMessageAt?: string | null;
}) {
  const comingSoon = 'comingSoon' in provider;
  const needsDelivery = Boolean(
    setup?.enabled &&
    (setup.webhookStatus === 'registration_pending' ||
      (setup.mode === 'webhook' && setup.webhookStatus !== 'registered')),
  );
  const needsPairing = Boolean(
    setup?.enabled &&
    (provider.needsPairing(setup) ||
      (setup.mode === 'linked' && setup.connectionState !== 'connected')),
  );
  const retrying =
    setup?.mode === 'linked' &&
    (setup.connectionState === 'connecting' || setup.connectionState === 'disconnected');
  const status: keyof typeof channelStatus | null = connected
    ? retrying
      ? 'connecting'
      : setup?.connectionState === 'awaiting_scan'
        ? 'needs-setup'
        : available === false
          ? 'connection-failed'
          : needsDelivery || needsPairing || !configured
            ? 'needs-setup'
            : null
    : comingSoon
      ? 'coming-soon'
      : null;
  const reconnect = setup?.enabled ? (
    <Button
      variant="outline"
      size="sm"
      aria-label={`Reconnect ${provider.name}`}
      disabled={busy}
      onClick={onReconnect}
    >
      Reconnect
    </Button>
  ) : null;
  return (
    <IntegrationCard
      id={`channel-${provider.id}`}
      className="channel-option"
      name={provider.name}
      logo={<img src={`/logos/${provider.id}.svg`} alt="" width={24} height={24} />}
      description={provider.description}
      detail={
        [
          setup?.managed ? 'Managed by your server.' : '',
          error ||
            (connected && !needsDelivery && !needsPairing && lastMessageAt !== undefined
              ? lastMessageAt
                ? `Last message from you: ${formatDateTime(lastMessageAt)}.`
                : 'No message from you yet.'
              : ''),
        ]
          .filter(Boolean)
          .join(' ') || undefined
      }
      badge={
        status && (
          <span className="channel-chip" data-status={status}>
            {channelStatus[status]}
          </span>
        )
      }
      actions={
        setup?.managed ? (
          reconnect
        ) : connected ? (
          <div className="channel-account-actions">
            {reconnect}
            {provider.finishSetup === 'panel' && (needsDelivery || needsPairing) ? (
              <Button variant="outline" size="sm" disabled={busy} onClick={onPair}>
                {needsDelivery ? 'Retry connection' : 'Finish setup'}
                <ArrowRight size={16} />
              </Button>
            ) : needsDelivery ? (
              <Dialog>
                <DialogTrigger render={<Button variant="outline" size="sm" disabled={busy} />}>
                  Finish setup
                  <ArrowRight size={16} />
                </DialogTrigger>
                <DialogContent>
                  <DialogTitle>Finish {provider.name} setup</DialogTitle>
                  <DialogDescription>
                    {setup?.webhookStatus === 'registration_pending'
                      ? 'Restart Nod to retry the saved setup.'
                      : 'Finish the callback in Meta and subscribe to messages.'}
                  </DialogDescription>
                  {setup?.webhookUrl && (
                    <div className="channel-delivery-address">
                      <span>Callback URL</span>
                      <code>{setup.webhookUrl}</code>
                    </div>
                  )}
                  {setup?.webhookStatus !== 'registration_pending' && (
                    <p>Use the verification token you saved when connecting this channel.</p>
                  )}
                </DialogContent>
              </Dialog>
            ) : null}
            <Button
              variant="ghost"
              size="icon"
              data-manage-channel={provider.id}
              title={`Manage ${provider.name}`}
              aria-label={`Manage ${provider.name}`}
              disabled={busy}
              onClick={onConnect}
            >
              <Settings size={16} aria-hidden="true" />
            </Button>
          </div>
        ) : (
          !comingSoon && (
            <Button
              variant="outline"
              size="sm"
              className="channel-connect"
              aria-label={`Connect ${provider.name}`}
              data-connect-channel={provider.id}
              disabled={busy}
              onClick={onConnect}
            >
              Connect
            </Button>
          )
        )
      }
    />
  );
}

export function Channels() {
  const [editing, setEditing] = useState<ChannelProvider | null>(null);
  const {
    data,
    settings,
    error,
    setError,
    loadError,
    loading,
    busy,
    pairingUrl,
    setPairingUrl,
    load,
    save,
    pairingLink,
    remove,
    reconnect,
  } = useChannelSettings({ watching: editing });
  const [updating, setUpdating] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [removing, setRemoving] = useState<ChannelProvider | null>(null);
  const [removeError, setRemoveError] = useState('');
  const page = useRef<HTMLDivElement>(null);
  const removeTrigger = useRef<HTMLButtonElement | null>(null);
  const setupTrigger = useRef<HTMLButtonElement | null>(null);
  const manageTitle = useRef<HTMLHeadingElement>(null);
  const returnToDisconnect = useRef(false);
  const removeProvider = useRef<ChannelProvider | null>(null);
  const channels = providers.map((provider) => {
    const setup = settings?.channels.find((item) => item.provider === provider.id);
    const live = data?.channels.find((item) => item.provider === provider.id);
    const configured = Boolean(
      data?.channels.some((item) => item.provider === provider.id && item.status === 'configured'),
    );
    return {
      provider,
      setup,
      configured,
      connected: Boolean(setup?.enabled || configured),
      available: live?.available,
      error: live?.error,
      lastMessageAt: live?.lastMessageAt,
    };
  });
  const connected = channels.filter((channel) => channel.connected);
  const available = channels.filter(
    (channel) =>
      !channel.connected && (settings?.offered ?? channelProviders).includes(channel.provider.id),
  );
  function close() {
    returnToDisconnect.current = false;
    setEditing(null);
    setUpdating(false);
    setError('');
    setPairingUrl(null);
  }
  useEffect(() => {
    if (!settings?.ready) return;
    const openRequested = () => {
      const url = new URL(window.location.href);
      if (!url.searchParams.has('connect')) return;
      const requested = providers.find(({ id }) => id === url.searchParams.get('connect'))?.id;
      url.searchParams.delete('connect');
      window.history.replaceState(
        window.history.state,
        '',
        `${url.pathname}${url.search}${url.hash}`,
      );
      if (requested) open(requested);
    };
    openRequested();
    window.addEventListener('popstate', openRequested);
    return () => window.removeEventListener('popstate', openRequested);
  }, [settings?.ready]);
  function open(provider: ChannelProvider) {
    setupTrigger.current =
      document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    setUpdating(false);
    setError('');
    setEditing(provider);
  }
  async function finish(provider: ChannelProvider) {
    const { prepare } = channelInfo[provider];
    if (!prepare) {
      open(provider);
      return;
    }
    if (busy || resuming) return;
    setupTrigger.current =
      document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    setError('');
    setEditing(provider);
    setResuming(true);
    try {
      await prepare({ load, pairingLink: () => pairingLink(provider) });
    } finally {
      setResuming(false);
    }
  }
  async function disconnect() {
    const provider = removing;
    if (!provider || busy) return;
    setRemoveError('');
    const failure = await remove(provider);
    if (failure === '') {
      setRemoving(null);
      close();
    } else if (failure) setRemoveError(failure);
  }
  function confirmDisconnect(provider: ChannelProvider) {
    removeTrigger.current =
      document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    removeProvider.current = provider;
    returnToDisconnect.current = true;
    setRemoveError('');
    setRemoving(provider);
  }
  const selected = channels.find((channel) => channel.provider.id === editing);
  const managing = Boolean(
    editing &&
    selected?.setup?.enabled &&
    !updating &&
    channelInfo[editing].connected(selected.setup),
  );
  const panel = editing ? channelPanels[editing] : null;
  const panelProps: ChannelPanelProps | null =
    editing && selected
      ? {
          setup: selected.setup,
          lastMessageAt: selected.lastMessageAt,
          ready: Boolean(settings?.ready),
          busy: busy || resuming,
          loading,
          error,
          loadError,
          pairingUrl,
          updating,
          save: (body) => save(editing, body),
          pairingLink: () => pairingLink(editing),
          load,
          update: () => setUpdating(true),
          close,
          disconnect: () => confirmDisconnect(editing),
        }
      : null;
  const removingName = channelInfo[removing ?? removeProvider.current ?? channelProviders[0]].name;
  function cards(items: typeof channels) {
    return (
      <div className="channel-options">
        {items.map((channel) => (
          <ChannelCard
            key={channel.provider.id}
            {...channel}
            busy={busy || resuming || (!settings?.ready && !channel.setup?.managed)}
            onConnect={() => open(channel.provider.id)}
            onPair={() => void finish(channel.provider.id)}
            onReconnect={async () => {
              if (
                (await reconnect(channel.provider.id)) &&
                channel.provider.reopenAfterReconnect(channel.setup)
              )
                open(channel.provider.id);
            }}
          />
        ))}
      </div>
    );
  }
  return (
    <div className="content-page secondary-page channels-page" ref={page}>
      <header className="page-heading secondary-heading">
        <p className="channel-runtime-note">
          Nod must be running to receive messages. If Nod runs on this computer, keep the computer
          awake.
        </p>
      </header>
      {(error || loadError) && !editing && <Notice>{error || loadError}</Notice>}
      {loadError && !editing && (
        <Button variant="outline" size="sm" disabled={loading || busy} onClick={() => void load()}>
          {loading ? 'Retrying…' : 'Retry loading'}
        </Button>
      )}
      {data?.error && !data.channels.some((channel) => channel.error === data.error) && (
        <Notice>{data.error}</Notice>
      )}
      {settings && !settings.ready && (
        <Notice>The secure key store needs local setup before you can save a channel.</Notice>
      )}
      {!data || !settings ? (
        loading ? (
          <Loading label="Checking channels…" />
        ) : null
      ) : (
        <>
          {connected.length > 0 && (
            <section className="channels-group" aria-labelledby="channels-connected">
              <h2 id="channels-connected">Your channels</h2>
              {cards(connected)}
            </section>
          )}
          {available.length > 0 && (
            <section className="channels-group" aria-labelledby="channels-available">
              <h2 id="channels-available">{connected.length ? 'More' : 'Available'}</h2>
              {cards(available)}
            </section>
          )}
        </>
      )}
      <AlertDialog
        open={Boolean(removing)}
        onOpenChange={(value) => {
          if (!value && !busy) setRemoving(null);
        }}
        onOpenChangeComplete={(open) => {
          if (open || editing) return;
          const trigger = removeTrigger.current;
          if (trigger?.isConnected) trigger.focus({ preventScroll: true });
          else
            (
              document.querySelector<HTMLButtonElement>('[data-channel-disconnect]') ??
              page.current?.querySelector<HTMLButtonElement>(
                `[data-connect-channel="${removeProvider.current}"]`,
              ) ??
              document.querySelector<HTMLElement>('#workspace')
            )?.focus({ preventScroll: true });
        }}
      >
        <DialogContent
          className="channel-remove-dialog"
          aria-busy={busy}
          initialFocus={() => document.querySelector<HTMLButtonElement>('[data-keep-channel]')}
          finalFocus={false}
        >
          <DialogTitle>Disconnect {removingName}?</DialogTitle>
          <DialogDescription>
            Nod will stop receiving messages here. You can connect again later.
          </DialogDescription>
          {removeError && <Notice>{removeError}</Notice>}
          <div className="channel-remove-actions">
            <Button
              data-keep-channel
              variant="outline"
              disabled={busy}
              onClick={() => setRemoving(null)}
            >
              Keep connected
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void disconnect()}>
              {busy ? 'Disconnecting…' : 'Disconnect'}
            </Button>
          </div>
        </DialogContent>
      </AlertDialog>
      <Dialog
        open={Boolean(editing) && !removing}
        onOpenChange={(value) => {
          if (!value && !busy && !resuming) close();
        }}
        onOpenChangeComplete={(open) => {
          if (open || removing) return;
          const trigger = setupTrigger.current;
          if (trigger?.isConnected) trigger.focus({ preventScroll: true });
          else
            (
              page.current?.querySelector<HTMLElement>(
                '[data-manage-channel], [data-connect-channel]',
              ) ?? document.querySelector<HTMLElement>('#workspace')
            )?.focus({ preventScroll: true });
        }}
      >
        <DialogContent
          className={
            managing ? 'channel-wizard app-manage-dialog channel-manage-dialog' : 'channel-wizard'
          }
          initialFocus={() => {
            const back = returnToDisconnect.current;
            returnToDisconnect.current = false;
            const disconnect = back
              ? document.querySelector<HTMLButtonElement>('[data-channel-disconnect]')
              : null;
            return disconnect ?? (managing ? manageTitle.current : true);
          }}
          finalFocus={false}
        >
          {managing ? (
            <>
              <div className="dialog-heading app-manage-heading">
                <img src={`/logos/${editing}.svg`} alt="" width={28} height={28} />
                <DialogTitle ref={manageTitle} tabIndex={-1}>
                  {selected?.provider.name}
                </DialogTitle>
              </div>
              <div className="compact-account" data-analytics-private>
                <span className="app-account-avatar" aria-hidden="true">
                  {editing && channelInfo[editing].avatar === 'bot' ? (
                    <Bot size={18} />
                  ) : (
                    <UserRound size={18} />
                  )}
                </span>
                <div className="compact-account-details">
                  <span className="compact-account-name">
                    {selected?.setup?.accountName ||
                      selected?.setup?.accountHandle ||
                      'Your account'}
                  </span>
                  {selected?.setup?.accountName && selected.setup.accountHandle && (
                    <span className="compact-account-email">{selected.setup.accountHandle}</span>
                  )}
                  <span className="app-account-status">
                    <CircleCheck size={12} aria-hidden="true" />
                    Connected
                  </span>
                </div>
                <div className="app-account-actions">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="account-disconnect"
                    data-channel-disconnect
                    aria-label={`Disconnect ${selected?.provider.name}`}
                    title={`Disconnect ${selected?.provider.name}`}
                    disabled={busy}
                    onClick={() => confirmDisconnect(editing!)}
                  >
                    <Unlink size={16} aria-hidden="true" />
                  </Button>
                </div>
              </div>
              {panel && panelProps && <panel.Manage {...panelProps} />}
            </>
          ) : panel && panelProps ? (
            <panel.Setup {...panelProps} />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
