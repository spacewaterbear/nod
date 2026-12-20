import { splitMessage } from '@chat-adapter/whatsapp';
import { z } from 'zod';
import type { MessagingChannel, MessagingTransport } from '../../ports/messaging.ts';
import { whatsappText } from '../chat-sdk/format.ts';
import { SimplexError, type SimplexClient, type SimplexEvent } from './client.ts';

export type SimplexDrop = { reason: 'other_contact' | 'group' | 'attachment' | 'unsupported' };

const removedError = 'The SimpleX contact was removed. Pair again from Channels.';
const seenLimit = 1000;
const id = z.number().int().nonnegative();
const chatItem = z.looseObject({
  chatDir: z.looseObject({ type: z.string() }),
  meta: z.looseObject({
    itemId: id,
    itemTs: z.string(),
    itemStatus: z.looseObject({ type: z.string() }).optional(),
  }),
  content: z.looseObject({
    type: z.string(),
    msgContent: z.looseObject({ type: z.string(), text: z.string().optional() }).optional(),
  }),
  quotedItem: z.looseObject({ itemId: id.optional() }).optional(),
  file: z.unknown().optional(),
});
const chatInfo = z.looseObject({
  type: z.string(),
  contact: z.looseObject({ contactId: id, contactStatus: z.string().optional() }).optional(),
});
const newChatItems = z.looseObject({
  chatItems: z.array(z.looseObject({ chatInfo, chatItem })),
});
const contactEvent = z.looseObject({
  contact: z.looseObject({
    contactId: id,
    localDisplayName: z.string().optional(),
    profile: z.looseObject({ displayName: z.string().optional() }).optional(),
    activeConn: z.looseObject({ agentConnId: z.string().min(1) }).optional(),
  }),
});
const reactionEvent = z.looseObject({
  added: z.boolean(),
  reaction: z.looseObject({
    chatInfo: z.looseObject({ contact: z.looseObject({ contactId: id }).optional() }),
    chatReaction: z.looseObject({
      chatDir: z.looseObject({ type: z.string() }),
      chatItem: z.looseObject({ meta: z.looseObject({ itemId: id }) }),
      reaction: z.looseObject({ type: z.literal('emoji'), emoji: z.string() }),
    }),
  }),
});
const userResponse = z.looseObject({ user: z.looseObject({ userId: id }) });
const chatResponse = z.looseObject({
  chat: z.looseObject({ chatInfo, chatItems: z.array(chatItem) }),
});
const sentResponse = z.looseObject({
  chatItems: z.array(
    z.looseObject({ chatItem: z.looseObject({ meta: z.looseObject({ itemId: id }) }) }),
  ),
});
const textTypes = new Set(['text', 'link']);
const fileTypes = new Set(['file', 'image', 'video', 'voice']);

type Classified =
  | { kind: 'ignore' }
  | { kind: 'drop'; reason: SimplexDrop['reason'] }
  | {
      kind: 'text';
      contactId: string;
      itemId: number;
      text: string;
      quoted?: number;
      sentAt: Date;
    };

function classify(
  chat: z.infer<typeof chatInfo>,
  item: z.infer<typeof chatItem>,
  owner: string | undefined,
): Classified {
  if (item.chatDir.type !== 'directRcv' && item.chatDir.type !== 'groupRcv')
    return { kind: 'ignore' };
  if (item.content.type !== 'rcvMsgContent') return { kind: 'ignore' };
  if (chat.type !== 'direct') return { kind: 'drop', reason: 'group' };
  const contactId = String(chat.contact?.contactId);
  if (!owner || contactId !== owner) return { kind: 'drop', reason: 'other_contact' };
  const message = item.content.msgContent;
  if (item.file !== undefined || (message && fileTypes.has(message.type)))
    return { kind: 'drop', reason: 'attachment' };
  if (!message || !textTypes.has(message.type) || message.text === undefined)
    return { kind: 'drop', reason: 'unsupported' };
  return {
    kind: 'text',
    contactId,
    itemId: item.meta.itemId,
    text: message.text,
    quoted: item.quotedItem?.itemId,
    sentAt: new Date(item.meta.itemTs),
  };
}

