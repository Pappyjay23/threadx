import { messageApi } from "@/api/message";
import type { ErrorResponse } from "@/types/auth";
import type { Chat, Contact, Message } from "@/types/chat";
import { toast } from "sonner";
import { create } from "zustand";
import { useAuthStore } from "./useAuthStore";
import { uploadImageToCloudinary } from "@/utils/cloudinaryUpload";

type ChatState = {
	chats: Chat[];
	setChats: (chats: Chat[]) => void;
	contacts: Contact[];
	contactsPage: number;
	contactsHasMore: boolean;
	isLoadingMoreContacts: boolean;
	activeChatId?: string;
	setActiveChatId: (id?: string) => void;
	messages: Message[];
	lastReadAt: string | null;
	messagesHasMore: boolean;
	isLoadingMoreMessages: boolean;
	isContactsLoading: boolean;
	isChatsLoading: boolean;
	isMessagesLoading: boolean;
	isSoundEnabled: boolean;
	toggleSound: () => void;
	selectedChat: Chat | null;
	setSelectedChat: (chat: Chat | null) => void;
	replyingTo: Message | null;
	setReplyingTo: (message: Message | null) => void;
	getContacts: (page?: number, search?: string) => Promise<void>;
	loadMoreContacts: (search?: string) => Promise<void>;
	getChatPartners: (search?: string) => Promise<Chat[] | undefined>;
	getMessages: (id: string) => Promise<void>;
	loadMoreMessages: (id: string) => Promise<void>;
	sendMessage: (
		messageData: { text?: string; image?: string },
		imageFile?: File | null,
		imagePreview?: string | null,
	) => Promise<void>;
	deleteMessage: (messageId: string) => Promise<void>;
	markAsRead: (id: string) => Promise<void>;
	togglePin: (chatId: string) => Promise<void>;
	createGroup: (
		name: string,
		participants: string[],
		avatar?: string,
	) => Promise<void>;
	addMembers: (groupId: string, participants: string[]) => Promise<void>;
	removeMember: (groupId: string, userId: string) => Promise<void>;
	leaveGroup: (groupId: string) => Promise<void>;
	deleteGroup: (groupId: string) => Promise<void>;
	deleteDirectChat: (chatId: string) => Promise<void>;
	subscribeToMessages: () => void;
	unsubscribeFromMessages: () => void;
	subscribeToUpdates: () => void;
	unsubscribeFromUpdates: () => void;
	initGlobalSubscriptions: () => void;
};

// Monotonic id for history loads so a slow response can never overwrite a
// newer conversation's messages.
let messagesRequestId = 0;

