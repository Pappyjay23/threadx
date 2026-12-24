import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { InfiniteData } from "@tanstack/react-query";
import { chatKeys, type MessagesPage } from "@/hooks/useChatQueries";
import { useAuthStore } from "@/store/useAuthStore";
import useChatStore from "@/store/useChatStore";
import type { Chat, Message } from "@/types/chat";

type MessagesData = InfiniteData<MessagesPage, string | undefined>;

const playNotificationSound = () => {
	if (!useChatStore.getState().isSoundEnabled) return;
	const sound = new Audio("/sounds/notification.mp3");
	sound.currentTime = 0;
	sound.play().catch(() => {});
};

const sameConversation = (chat: Chat, conversationId: string) =>
	chat.id === conversationId || chat.partnerId === conversationId;

/**
 * Bridges Socket.IO events into the TanStack Query caches (and the tiny UI
 * store). Mounted once inside the authenticated dashboard.
 */
export const useRealtimeChat = () => {
	const socket = useAuthStore((state) => state.socket);
	const queryClient = useQueryClient();

	useEffect(() => {
		if (!socket) return;

		const patchChats = (updater: (chats: Chat[]) => Chat[]) => {
			queryClient.setQueryData<Chat[]>(chatKeys.chats, (old) =>
				old ? updater(old) : old,
			);
		};

		/** Appends/reconciles a message in an existing messages cache entry. */
		const applyMessage = (
			cacheKey: string,
			message: Message,
			isOwnMessage: boolean,
		) => {
			queryClient.setQueryData<MessagesData>(
				chatKeys.messages(cacheKey),
				(old) => {
					if (!old) return old;
					const first = old.pages[0];
					if (!first) return old;
					if (first.messages.some((m) => m._id === message._id)) return old;

					// Own echo: swap the optimistic temp entry for the server copy.
					if (
						isOwnMessage &&
						message.tempId &&
						first.messages.some((m) => m._id === message.tempId)
					) {
						return {
							...old,
							pages: [
								{
									...first,
									messages: first.messages.map((m) =>
										m._id === message.tempId ? message : m,
									),
								},
								...old.pages.slice(1),
							],
						};
					}

					return {
						...old,
						pages: [
							{ ...first, messages: [...first.messages, message] },
							...old.pages.slice(1),
						],
					};
				},
			);
		};

		const handleTyping = ({
			conversationId,
			isTyping,
			senderName,
		}: {
			conversationId: string;
			isTyping: boolean;
			senderName?: string;
		}) => {
			patchChats((chats) =>
				chats.map((chat) =>
					chat.id === conversationId
						? {
								...chat,
								typing: isTyping,
								typingUser: isTyping ? senderName : undefined,
							}
						: chat,
				),
			);
		};

		const handleUnreadUpdate = ({
			conversationId,
			count,
		}: {
			conversationId: string;
			count: number;
		}) => {
			const { activeChatId, selectedChat } = useChatStore.getState();
			const isOpen =
				selectedChat?.id === conversationId || activeChatId === conversationId;
			patchChats((chats) =>
				chats.map((chat) =>
					sameConversation(chat, conversationId)
						? {
								...chat,
								// Don't flash a badge on the conversation currently being read.
								unread: isOpen && count > 0 ? chat.unread : count,
							}
						: chat,
				),
			);
		};

		const handleMessagesRead = ({
			conversationId,
			userId,
		}: {
			conversationId: string;
			userId: string;
			lastReadAt?: string;
		}) => {
			// Reading on another device/tab clears the badge here too.
			if (userId !== useAuthStore.getState().user?._id) return;
			patchChats((chats) =>
				chats.map((chat) =>
					sameConversation(chat, conversationId)
						? { ...chat, unread: 0 }
						: chat,
				),
			);
		};

		const handleMessageDeleted = ({
			messageId,
			conversationId,
		}: {
			messageId: string;
			conversationId: string;
		}) => {
			const activeChatId = useChatStore.getState().activeChatId;
			const keys = new Set([conversationId]);
			if (activeChatId) keys.add(activeChatId);

			for (const key of keys) {
				queryClient.setQueryData<MessagesData>(
					chatKeys.messages(key),
					(old) =>
						old
							? {
									...old,
									pages: old.pages.map((page) => ({
										...page,
										messages: page.messages.filter((m) => m._id !== messageId),
									})),
								}
							: old,
				);
			}
			// Refresh previews in case the deleted message was the latest one.
			void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
		};

		const handleChatsChanged = async () => {
			const { selectedChat } = useChatStore.getState();
			const existedBefore = selectedChat
				? (queryClient.getQueryData<Chat[]>(chatKeys.chats) ?? []).some(
						(chat) => chat.id === selectedChat.id,
					)
				: false;

			await queryClient.invalidateQueries({ queryKey: chatKeys.chats });
			const chats = queryClient.getQueryData<Chat[]>(chatKeys.chats) ?? [];

			const current = useChatStore.getState().selectedChat;
			if (!current || current.id !== selectedChat?.id) return;

			const refreshed = chats.find((chat) => chat.id === current.id);
			if (refreshed) {
				useChatStore.setState({ selectedChat: refreshed });
			} else if (existedBefore) {
				// The open group was deleted or we were removed from it.
				useChatStore.setState({
					selectedChat: null,
					activeChatId: undefined,
					replyingTo: null,
				});
				queryClient.removeQueries({
					queryKey: chatKeys.messages(current.id),
				});
			}
		};

		const handleNewMessage = (message: Message) => {
			const currentUser = useAuthStore.getState().user;
			const senderId =
				typeof message.senderId === "string"
					? message.senderId
					: (message.senderId as { _id: string })._id;
			const isOwnMessage = senderId === currentUser?._id;

			const chats = queryClient.getQueryData<Chat[]>(chatKeys.chats) ?? [];
			const existingChat = chats.find((c) =>
				sameConversation(c, message.conversationId),
			);

			if (!existingChat) {
				// New conversation — refetch chat list (also picks up preview).
				void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
				if (!isOwnMessage) playNotificationSound();
				return;
			}

			const { activeChatId, selectedChat } = useChatStore.getState();
			const isActiveChat =
				selectedChat?.id === message.conversationId ||
				activeChatId === message.conversationId;

			// Update the conversation cache...
			applyMessage(message.conversationId, message, isOwnMessage);
			// ...and a pending contact-start chat keyed by the partner/user id.
			if (activeChatId && activeChatId !== message.conversationId) {
				applyMessage(activeChatId, message, isOwnMessage);
			}

			if (isActiveChat && !isOwnMessage) {
				playNotificationSound();
			}

			patchChats((current) =>
				current.map((chat) =>
					sameConversation(chat, message.conversationId)
						? {
								...chat,
								message: message.image ? "📷 Image" : message.text || "",
								lastUpdated: new Date().toLocaleTimeString([], {
									hour: "2-digit",
									minute: "2-digit",
								}),
								lastUpdatedTimestamp: Date.now(),
							}
						: chat,
				),
			);
		};

		socket.on("typing:update", handleTyping);
		socket.on("unreadUpdate", handleUnreadUpdate);
		socket.on("messagesRead", handleMessagesRead);
		socket.on("messageDeleted", handleMessageDeleted);
		socket.on("chatsChanged", handleChatsChanged);
		socket.on("newMessage", handleNewMessage);

		return () => {
			socket.off("typing:update", handleTyping);
			socket.off("unreadUpdate", handleUnreadUpdate);
			socket.off("messagesRead", handleMessagesRead);
			socket.off("messageDeleted", handleMessageDeleted);
			socket.off("chatsChanged", handleChatsChanged);
			socket.off("newMessage", handleNewMessage);
		};
	}, [socket, queryClient]);
};

export default useRealtimeChat;
