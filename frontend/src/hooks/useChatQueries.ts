import { useEffect, useMemo, useState } from "react";
import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
	type InfiniteData,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { messageApi } from "@/api/message";
import { useAuthStore } from "@/store/useAuthStore";
import useChatStore from "@/store/useChatStore";
import type { ErrorResponse } from "@/types/auth";
import type { Chat, Contact, Message } from "@/types/chat";
import { uploadImageToCloudinary } from "@/utils/cloudinaryUpload";

export const chatKeys = {
	chats: ["chats"] as const,
	contacts: (search: string) => ["contacts", search] as const,
	messages: (chatId: string) => ["messages", chatId] as const,
};

export type MessagesPage = {
	messages: Message[];
	hasMore: boolean;
	lastReadAt: string | null;
};
export type MessagesData = InfiniteData<MessagesPage, string | undefined>;

type ContactsPage = {
	contacts: Contact[];
	pagination: { page: number; limit: number; total: number; hasMore: boolean };
};

const toastError = (error: unknown, fallback: string) => {
	toast.error((error as ErrorResponse)?.message ?? fallback);
};

/** Debounces a fast-changing value (search inputs). */
export const useDebouncedValue = (value: string, delayMs = 350) => {
	const [debounced, setDebounced] = useState(value);

	useEffect(() => {
		const timer = setTimeout(() => setDebounced(value), delayMs);
		return () => clearTimeout(timer);
	}, [value, delayMs]);

	return debounced;
};

const EMPTY_PAGE: MessagesPage = { messages: [], hasMore: false, lastReadAt: null };
const emptyMessagesData = (): MessagesData => ({
	pages: [EMPTY_PAGE],
	pageParams: [undefined],
});

/** Prepends a message to the newest page of an infinite messages cache. */
const appendToFirstPage = (
	old: MessagesData | undefined,
	message: Message,
): MessagesData => {
	const base = old ?? emptyMessagesData();
	const first = base.pages[0] ?? EMPTY_PAGE;
	if (first.messages.some((existing) => existing._id === message._id)) {
		return base;
	}
	return {
		...base,
		pages: [{ ...first, messages: [...first.messages, message] }, ...base.pages.slice(1)],
	};
};

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const useChatsQuery = () =>
	useQuery({
		queryKey: chatKeys.chats,
		queryFn: () => messageApi.getChatPartners("") as Promise<Chat[]>,
		staleTime: 30_000,
	});

export const useContactsQuery = (search: string, enabled = true) => {
	const query = useInfiniteQuery({
		queryKey: chatKeys.contacts(search),
		queryFn: ({ pageParam }) =>
			messageApi.getContacts(pageParam, search) as Promise<ContactsPage>,
		initialPageParam: 1,
		getNextPageParam: (last) =>
			last.pagination.hasMore ? last.pagination.page + 1 : undefined,
		enabled,
		staleTime: 30_000,
	});

	const contacts = query.data?.pages.flatMap((page) => page.contacts) ?? [];
	return { ...query, contacts };
};

const fetchMessagesPage = async (
	chatId: string,
	cursor?: string,
): Promise<MessagesPage> => {
	try {
		// Try conversation ID first; fall back to user ID for contact-start chats.
		return (await messageApi.getMessagesByConversationId(
			chatId,
			cursor,
		)) as MessagesPage;
	} catch (error) {
		const status = (error as { statusCode?: number })?.statusCode;
		if (cursor || (status !== 400 && status !== 404)) throw error;
		return (await messageApi.getMessagesByUserId(chatId)) as MessagesPage;
	}
};

export const useMessagesQuery = (chatId?: string) => {
	const query = useInfiniteQuery({
		queryKey: chatKeys.messages(chatId ?? ""),
		queryFn: ({ pageParam }) => fetchMessagesPage(chatId!, pageParam),
		initialPageParam: undefined as string | undefined,
		getNextPageParam: (last) =>
			last.hasMore ? last.messages[0]?._id : undefined,
		enabled: Boolean(chatId),
		// Cached conversations render instantly; realtime events keep them fresh.
		staleTime: 60_000,
	});

	const messages = useMemo(
		() =>
			query.data
				? [...query.data.pages].reverse().flatMap((page) => page.messages)
				: [],
		[query.data],
	);
	const lastReadAt = query.data?.pages[0]?.lastReadAt ?? null;

	return {
		...query,
		messages,
		lastReadAt,
		hasMore: query.hasNextPage,
		isLoadingMore: query.isFetchingNextPage,
		loadMore: query.fetchNextPage,
	};
};