const useChatStore = create<ChatState>((set, get) => ({
	chats: [],
	setChats: (chats) => set({ chats }),
	contacts: [],
	contactsPage: 1,
	contactsHasMore: false,
	isLoadingMoreContacts: false,
	messages: [],
	lastReadAt: null,
	messagesHasMore: false,
	isLoadingMoreMessages: false,
	selectedChat: null,
	replyingTo: null,
	setReplyingTo: (message) => set({ replyingTo: message }),
	isContactsLoading: false,
	isChatsLoading: false,
	isMessagesLoading: false,
	isSoundEnabled: localStorage.getItem("isSoundEnabled") === "true",
	toggleSound: () => {
		const next = !get().isSoundEnabled;
		localStorage.setItem("isSoundEnabled", String(next));
		set({ isSoundEnabled: next });
	},
	activeChatId: undefined,
	setActiveChatId: (id) => set({ activeChatId: id }),
	setSelectedChat: (selectedChat) => set({ selectedChat }),

	getContacts: async (page = 1, search = "") => {
		set({ isContactsLoading: true });
		try {
			const { contacts, pagination } = await messageApi.getContacts(
				page,
				search,
			);
			set({
				contacts,
				contactsPage: page,
				contactsHasMore: pagination.hasMore,
			});
		} catch (error) {
			toast.error(
				(error as ErrorResponse)?.message ?? "Failed to fetch contacts",
			);
		} finally {
			set({ isContactsLoading: false });
		}
	},

	loadMoreContacts: async (search = "") => {
		const { contactsPage, contactsHasMore, isLoadingMoreContacts } = get();
		if (!contactsHasMore || isLoadingMoreContacts) return;

		set({ isLoadingMoreContacts: true });
		try {
			const nextPage = contactsPage + 1;
			const { contacts, pagination } = await messageApi.getContacts(
				nextPage,
				search,
			);
			set((state) => ({
				contacts: [...state.contacts, ...contacts],
				contactsPage: nextPage,
				contactsHasMore: pagination.hasMore,
			}));
		} catch (error) {
			toast.error(
				(error as ErrorResponse)?.message ?? "Failed to load more contacts",
			);
		} finally {
			set({ isLoadingMoreContacts: false });
		}
	},

	getChatPartners: async (search = "") => {
		set({ isChatsLoading: true });
		try {
			const chats = await messageApi.getChatPartners(search);
			set({ chats });
			return chats;
		} catch (error) {
			toast.error((error as ErrorResponse)?.message ?? "Failed to fetch chats");
		} finally {
			set({ isChatsLoading: false });
		}
	},

	getMessages: async (id) => {
		const requestId = (messagesRequestId += 1);
		set({ isMessagesLoading: true });

		const applyHistory = (
			history: Message[],
			meta: { hasMore: boolean; lastReadAt: string | null },
		) => {
			set((state) => {
				// Preserve optimistic sends and socket deliveries that arrived while
				// the history request was in flight — the fetched page predates them.
				const fetchedIds = new Set(history.map((message) => message._id));
				const pending = state.messages.filter(
					(message) =>
						message.conversationId === id && !fetchedIds.has(message._id),
				);
				return {
					messages: [...history, ...pending],
					messagesHasMore: meta.hasMore,
					lastReadAt: meta.lastReadAt,
				};
			});
		};

		try {
			// Try conversation ID first
			const { messages, hasMore, lastReadAt } =
				await messageApi.getMessagesByConversationId(id);
			if (requestId !== messagesRequestId) return;
			applyHistory(messages, { hasMore, lastReadAt });
		} catch (error) {
			// Fallback to userId for direct chats selected from contacts
			try {
				const { messages, hasMore, lastReadAt } =
					await messageApi.getMessagesByUserId(id);
				if (requestId !== messagesRequestId) return;
				applyHistory(messages, { hasMore, lastReadAt });
			} catch {
				if (requestId !== messagesRequestId) return;
				toast.error(
					(error as ErrorResponse)?.message ?? "Failed to fetch messages",
				);
			}
		} finally {
			if (requestId === messagesRequestId) {
				set({ isMessagesLoading: false });
			}
		}
	},

	loadMoreMessages: async (id) => {
		const { messages, messagesHasMore, isLoadingMoreMessages } = get();
		if (!messagesHasMore || isLoadingMoreMessages) return;

		set({ isLoadingMoreMessages: true });
		try {
			const oldestId = messages[0]?._id;
			const { messages: older, hasMore } =
				await messageApi.getMessagesByConversationId(id, oldestId);
			set((state) => ({
				messages: [...older, ...state.messages],
				messagesHasMore: hasMore,
			}));
		} catch (error) {
			toast.error(
				(error as ErrorResponse)?.message ?? "Failed to load more messages",
			);
		} finally {
			set({ isLoadingMoreMessages: false });
		}
	},

	sendMessage: async (messageData, imageFile, imagePreview) => {
		const { selectedChat, messages, replyingTo } = get();
		const { user } = useAuthStore.getState();
		if (!selectedChat || !user) return;

		const tempId = `temp-${Date.now()}`;
		const now = new Date().toISOString();

		const optimisticMessage: Message = {
			_id: tempId,
			senderId: user._id,
			conversationId: selectedChat.id,
			replyTo: replyingTo || undefined,
			text: messageData.text,
			image: imagePreview ?? undefined,
			createdAt: now,
			updatedAt: now,
		};

		set({ messages: [...messages, optimisticMessage], replyingTo: null });

		try {
			let imageUrl: string | null = null;

			if (imageFile) {
				imageUrl = await uploadImageToCloudinary(
					"/messages/upload-message-signature",
					imageFile,
				);

				await new Promise((resolve) => {
					const img = new Image();
					img.onload = resolve;
					img.onerror = resolve;
					img.src = imageUrl!;
				});
			}

			const sentMessage = await messageApi.sendMessage(selectedChat.id, {
				...messageData,
				conversationId: selectedChat.id,
				replyTo: replyingTo?._id,
				clientId: tempId,
				image: imageUrl ?? undefined,
			});

			// If this was a new conversation (id was a user ID), update to conversation ID
			if (
				sentMessage.conversationId &&
				sentMessage.conversationId !== selectedChat.id
			) {
				set({ activeChatId: sentMessage.conversationId });
			}

			if (imagePreview) URL.revokeObjectURL(imagePreview);

			set((state) => {
				const newActiveChatId =
					sentMessage.conversationId &&
					sentMessage.conversationId !== state.activeChatId
						? sentMessage.conversationId
						: state.activeChatId;

				return {
					messages: state.messages.map((m) =>
						m._id === tempId ? sentMessage : m,
					),
					activeChatId: newActiveChatId,
					selectedChat: state.selectedChat
						? {
								...state.selectedChat,
								id: newActiveChatId || state.selectedChat.id,
							}
						: null,
				};
			});

			// Refresh chat list if this was a new conversation
			if (sentMessage.conversationId !== selectedChat?.id) {
				get().getChatPartners("");
			}
		} catch (error) {
			set((state) => ({
				messages: state.messages.filter((m) => m._id !== tempId),
			}));
			toast.error(
				(error as ErrorResponse)?.message ?? "Failed to send message",
			);
		}
	},

	deleteMessage: async (messageId) => {
		const snapshot = get().messages;

		set((state) => ({
			messages: state.messages.filter((m) => m._id !== messageId),
		}));

		try {
			await messageApi.deleteMessage(messageId);
		} catch (error) {
			set({ messages: snapshot });
			toast.error(
				(error as ErrorResponse)?.message ?? "Failed to delete message",
			);
		}
	},

	markAsRead: async (id) => {
		try {
			await messageApi.markAsRead(id);
			set((state) => ({
				chats: state.chats.map((chat) =>
					chat.id === id ? { ...chat, unread: 0 } : chat,
				),
			}));
		} catch (error) {
			console.error("Failed to mark as read", error);
		}
	},

	togglePin: async (chatId) => {
		const { chats } = get();
		const chat = chats.find((c) => c.id === chatId);
		if (!chat) return;

		const wasPinned = chat.isPinned;

		set((state) => ({
			chats: state.chats.map((c) =>
				c.id === chatId ? { ...c, isPinned: !wasPinned } : c,
			),
		}));

		try {
			const { isPinned } = await messageApi.togglePinChat(chatId);
			set((state) => ({
				chats: state.chats.map((c) =>
					c.id === chatId ? { ...c, isPinned } : c,
				),
			}));
		} catch (error) {
			set((state) => ({
				chats: state.chats.map((c) =>
					c.id === chatId ? { ...c, isPinned: wasPinned } : c,
				),
			}));
			toast.error((error as ErrorResponse)?.message ?? "Failed to update pin");
		}
	},

	createGroup: async (name, participants, avatar) => {
		try {
			const newGroup = await messageApi.createGroup({
				name,
				participants,
				groupAvatar: avatar,
			});
			get().getChatPartners();
			return newGroup;
		} catch (error) {
			toast.error(
				(error as ErrorResponse)?.message ?? "Failed to create group",
			);
		}
	},

	addMembers: async (groupId, participants) => {
		try {
			await messageApi.addMembers(groupId, participants);
			const chats = await get().getChatPartners("");
			if (chats && chats.length > 0) {
				const updatedChat = chats.find((c) => c.id === groupId);
				if (updatedChat) {
					set({ selectedChat: updatedChat });
				}
			}
		} catch (error) {
			toast.error((error as ErrorResponse)?.message ?? "Failed to add members");
		}
	},

	removeMember: async (groupId, userId) => {
		const state = get();
		try {
			await messageApi.removeMember(groupId, userId);
			// Update selectedChat immediately
			if (state.selectedChat?.id === groupId && state.selectedChat.members) {
				set({
					selectedChat: {
						...state.selectedChat,
						members: state.selectedChat.members.filter((m) => m.id !== userId),
					},
				});
			}
			// Refresh chat list in background
			get().getChatPartners("");
		} catch (error) {
			toast.error(
				(error as ErrorResponse)?.message ?? "Failed to remove member",
			);
		}
	},

	leaveGroup: async (groupId) => {
		try {
			await messageApi.leaveGroup(groupId);
			set({
				activeChatId: undefined,
				selectedChat: null,
				chats: get().chats.filter((c) => c.id !== groupId),
			});
		} catch (error) {
			toast.error((error as ErrorResponse)?.message ?? "Failed to leave group");
		}
	},

	deleteGroup: async (groupId) => {
		try {
			await messageApi.deleteGroup(groupId);
			set((state) => ({
				chats: state.chats.filter((c) => c.id !== groupId),
				activeChatId:
					state.activeChatId === groupId ? undefined : state.activeChatId,
				selectedChat:
					state.selectedChat?.id === groupId ? null : state.selectedChat,
			}));
		} catch (error) {
			toast.error(
				(error as ErrorResponse)?.message ?? "Failed to delete group",
			);
		}
	},

	deleteDirectChat: async (chatId) => {
		const state = get();
		try {
			await messageApi.deleteDirectChat(chatId);
			set({
				chats: state.chats.filter((c) => c.id !== chatId),
				activeChatId:
					state.activeChatId === chatId ? undefined : state.activeChatId,
				selectedChat:
					state.selectedChat?.id === chatId ? null : state.selectedChat,
			});
		} catch (error) {
			toast.error((error as ErrorResponse)?.message ?? "Failed to delete chat");
		}
	},

	subscribeToMessages: () => {
		// Handled by initGlobalSubscriptions — no separate listener needed
	},

	unsubscribeFromMessages: () => {
		// Handled by initGlobalSubscriptions — no separate listener needed
	},

	initGlobalSubscriptions: () => {
		const socket = useAuthStore.getState().socket;
		if (!socket) return;

		// Remove any existing listeners first to prevent duplicates
		socket.off("typing:update");
		socket.off("unreadUpdate");
		socket.off("messagesRead");
		socket.off("messageDeleted");
		socket.off("chatsChanged");
		socket.off("newMessage");

		socket.on(
			"typing:update",
			({
				conversationId,
				isTyping,
				senderName,
			}: {
				conversationId: string;
				isTyping: boolean;
				senderName?: string;
			}) => {
				set((state) => ({
					chats: state.chats.map((chat) =>
						chat.id === conversationId
							? {
									...chat,
									typing: isTyping,
									typingUser: isTyping ? senderName : undefined,
								}
							: chat,
					),
				}));
			},
		);

		socket.on(
			"unreadUpdate",
			({
				conversationId,
				count,
			}: {
				conversationId: string;
				count: number;
			}) => {
				set((state) => ({
					chats: state.chats.map((chat) =>
						chat.id === conversationId
							? {
									...chat,
									// The server count is authoritative; don't flash a badge on
									// the conversation currently being read.
									unread:
										state.selectedChat?.id === chat.id && count > 0
											? chat.unread
											: count,
								}
							: chat,
					),
				}));
			},
		);

		socket.on(
			"messagesRead",
			({
				conversationId,
				userId,
			}: {
				conversationId: string;
				userId: string;
				lastReadAt?: string;
			}) => {
				// Reading on another device/tab clears the badge here too.
				if (userId !== useAuthStore.getState().user?._id) return;
				set((state) => ({
					chats: state.chats.map((chat) =>
						chat.id === conversationId ? { ...chat, unread: 0 } : chat,
					),
				}));
			},
		);

		socket.on(
			"messageDeleted",
			({
				messageId,
				conversationId,
			}: {
				messageId: string;
				conversationId: string;
			}) => {
				set((state) => ({
					messages:
						state.activeChatId === conversationId ||
						state.selectedChat?.id === conversationId
							? state.messages.filter((message) => message._id !== messageId)
							: state.messages,
				}));
				// Refresh previews in case the deleted message was the latest one.
				void get().getChatPartners("");
			},
		);

		socket.on("chatsChanged", async () => {
			const state = get();
			const selected = state.selectedChat;
			const existedBefore = selected
				? state.chats.some((chat) => chat.id === selected.id)
				: false;

			const chats = await state.getChatPartners("");
			if (!chats) return;

			if (selected) {
				const refreshed = chats.find((chat) => chat.id === selected.id);
				if (refreshed) {
					set({ selectedChat: refreshed });
				} else if (existedBefore) {
					// The open group was deleted or we were removed from it.
					set({
						selectedChat: null,
						activeChatId: undefined,
						messages: [],
					});
				}
			}
		});

		// Global newMessage handler: keeps the chat list fresh and appends to the
		// active conversation (including our own messages echoed from other tabs).
		socket.on("newMessage", (message: Message) => {
			const state = get();
			const currentUser = useAuthStore.getState().user;
			const senderId =
				typeof message.senderId === "string"
					? message.senderId
					: (message.senderId as { _id: string })._id;
			const isOwnMessage = senderId === currentUser?._id;

			const existingChat = state.chats.find(
				(c) => c.id === message.conversationId,
			);

			if (!existingChat) {
				// New conversation — refresh the list (also picks up the preview).
				void state.getChatPartners("");
				return;
			}

			const isActiveChat =
				state.selectedChat?.id === message.conversationId ||
				state.activeChatId === message.conversationId;

			if (isActiveChat) {
				set((s) => {
					if (s.messages.some((existing) => existing._id === message._id)) {
						return s;
					}

					// Own echo: swap the optimistic temp entry for the server copy.
					if (
						isOwnMessage &&
						message.tempId &&
						s.messages.some((existing) => existing._id === message.tempId)
					) {
						return {
							messages: s.messages.map((existing) =>
								existing._id === message.tempId ? message : existing,
							),
						};
					}

					return {
						messages: [
							...s.messages.filter((existing) => existing._id !== message._id),
							message,
						],
					};
				});

				if (!isOwnMessage && state.isSoundEnabled) {
					const notificationSound = new Audio("/sounds/notification.mp3");
					notificationSound.currentTime = 0;
					notificationSound.play().catch(() => {});
				}
			}

			// Update chat list preview/time. Unread counts come from the server's
			// authoritative unreadUpdate event.
			set((s) => ({
				chats: s.chats.map((c) =>
					c.id === message.conversationId
						? {
								...c,
								message: message.image ? "📷 Image" : message.text || "",
								lastUpdated: new Date().toLocaleTimeString([], {
									hour: "2-digit",
									minute: "2-digit",
								}),
								lastUpdatedTimestamp: Date.now(),
							}
						: c,
				),
			}));
		});
	},

	subscribeToUpdates: () => {
		// Now handled by initGlobalSubscriptions
	},

	unsubscribeFromUpdates: () => {
		const socket = useAuthStore.getState().socket;
		if (socket) {
			socket.off("typing:update");
			socket.off("unreadUpdate");
			socket.off("messagesRead");
			socket.off("messageDeleted");
			socket.off("chatsChanged");
			socket.off("newMessage");
		}
	},
}));

export default useChatStore;
