import { useEffect, useId, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Collapsible } from '@base-ui/react/collapsible';
import { ExternalLink, UserRound } from './icons';
import { TelegramLink, TelegramSetup } from './telegram-setup';
import { Button, DialogDescription, DialogTitle } from './ui';
import type { ChannelPanel, ChannelPanelProps } from './channel-panel';
import { telegramState } from '../lib/channel-info';
import { telegramBotUrl } from '../lib/secondary-pages';

function TelegramChat({ url }: { url: string }) {
  const id = useId();
  return (
    <Collapsible.Root className="channel-chat" render={<section aria-labelledby={`${id}-title`} />}>
      <h3 id={`${id}-title`}>Chat from Telegram</h3>
      <div className="channel-chat-actions">
        <Button render={<a href={url} target="_blank" rel="noopener noreferrer" />}>
          Open on this computer
          <ExternalLink size={16} aria-hidden="true" />
        </Button>
        <Collapsible.Trigger render={<Button variant="outline" />}>
          Scan on phone
        </Collapsible.Trigger>
      </div>
      <Collapsible.Panel className="channel-chat-phone">
        <div className="channel-chat-qr" data-analytics-private>
          <QRCodeSVG
            value={url}
            size={160}
            marginSize={4}
            level="M"
            role="img"
            title="Open your Telegram bot on your phone"
          />
        </div>
        <p>Scan with your phone camera to open this bot in Telegram.</p>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

function useTelegramFocus({ setup, pairingUrl }: ChannelPanelProps) {
  const stage = [
    setup?.enabled,
    setup?.webhookStatus,
    setup?.allowedUserId,
    telegramState(setup).waiting,
    pairingUrl,
  ].join(':');
  useEffect(() => {
    document
      .querySelector<HTMLElement>('[role="dialog"] [data-telegram-primary]')
      ?.focus({ preventScroll: true });
  }, [stage]);
}

function Setup(props: ChannelPanelProps) {
  useTelegramFocus(props);
  const [fields, setFields] = useState<Record<string, string>>({});
  const status = telegramState(props.setup);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (props.busy || !props.ready) return;
    const result = await props.save({
      botToken: fields.botToken?.trim(),
      webhookUrl: fields.webhookUrl?.trim() || undefined,
    });
    if (result.ok && telegramState(result.channel).paired) props.close();
    else if (result.ok || result.channel?.enabled) setFields({});
  }
  async function newLink() {
    if (props.busy || !props.ready) return;
    if (!(await props.pairingLink())) return;
    setFields({});
  }
  return (
    <>
      <DialogTitle className="channel-wizard-title">
        <img src="/logos/telegram.svg" alt="" width={24} height={24} />
        {status.paired ? 'Telegram' : 'Connect Telegram'}
      </DialogTitle>
      <DialogDescription>
        Nod replies only in your private chat with the bot, not in groups.
      </DialogDescription>
      <TelegramSetup
        setup={props.setup}
        pairingUrl={props.pairingUrl}
        fields={fields}
        busy={props.busy}
        error={props.error || props.loadError}
        unavailable={!props.ready}
        onField={(name, value) => setFields((current) => ({ ...current, [name]: value }))}
        onVerify={(event) => void submit(event)}
        onNewLink={() => void newLink()}
      />
      <div className="channel-wizard-actions">
        {props.setup?.enabled && (
          <Button variant="ghost" size="sm" disabled={props.busy} onClick={props.disconnect}>
            Disconnect
          </Button>
        )}
        {props.loadError && (
          <Button
            variant="outline"
            size="sm"
            disabled={props.loading || props.busy}
            onClick={() => void props.load()}
          >
            {props.loading ? 'Retrying…' : 'Retry loading'}
          </Button>
        )}
      </div>
    </>
  );
}

function Manage(props: ChannelPanelProps) {
  useTelegramFocus(props);
  const status = telegramState(props.setup);
  const url = telegramBotUrl(props.setup?.accountHandle);
  return (
    <>
      <div className="channel-authorized-account" data-analytics-private>
        <span className="app-account-avatar" aria-hidden="true">
          <UserRound size={18} />
        </span>
        <div className="compact-account-details">
          <span className="channel-identity-label">Allowed account</span>
          <span className="compact-account-name">
            {props.setup?.pairedUser || 'Your Telegram account'}
          </span>
          {props.setup?.pairedUsername && (
            <span className="compact-account-email">
              @{props.setup.pairedUsername.replace(/^@/, '')}
            </span>
          )}
        </div>
      </div>
      {!props.setup?.managed &&
        (status.waiting && props.pairingUrl ? (
          <TelegramLink url={props.pairingUrl} title="Scan to link another Telegram account">
            Open the bot from the account you want to use and press <strong>Start</strong>. It
            replaces the current account. The code works for 15 minutes.
          </TelegramLink>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            disabled={props.busy}
            onClick={() => void props.pairingLink()}
          >
            Link another account
          </Button>
        ))}
      {url ? <TelegramChat key={url} url={url} /> : null}
    </>
  );
}

export const telegramPanel: ChannelPanel = { Setup, Manage };