/** Warms the messages cache on hover so opening a chat feels instant. */
export const usePrefetchMessages = () => {
	const queryClient = useQueryClient();
	return (chatId: string) => {
		if (queryClient.getQueryData(chatKeys.messages(chatId))) return;
		void queryClient.prefetchInfiniteQuery({
			queryKey: chatKeys.messages(chatId),
			queryFn: ({ pageParam }) => fetchMessagesPage(chatId, pageParam),
			initialPageParam: undefined as string | undefined,
			staleTime: 60_000,
		});
	};
};

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export const useSendMessage = (chatId: string | undefined) => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: async ({
			text,
			imageFile,
			replyTo,
			tempId,
		}: {
			text?: string;
			imageFile?: File | null;
			imagePreview?: string | null;
			replyTo?: Message | null;
			tempId: string;
		}) => {
			const selectedChat = useChatStore.getState().selectedChat;
			if (!chatId || !selectedChat) throw new Error("No active chat");

			let imageUrl: string | undefined;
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

			return (await messageApi.sendMessage(selectedChat.id, {
				text,
				image: imageUrl,
				conversationId: selectedChat.id,
				replyTo: replyTo?._id,
				clientId: tempId,
			})) as Message;
		},
		onMutate: async ({ text, imagePreview, replyTo, tempId }) => {
			const user = useAuthStore.getState().user;
			const selectedChat = useChatStore.getState().selectedChat;
			if (!chatId || !user || !selectedChat) return { tempId };

			useChatStore.getState().setReplyingTo(null);
			const now = new Date().toISOString();
			const optimistic: Message = {
				_id: tempId,
				senderId: user._id,
				conversationId: selectedChat.id,
				replyTo: replyTo || undefined,
				text,
				image: imagePreview ?? undefined,
				createdAt: now,
				updatedAt: now,
			};

			await queryClient.cancelQueries({ queryKey: chatKeys.messages(chatId) });
			queryClient.setQueryData<MessagesData>(
				chatKeys.messages(chatId),
				(old) => appendToFirstPage(old, optimistic),
			);
			return { tempId };
		},
		onError: (error, variables) => {
			if (chatId) {
				queryClient.setQueryData<MessagesData>(
					chatKeys.messages(chatId),
					(old) =>
						old
							? {
									...old,
									pages: old.pages.map((page, index) =>
										index === 0
											? {
													...page,
													messages: page.messages.filter(
														(message) => message._id !== variables.tempId,
													),
												}
											: page,
									),
								}
							: old,
				);
			}
			toastError(error, "Failed to send message");
		},
		onSuccess: (sentMessage, variables) => {
			const selectedChat = useChatStore.getState().selectedChat;
			const prevKey = chatId ?? "";

			// First message to a contact: the server created a real conversation.
			if (
				sentMessage.conversationId &&
				selectedChat &&
				sentMessage.conversationId !== selectedChat.id
			) {
				const newId = sentMessage.conversationId;
				queryClient.setQueryData<MessagesData>(
					chatKeys.messages(newId),
					(old) => {
						const base = old ?? emptyMessagesData();
						const first = base.pages[0] ?? EMPTY_PAGE;
						if (first.messages.some((m) => m._id === sentMessage._id)) {
							return base;
						}
						const withoutTemp = first.messages.filter(
							(m) => m._id !== variables.tempId,
						);
						return appendToFirstPage(
							{ ...base, pages: [{ ...first, messages: withoutTemp }, ...base.pages.slice(1)] },
							sentMessage,
						);
					},
				);
				useChatStore.setState({
					activeChatId: newId,
					selectedChat: { ...selectedChat, id: newId },
				});
				queryClient.removeQueries({ queryKey: chatKeys.messages(prevKey) });
			} else {
				queryClient.setQueryData<MessagesData>(
					chatKeys.messages(prevKey),
					(old) => {
						if (!old) return old;
						return {
							...old,
							pages: old.pages.map((page, index) => {
								if (index !== 0) return page;
								if (page.messages.some((m) => m._id === sentMessage._id)) {
									return page;
								}
								const hasTemp = page.messages.some(
									(m) => m._id === variables.tempId,
								);
								return {
									...page,
									messages: hasTemp
										? page.messages.map((m) =>
												m._id === variables.tempId ? sentMessage : m,
											)
										: [...page.messages, sentMessage],
								};
							}),
						};
					},
				);
			}

			void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
			if (variables.imagePreview) URL.revokeObjectURL(variables.imagePreview);
		},
	});
};

