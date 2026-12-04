import { QRCodeSVG } from 'qrcode.react';
import { ExternalLink, UserRound } from './icons';
import { Button, DialogDescription, DialogTitle, Notice } from './ui';
import type { ChannelPanel, ChannelPanelProps } from './channel-panel';
import { pairingOpen } from '../lib/channel-info';

function PairingLink({ url, replaces }: { url: string; replaces?: boolean }) {
  return (
    <section className="channel-chat">
      <div className="channel-chat-qr" data-analytics-private>
        <QRCodeSVG
          value={url}
          size={200}
          marginSize={4}
          level="M"
          role="img"
          title="Scan with the SimpleX app"
        />
      </div>
      <p>
        Scan with the SimpleX app. The link works for 15 minutes and only once.
        {replaces ? ' It replaces the current account.' : ''}
      </p>
      <div className="channel-chat-actions">
        <Button
          variant="outline"
          render={<a href={url} target="_blank" rel="noopener noreferrer" data-analytics-private />}
        >
          Open in SimpleX
          <ExternalLink size={16} aria-hidden="true" />
        </Button>
      </div>
    </section>
  );
}

function Setup(props: ChannelPanelProps) {
  const waiting = Boolean(props.setup?.enabled && !props.setup.pairedUser);
  const open = pairingOpen(props.setup);
  return (
    <>
      <DialogTitle className="channel-wizard-title">
        <img src="/logos/simplex.svg" alt="" width={24} height={24} />
        Connect SimpleX
      </DialogTitle>
      <DialogDescription>Nod replies only to the SimpleX account you link here.</DialogDescription>
      {(props.error || props.loadError) && <Notice>{props.error || props.loadError}</Notice>}
      {waiting && open && props.pairingUrl && <PairingLink url={props.pairingUrl} />}
      {waiting && !open && (
        <p>
          The pairing link expired. Select <strong>New link</strong> to get another one.
        </p>
      )}
      <div className="channel-wizard-actions">
        {props.setup?.enabled && (
          <Button variant="ghost" size="sm" disabled={props.busy} onClick={props.disconnect}>
            Disconnect
          </Button>
        )}
        {waiting ? (
          <Button
            variant="outline"
            disabled={props.busy || !props.ready}
            onClick={() => void props.pairingLink()}
          >
            New link
          </Button>
        ) : (
          <Button disabled={props.busy || !props.ready} onClick={() => void props.save({})}>
            {props.busy ? 'Connecting…' : 'Connect SimpleX'}
          </Button>
        )}
      </div>
    </>
  );
}

function Manage(props: ChannelPanelProps) {
  return (
    <>
      <div className="channel-authorized-account" data-analytics-private>
        <span className="app-account-avatar" aria-hidden="true">
          <UserRound size={18} />
        </span>
        <div className="compact-account-details">
          <span className="channel-identity-label">Allowed account</span>
          <span className="compact-account-name">
            {props.setup?.pairedUser || 'Your SimpleX account'}
          </span>
        </div>
      </div>
      {props.pairingUrl && pairingOpen(props.setup) ? (
        <PairingLink url={props.pairingUrl} replaces />
      ) : (
        <Button
          variant="ghost"
          size="sm"
          disabled={props.busy}
          onClick={() => void props.pairingLink()}
        >
          Link another account
        </Button>
      )}
    </>
  );
}

export const simplexPanel: ChannelPanel = { Setup, Manage };
