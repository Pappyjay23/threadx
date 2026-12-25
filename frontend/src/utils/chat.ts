import type { Chat } from "@/types/chat";

/**
 * A chat matches a conversation id when it is keyed by the conversation id
 * itself or, for a direct chat started from a contact before the real
 * conversation exists, by the partner's user id.
 */
export const chatMatchesConversation = (
	chat: Chat | null | undefined,
	conversationId: string | null | undefined,
): boolean =>
	Boolean(
		chat &&
			conversationId &&
			(chat.id === conversationId || chat.partnerId === conversationId),
	);

/**
 * True when the conversation referenced by `conversationId` is currently open
 * in a visible tab. Handles synthetic contact-start chats keyed by the partner
 * user id while the server event carries the real conversation id.
 */
export const isChatOpenForConversation = (
	conversationId: string,
	selectedChat: Chat | null | undefined,
	activeChatId: string | undefined,
	chats: Chat[] = [],
): boolean => {
	if (
		chatMatchesConversation(selectedChat, conversationId) ||
		activeChatId === conversationId
	) {
		return true;
	}

	const targetChat = chats.find((chat) =>
		chatMatchesConversation(chat, conversationId),
	);
	if (!targetChat) return false;

	if (
		chatMatchesConversation(selectedChat, targetChat.id) ||
		activeChatId === targetChat.id
	) {
		return true;
	}

	if (targetChat.type === "direct" && targetChat.partnerId) {
		return Boolean(
			(selectedChat?.type === "direct" &&
				(selectedChat.partnerId === targetChat.partnerId ||
					selectedChat.id === targetChat.partnerId)) ||
				activeChatId === targetChat.partnerId,
		);
	}
	return false;
};

/**
 * Resolves the partner user id for a direct conversation message, used to keep
 * a synthetic contact-start cache (keyed by partner id) in sync with live
 * events keyed by the real conversation id.
 */
export const resolveDirectPartnerId = (
	message: { senderId: string | { _id: string }; receiverId?: string },
	currentUserId: string | undefined,
	chats: Chat[] = [],
	conversationId?: string,
): string | undefined => {
	const senderId =
		typeof message.senderId === "string"
			? message.senderId
			: message.senderId?._id;
	if (conversationId) {
		const targetChat = chats.find((chat) =>
			chatMatchesConversation(chat, conversationId),
		);
		if (targetChat?.partnerId) return targetChat.partnerId;
	}
	if (senderId && senderId !== currentUserId) return senderId;
	return message.receiverId;
};
