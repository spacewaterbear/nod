import { z } from 'zod';
import { ChannelSetupFailure, type ChannelSetupVerifier } from '../../ports/channel-settings.ts';
import { SimplexError, type SimplexClient } from './client.ts';

const userResponse = z.looseObject({
  user: z.looseObject({
    userId: z.number().int().nonnegative(),
    profile: z.looseObject({ displayName: z.string().max(200).optional() }).optional(),
  }),
});
const invitationResponse = z.looseObject({
  connLinkInvitation: z.looseObject({
    connShortLink: z.string().min(1).optional(),
    connFullLink: z.string().min(1),
  }),
  connection: z.looseObject({ pccAgentConnId: z.string().min(1).max(256) }),
});

export function createSimplexSetupVerifier(options: {
  client: SimplexClient;
}): ChannelSetupVerifier {
  const { client } = options;
  async function request<T>(cmd: string, schema: z.ZodType<T>) {
    if (!client.connected)
      throw new ChannelSetupFailure(
        'verification_failed',
        client.error ?? 'The SimpleX service is not connected.',
      );
    try {
      return schema.parse(await client.request(cmd));
    } catch (error) {
      throw new ChannelSetupFailure(
        'verification_failed',
        error instanceof SimplexError
          ? error.message
          : 'The SimpleX service sent an unexpected reply.',
      );
    }
  }
  return {
    async verify(provider, input) {
      if (provider !== 'simplex' || !z.object({}).strict().safeParse(input).success)
        throw new ChannelSetupFailure('invalid_input');
      const { user } = await request('/user', userResponse);
      return {
        environment: { SIMPLEX_ENABLED: 'true' },
        summary: {
          provider: 'simplex',
          enabled: true,
          ...(user.profile?.displayName ? { accountName: user.profile.displayName } : {}),
        },
      };
    },
    async invite(provider) {
      if (provider !== 'simplex') throw new ChannelSetupFailure('pairing_unavailable');
      const { user } = await request('/user', userResponse);
      const invitation = await request(`/_connect ${user.userId}`, invitationResponse);
      return {
        code: invitation.connection.pccAgentConnId,
        link:
          invitation.connLinkInvitation.connShortLink ?? invitation.connLinkInvitation.connFullLink,
      };
    },
  };
}