export function createSimplexTransport(options: {
  client: SimplexClient;
  owner?: string;
  onDrop(drop: SimplexDrop): void;
}): MessagingTransport {
  const { client } = options;
  let owner = options.owner ? { id: options.owner, removed: false } : undefined;
  let userId: string | undefined;
  let inputListener: (() => void) | undefined;
  let syncing: Promise<void> | undefined;
  const pairings: { contactId: string; name: string; code: string; at: Date }[] = [];
  const messages: Extract<Classified, { kind: 'text' }>[] = [];
  const reactions: { contactId: string; itemId: number; emoji: string | null }[] = [];
  const seen = new Set<string>();

  const activeOwner = () => (owner && !owner.removed ? owner.id : undefined);
  function remember(itemId: number) {
    const key = String(itemId);
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > seenLimit) seen.delete(seen.values().next().value!);
    return true;
  }
  function take(chat: z.infer<typeof chatInfo>, item: z.infer<typeof chatItem>) {
    const classified = classify(chat, item, activeOwner());
    if (classified.kind === 'drop') options.onDrop({ reason: classified.reason });
    else if (classified.kind === 'text' && remember(classified.itemId)) messages.push(classified);
  }
  function handle(event: SimplexEvent) {
    switch (event.type) {
      case 'newChatItems': {
        const parsed = newChatItems.safeParse(event);
        if (parsed.success)
          for (const { chatInfo: chat, chatItem: item } of parsed.data.chatItems) take(chat, item);
        break;
      }
      case 'contactConnected': {
        const contact = contactEvent.safeParse(event).data?.contact;
        if (contact?.activeConn)
          pairings.push({
            contactId: String(contact.contactId),
            name:
              (contact.profile?.displayName || contact.localDisplayName || '').slice(0, 200) ||
              'your SimpleX account',
            code: contact.activeConn.agentConnId,
            at: new Date(),
          });
        break;
      }
      case 'contactDeletedByContact': {
        const contact = contactEvent.safeParse(event).data?.contact;
        if (owner && contact && String(contact.contactId) === owner.id)
          owner = { id: owner.id, removed: true };
        break;
      }
      case 'chatItemReaction': {
        const parsed = reactionEvent.safeParse(event);
        const current = activeOwner();
        const reaction = parsed.data?.reaction;
        if (
          parsed.success &&
          reaction &&
          current &&
          reaction.chatReaction.chatDir.type === 'directRcv' &&
          String(reaction.chatInfo.contact?.contactId) === current
        )
          reactions.push({
            contactId: current,
            itemId: reaction.chatReaction.chatItem.meta.itemId,
            emoji: parsed.data.added ? reaction.chatReaction.reaction.emoji : null,
          });
        break;
      }
      default:
        return;
    }
    inputListener?.();
  }
  async function synchronize() {
    if (!client.connected) return;
    userId = String(userResponse.parse(await client.request('/user')).user.userId);
    const current = activeOwner();
    if (current) {
      const { chat } = chatResponse.parse(await client.request(`/_get chat @${current} count=50`));
      if (chat.chatInfo.contact?.contactStatus === 'deleted')
        owner = { id: current, removed: true };
      else
        for (const item of chat.chatItems)
          if (item.meta.itemStatus?.type === 'rcvNew') take(chat.chatInfo, item);
    }
    if (messages.length) inputListener?.();
  }
  function sync() {
    syncing ??= synchronize().finally(() => {
      syncing = undefined;
    });
    return syncing;
  }
  function target(input: { channelId: string; accountId: string; threadId: string }) {
    if (owner?.removed) throw new Error(removedError);
    if (
      input.channelId !== 'simplex' ||
      !owner ||
      !userId ||
      input.accountId !== userId ||
      input.threadId !== owner.id
    )
      throw new Error('The SimpleX target is unavailable.');
    return owner.id;
  }
  async function send(contact: string, text: string, quotedItemId?: number) {
    let reply: SimplexEvent;
    try {
      reply = await client.request(
        `/_send @${contact} json ${JSON.stringify([
          {
            msgContent: { type: 'text', text },
            ...(quotedItemId !== undefined ? { quotedItemId } : {}),
          },
        ])}`,
      );
    } catch (error) {
      if (error instanceof SimplexError && error.types.includes('contactNotReady')) {
        owner = { id: contact, removed: true };
        throw new Error(removedError);
      }
      throw error;
    }
    return sentResponse
      .parse(reply)
      .chatItems.map(({ chatItem: item }) => String(item.meta.itemId));
  }

  const unsubscribe = client.subscribe(handle);
  const stopStatus = client.onStatus(() => {
    if (client.connected) void sync().catch(() => {});
  });
  void sync().catch(() => {});

  return {
    get channels(): MessagingChannel[] {
      const current = activeOwner();
      return [
        {
          id: 'simplex',
          status: 'configured',
          missing: [],
          accountId: userId,
          allowedSenderIds: current ? [current] : [],
          supportsAttachments: false,
          available: client.connected && Boolean(userId),
          error: owner?.removed ? removedError : client.error,
        },
      ];
    },
    onInput(listener) {
      inputListener = listener;
    },
    link(request) {
      if (request.channelId !== 'simplex') return;
      owner = { id: request.senderId, removed: false };
      void sync().catch(() => {});
    },
    async poll(accept, pair, react) {
      if (!userId || syncing) await sync();
      const accountId = userId;
      if (!accountId) return;
      while (pairings.length) {
        const { contactId, name, code, at } = pairings[0];
        await pair?.({
          channelId: 'simplex',
          accountId,
          senderId: contactId,
          senderName: name,
          messageId: `connected:${contactId}`,
          threadId: contactId,
          code,
          sentAt: at,
        });
        pairings.shift();
      }
      messages.sort((a, b) => a.itemId - b.itemId);
      while (messages.length) {
        const message = messages[0];
        await accept({
          channelId: 'simplex',
          accountId,
          senderId: message.contactId,
          messageId: String(message.itemId),
          threadId: message.contactId,
          text: message.text,
          ...(message.quoted !== undefined ? { replyToMessageId: String(message.quoted) } : {}),
          sentAt: message.sentAt,
        });
        messages.shift();
        await client
          .request(`/_read chat items @${message.contactId} ${message.itemId}`)
          .catch(() => {});
      }
      while (reactions.length) {
        const reaction = reactions[0];
        await react?.({
          channelId: 'simplex',
          accountId,
          senderId: reaction.contactId,
          messageId: String(reaction.itemId),
          reaction: reaction.emoji,
        });
        reactions.shift();
      }
    },
    async receive() {
      return { status: 404, body: { error: 'SimpleX does not use a webhook.' } };
    },
    async post(input) {
      const contact = target(input);
      const quoted = Number(input.replyToMessageId);
      const quotedItemId =
        input.replyToMessageId && Number.isSafeInteger(quoted) ? quoted : undefined;
      const ids: string[] = [];
      const parts = [whatsappText(input.text)];
      if (input.attachments?.length) {
        const notice = await input.attachmentFailure?.(
          input.attachments.map(({ name }) => ({
            name,
            reason: 'SimpleX sends text only for now.',
          })),
        );
        if (notice) parts.push(whatsappText(notice));
      }
      for (const text of parts)
        for (const part of splitMessage(text))
          if (part.trim())
            ids.push(...(await send(contact, part, ids.length ? undefined : quotedItemId)));
      if (!ids.length) throw new Error('SimpleX delivery was not confirmed.');
      return { id: ids[0], ids };
    },
    async react(input) {
      const contact = target(input);
      if (input.reaction === null) return 'unsupported';
      try {
        await client.request(
          `/_reaction @${contact} ${Number(input.messageId)} on ${JSON.stringify({ type: 'emoji', emoji: input.reaction })}`,
        );
        return 'sent';
      } catch {
        return 'unsupported';
      }
    },
    async close() {
      unsubscribe();
      stopStatus();
    },
  };
}
