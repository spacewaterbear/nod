import { UserRound } from './icons';

export function AllowedAccount({ name, username }: { name: string; username?: string }) {
  return (
    <div className="channel-authorized-account" data-analytics-private>
      <span className="app-account-avatar" aria-hidden="true">
        <UserRound size={18} />
      </span>
      <div className="compact-account-details">
        <span className="channel-identity-label">Allowed account</span>
        <span className="compact-account-name">{name}</span>
        {username && <span className="compact-account-email">@{username.replace(/^@/, '')}</span>}
      </div>
    </div>
  );
}