export const useDeleteMessage = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (messageId: string) => messageApi.deleteMessage(messageId),
		onMutate: async (messageId) => {
			const activeChatId = useChatStore.getState().activeChatId;
			if (!activeChatId) return { previous: undefined };
			await queryClient.cancelQueries({
				queryKey: chatKeys.messages(activeChatId),
			});
			const previous = queryClient.getQueryData<MessagesData>(
				chatKeys.messages(activeChatId),
			);
			queryClient.setQueryData<MessagesData>(
				chatKeys.messages(activeChatId),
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
			return { previous, activeChatId };
		},
		onError: (error, _messageId, context) => {
			if (context?.activeChatId && context.previous) {
				queryClient.setQueryData(
					chatKeys.messages(context.activeChatId),
					context.previous,
				);
			}
			toastError(error, "Failed to delete message");
		},
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
		},
	});
};

export const useMarkAsRead = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (chatId: string) => messageApi.markAsRead(chatId),
		onSuccess: (_data, chatId) => {
			queryClient.setQueryData<Chat[]>(chatKeys.chats, (old) =>
				old?.map((chat) =>
					chat.id === chatId || chat.partnerId === chatId
						? { ...chat, unread: 0 }
						: chat,
				),
			);
		},
		// Marking read is best-effort (e.g. a pending contact-start chat has no
		// conversation id yet, so the server call can 400/404 harmlessly).
		onError: () => {},
	});
};

export const useTogglePin = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (chatId: string) =>
			messageApi.togglePinChat(chatId) as Promise<{ isPinned: boolean }>,
		onMutate: async (chatId) => {
			await queryClient.cancelQueries({ queryKey: chatKeys.chats });
			const previous = queryClient.getQueryData<Chat[]>(chatKeys.chats);
			queryClient.setQueryData<Chat[]>(chatKeys.chats, (old) =>
				old?.map((chat) =>
					chat.id === chatId ? { ...chat, isPinned: !chat.isPinned } : chat,
				),
			);
			return { previous };
		},
		onError: (error, _chatId, context) => {
			if (context?.previous) {
				queryClient.setQueryData(chatKeys.chats, context.previous);
			}
			toastError(error, "Failed to update pin");
		},
		onSettled: () => {
			void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
		},
	});
};

export const useCreateGroup = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (payload: {
			name: string;
			participants: string[];
			groupAvatar?: string;
		}) => messageApi.createGroup(payload),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
		},
	});
};

export const useAddMembers = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: ({
			groupId,
			participants,
		}: {
			groupId: string;
			participants: string[];
		}) => messageApi.addMembers(groupId, participants),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
		},
	});
};

export const useRemoveMember = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: ({
			groupId,
			userId,
		}: {
			groupId: string;
			userId: string;
		}) => messageApi.removeMember(groupId, userId),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
		},
	});
};

const useExitConversation = () => {
	const queryClient = useQueryClient();
	return (conversationId: string) => {
		const state = useChatStore.getState();
		const matches =
			state.activeChatId === conversationId ||
			state.selectedChat?.id === conversationId;
		if (matches) {
			useChatStore.setState({
				activeChatId: undefined,
				selectedChat: null,
				replyingTo: null,
			});
		}
		queryClient.removeQueries({
			queryKey: chatKeys.messages(conversationId),
		});
		void queryClient.invalidateQueries({ queryKey: chatKeys.chats });
	};
};

export const useLeaveGroup = () => {
	const exitConversation = useExitConversation();
	return useMutation({
		mutationFn: (groupId: string) => messageApi.leaveGroup(groupId),
		onSuccess: (_data, groupId) => exitConversation(groupId),
	});
};

export const useDeleteGroup = () => {
	const exitConversation = useExitConversation();
	return useMutation({
		mutationFn: (groupId: string) => messageApi.deleteGroup(groupId),
		onSuccess: (_data, groupId) => exitConversation(groupId),
	});
};

export const useDeleteDirectChat = () => {
	const exitConversation = useExitConversation();
	return useMutation({
		mutationFn: (chatId: string) => messageApi.deleteDirectChat(chatId),
		onSuccess: (_data, chatId) => exitConversation(chatId),
	});
};
