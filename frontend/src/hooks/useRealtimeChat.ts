import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { InfiniteData } from "@tanstack/react-query";
import { chatKeys, type MessagesPage } from "@/hooks/useChatQueries";
import { useAuthStore } from "@/store/useAuthStore";
import useChatStore from "@/store/useChatStore";
import type { Chat, Message } from "@/types/chat";
import {
	chatMatchesConversation,
	isChatOpenForConversation,
	resolveDirectPartnerId,
} from "@/utils/chat";

type MessagesData = InfiniteData<MessagesPage, string | undefined>;

const playNotificationSound = () => {
	if (!useChatStore.getState().isSoundEnabled) return;
	const sound = new Audio("/sounds/notification.mp3");
	sound.currentTime = 0;
	sound.play().catch(() => {});
};

const isTabVisible = () =>
	typeof document === "undefined" || document.visibilityState !== "hidden";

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
					chatMatchesConversation(chat, conversationId)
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
			const chats = queryClient.getQueryData<Chat[]>(chatKeys.chats) ?? [];
			const isOpen =
				isTabVisible() &&
				isChatOpenForConversation(
					conversationId,
					selectedChat,
					activeChatId,
					chats,
				);
			patchChats((current) =>
				current.map((chat) =>
					chatMatchesConversation(chat, conversationId)
						? {
								...chat,
								// Don't flash a badge on the visible, currently-open conversation.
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
					chatMatchesConversation(chat, conversationId)
						? { ...chat, unread: 0 }
						: chat,
				),
			);
		};

		const patchMessageInAllCaches = (
			messageId: string,
			updater: (message: Message) => Message,
		) => {
			queryClient.setQueriesData<MessagesData>(
				{ queryKey: ["messages"] },
				(old) =>
					old
						? {
								...old,
								pages: old.pages.map((page) => ({
									...page,
									messages: page.messages.map((message) =>
										message._id === messageId ? updater(message) : message,
									),
								})),
							}
						: old,
			);
		};

		const handleMessageDeleted = ({
			messageId,
		}: {
			messageId: string;
			conversationId: string;
		}) => {
			queryClient.setQueriesData<MessagesData>(
				{ queryKey: ["messages"] },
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
			const state = useChatStore.getState();
			if (state.replyingTo?._id === messageId) {
				state.setReplyingTo(null);
			}
			// Refresh previews in case the deleted message was the latest one.
			void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
		};

		const handleMessageEdited = ({
			messageId,
			text,
			editedAt,
		}: {
			messageId: string;
			conversationId: string;
			text: string;
			editedAt: string;
		}) => {
			patchMessageInAllCaches(messageId, (message) => ({
				...message,
				text,
				editedAt,
			}));
			const state = useChatStore.getState();
			if (state.replyingTo?._id === messageId) {
				state.setReplyingTo({ ...state.replyingTo, text, editedAt });
			}
			void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
		};

		const handleChatsChanged = async () => {
			const { selectedChat } = useChatStore.getState();
			const existedBefore = selectedChat
				? (queryClient.getQueryData<Chat[]>(chatKeys.chats) ?? []).some((chat) =>
						chatMatchesConversation(chat, selectedChat.id),
					)
				: false;

			await queryClient.invalidateQueries({ queryKey: chatKeys.chats });
			const chats = queryClient.getQueryData<Chat[]>(chatKeys.chats) ?? [];

			const current = useChatStore.getState().selectedChat;
			if (!current || current.id !== selectedChat?.id) return;

			const refreshed = chats.find((chat) =>
				chatMatchesConversation(chat, current.id),
			);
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
					: message.senderId?._id;
			const isOwnMessage = senderId === currentUser?._id;

			const chats = queryClient.getQueryData<Chat[]>(chatKeys.chats) ?? [];
			const existingChat = chats.find((chat) =>
				chatMatchesConversation(chat, message.conversationId),
			);

			const { activeChatId, selectedChat } = useChatStore.getState();
			const isActiveChat =
				isChatOpenForConversation(
					message.conversationId,
					selectedChat,
					activeChatId,
					chats,
				) ||
				Boolean(
					selectedChat?.type === "direct" &&
						selectedChat.partnerId &&
						(!existingChat ||
							existingChat.partnerId === selectedChat.partnerId) &&
						(isOwnMessage
							? message.receiverId === selectedChat.partnerId
							: senderId === selectedChat.partnerId),
				);

			if (!existingChat) {
				// New conversation — refetch chat list (also picks up preview).
				void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
			}
			if (!isOwnMessage && (!isActiveChat || !isTabVisible())) {
				playNotificationSound();
			}

			// Update the conversation cache...
			applyMessage(message.conversationId, message, isOwnMessage);
			// ...and a pending contact-start chat keyed by the partner/user id.
			const partnerKey = resolveDirectPartnerId(
				message,
				currentUser?._id,
				chats,
				message.conversationId,
			);
			if (
				activeChatId &&
				activeChatId !== message.conversationId &&
				activeChatId === partnerKey
			) {
				applyMessage(activeChatId, message, isOwnMessage);
			}

			if (!existingChat) return;

			patchChats((current) =>
				current.map((chat) =>
					chatMatchesConversation(chat, message.conversationId)
						? {
								...chat,
								message: message.image ? "📷 Image" : message.text || "",
								lastUpdated: new Date().toLocaleTimeString([], {
									hour: "2-digit",
									minute: "2-digit",
								}),
								lastUpdatedTimestamp: Date.now(),
								typing: false,
								typingUser: undefined,
							}
						: chat,
				),
			);
		};

		let hasConnectedOnce = socket.connected;
		const handleReconnect = () => {
			if (!hasConnectedOnce) {
				hasConnectedOnce = true;
				return;
			}
			// Reconcile anything missed while the socket was down.
			void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
			const activeChatId = useChatStore.getState().activeChatId;
			if (activeChatId) {
				void queryClient.invalidateQueries({
					queryKey: chatKeys.messages(activeChatId),
				});
			}
		};

		socket.on("connect", handleReconnect);
		socket.on("typing:update", handleTyping);
		socket.on("unreadUpdate", handleUnreadUpdate);
		socket.on("messagesRead", handleMessagesRead);
		socket.on("messageDeleted", handleMessageDeleted);
		socket.on("messageEdited", handleMessageEdited);
		socket.on("chatsChanged", handleChatsChanged);
		socket.on("newMessage", handleNewMessage);

		return () => {
			socket.off("connect", handleReconnect);
			socket.off("typing:update", handleTyping);
			socket.off("unreadUpdate", handleUnreadUpdate);
			socket.off("messagesRead", handleMessagesRead);
			socket.off("messageDeleted", handleMessageDeleted);
			socket.off("messageEdited", handleMessageEdited);
			socket.off("chatsChanged", handleChatsChanged);
			socket.off("newMessage", handleNewMessage);
		};
	}, [socket, queryClient]);
};

export default useRealtimeChat;
