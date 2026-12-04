import { splitMessage } from '@chat-adapter/whatsapp';
import { z } from 'zod';
import type {
  ChannelPairingRequest,
  InboundMessage,
  InboundReaction,
  MessagingChannel,
  MessagingTransport,
} from '../../ports/messaging.ts';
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
const newChatItems = z.looseObject({
  chatItems: z.array(
    z.looseObject({
      chatInfo: z.looseObject({
        type: z.string(),
        contact: z.looseObject({ contactId: id }).optional(),
      }),
      chatItem,
    }),
  ),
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
  chat: z.looseObject({
    chatInfo: z
      .looseObject({
        contact: z.looseObject({ contactStatus: z.string().optional() }).optional(),
      })
      .optional(),
    chatItems: z.array(chatItem),
  }),
});
const sentResponse = z.looseObject({
  chatItems: z.array(
    z.looseObject({ chatItem: z.looseObject({ meta: z.looseObject({ itemId: id }) }) }),
  ),
});
const textTypes = new Set(['text', 'link']);
const fileTypes = new Set(['file', 'image', 'video', 'voice']);

export function createSimplexTransport(options: {
  client: SimplexClient;
  owner?: string;
  onDrop(drop: SimplexDrop): void;
}): MessagingTransport {
  const { client } = options;
  let owner = options.owner;
  let removed = false;
  let userId: string | undefined;
  let inputListener: (() => void) | undefined;
  let syncing: Promise<void> | undefined;
  const pairings: ChannelPairingRequest[] = [];
  const messages: InboundMessage[] = [];
  const reactions: InboundReaction[] = [];
  const seen = new Set<string>();
  const channel: MessagingChannel = {
    id: 'simplex',
    status: 'configured',
    missing: [],
    allowedSenderIds: owner ? [owner] : [],
    supportsAttachments: false,
    available: false,
  };

  function refresh() {
    channel.accountId = userId;
    channel.allowedSenderIds = owner && !removed ? [owner] : [];
    channel.available = client.connected && Boolean(userId);
    channel.error = removed ? removedError : client.error;
  }
  function wake() {
    inputListener?.();
  }
  function remember(itemId: string) {
    if (seen.has(itemId)) return false;
    seen.add(itemId);
    if (seen.size > seenLimit) seen.delete(seen.values().next().value!);
    return true;
  }
  function inbound(item: z.infer<typeof chatItem>) {
    const message = item.content.msgContent;
    if (item.file !== undefined || (message && fileTypes.has(message.type)))
      return options.onDrop({ reason: 'attachment' });
    if (!message || !textTypes.has(message.type) || message.text === undefined)
      return options.onDrop({ reason: 'unsupported' });
    const messageId = String(item.meta.itemId);
    if (!owner || !remember(messageId)) return;
    messages.push({
      channelId: 'simplex',
      accountId: userId ?? '',
      senderId: owner,
      messageId,
      threadId: owner,
      text: message.text,
      ...(item.quotedItem?.itemId !== undefined
        ? { replyToMessageId: String(item.quotedItem.itemId) }
        : {}),
      sentAt: new Date(item.meta.itemTs),
    });
  }
  function received(item: z.infer<typeof chatItem>, chat: { type: string; contactId?: number }) {
    if (item.chatDir.type !== 'directRcv' && item.chatDir.type !== 'groupRcv') return;
    if (item.content.type !== 'rcvMsgContent') return;
    if (chat.type !== 'direct') return options.onDrop({ reason: 'group' });
    if (!owner || removed || String(chat.contactId) !== owner)
      return options.onDrop({ reason: 'other_contact' });
    inbound(item);
  }
  function handle(event: SimplexEvent) {
    if (event.type === 'newChatItems') {
      const parsed = newChatItems.safeParse(event);
      if (!parsed.success) return;
      for (const { chatInfo, chatItem: item } of parsed.data.chatItems)
        received(item, { type: chatInfo.type, contactId: chatInfo.contact?.contactId });
    } else if (event.type === 'contactConnected') {
      const parsed = contactEvent.safeParse(event);
      const contact = parsed.data?.contact;
      if (!contact?.activeConn) return;
      const contactId = String(contact.contactId);
      pairings.push({
        channelId: 'simplex',
        accountId: userId ?? '',
        senderId: contactId,
        senderName:
          (contact.profile?.displayName || contact.localDisplayName || '').slice(0, 200) ||
          'your SimpleX account',
        messageId: `connected:${contactId}`,
        threadId: contactId,
        code: contact.activeConn.agentConnId,
        sentAt: new Date(),
      });
    } else if (event.type === 'contactDeletedByContact') {
      const parsed = contactEvent.safeParse(event);
      if (parsed.success && owner && String(parsed.data.contact.contactId) === owner)
        removed = true;
    } else if (event.type === 'chatItemReaction') {
      const parsed = reactionEvent.safeParse(event);
      const reaction = parsed.data?.reaction;
      if (
        !parsed.success ||
        !reaction ||
        reaction.chatReaction.chatDir.type !== 'directRcv' ||
        !owner ||
        String(reaction.chatInfo.contact?.contactId) !== owner
      )
        return;
      reactions.push({
        channelId: 'simplex',
        accountId: userId ?? '',
        senderId: owner,
        messageId: String(reaction.chatReaction.chatItem.meta.itemId),
        reaction: parsed.data.added ? reaction.chatReaction.reaction.emoji : null,
      });
    } else return;
    refresh();
    wake();
  }
  async function synchronize() {
    if (!client.connected) return;
    const user = userResponse.parse(await client.request('/user'));
    userId = String(user.user.userId);
    for (const message of messages) message.accountId = userId;
    for (const pairing of pairings) pairing.accountId = userId;
    for (const reaction of reactions) reaction.accountId = userId;
    if (owner && !removed) {
      const chat = chatResponse.parse(await client.request(`/_get chat @${owner} count=50`));
      if (chat.chat.chatInfo?.contact?.contactStatus === 'deleted') removed = true;
      else
        for (const item of [...chat.chat.chatItems].sort((a, b) => a.meta.itemId - b.meta.itemId))
          if (item.meta.itemStatus?.type === 'rcvNew')
            received(item, { type: 'direct', contactId: Number(owner) });
    }
    refresh();
    if (messages.length) wake();
  }
  function sync() {
    syncing ??= synchronize().finally(() => {
      syncing = undefined;
    });
    return syncing;
  }
  function target(input: { channelId: string; accountId: string; threadId: string }) {
    if (removed) throw new Error(removedError);
    if (
      input.channelId !== 'simplex' ||
      !owner ||
      !userId ||
      input.accountId !== userId ||
      input.threadId !== owner
    )
      throw new Error('The SimpleX target is unavailable.');
    return owner;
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
      if (error instanceof SimplexError && error.detail?.split('/').includes('contactNotReady')) {
        removed = true;
        refresh();
        throw new Error(removedError);
      }
      throw error;
    }
    const response = sentResponse.parse(reply);
    return response.chatItems.map(({ chatItem: item }) => String(item.meta.itemId));
  }

  const unsubscribe = client.subscribe(handle);
  const stopStatus = client.onStatus(() => {
    refresh();
    if (client.connected) void sync().catch(() => {});
  });
  void sync().catch(() => {});

  return {
    get channels() {
      refresh();
      return [channel];
    },
    onInput(listener) {
      inputListener = listener;
    },
    link(request) {
      if (request.channelId !== 'simplex') return;
      owner = request.senderId;
      removed = false;
      refresh();
    },
    async poll(accept, pair, react) {
      if (!userId || syncing) await sync();
      if (!userId) return;
      while (pairings.length) {
        await pair?.(pairings[0]);
        pairings.shift();
      }
      messages.sort((a, b) => Number(a.messageId) - Number(b.messageId));
      while (messages.length) {
        const message = messages[0];
        await accept(message);
        messages.shift();
        await client
          .request(`/_read chat items @${message.threadId} ${message.messageId}`)
          .catch(() => {});
      }
      while (reactions.length) {
        await react?.(reactions[0]);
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
