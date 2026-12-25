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
import { getErrorStatus } from "@/config/axios";
import { useAuthStore } from "@/store/useAuthStore";
import useChatStore from "@/store/useChatStore";
import type { ErrorResponse } from "@/types/auth";
import type { Chat, Contact, Message } from "@/types/chat";
import { chatMatchesConversation } from "@/utils/chat";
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
		const status = getErrorStatus(error);
		if (status !== 400 && status !== 404) throw error;
		// A real conversation id with an invalid cursor is a genuine 400; only
		// fall back to the contact-start partner-id route on a missing
		// conversation (404) or an id shape error.
		if (cursor && status === 400) throw error;
		return (await messageApi.getMessagesByUserId(
			chatId,
			cursor,
		)) as MessagesPage;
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
			if (!chatId) throw new Error("No active chat");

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

			// Use the originating chat id (never live store state) so switching
			// conversations during an upload cannot redirect the message.
			return (await messageApi.sendMessage(chatId, {
				text,
				image: imageUrl,
				conversationId: chatId,
				replyTo: replyTo?._id,
				clientId: tempId,
			})) as Message;
		},
		onMutate: async ({ text, imagePreview, replyTo, tempId }) => {
			const user = useAuthStore.getState().user;
			if (!chatId || !user) return { tempId };

			useChatStore.getState().setReplyingTo(null);
			const now = new Date().toISOString();
			const optimistic: Message = {
				_id: tempId,
				senderId: user._id,
				conversationId: chatId,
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
			if (variables.imagePreview) {
				URL.revokeObjectURL(variables.imagePreview);
			}
			toastError(error, "Failed to send message");
		},
		onSuccess: (sentMessage, variables) => {
			const prevKey = chatId ?? "";

			// Contact-start chat: the send used the partner's user id, and the
			// server returned the real conversation id. Re-key the cache to the
			// conversation id while preserving any loaded history.
			if (sentMessage.conversationId && sentMessage.conversationId !== prevKey) {
				const newId = sentMessage.conversationId;
				const oldOrigin =
					queryClient.getQueryData<MessagesData>(chatKeys.messages(prevKey));
				const existingTarget = queryClient.getQueryData<MessagesData>(
					chatKeys.messages(newId),
				);
				const originMessages =
					oldOrigin?.pages.flatMap((page) => page.messages) ?? [];
				const originHasHistory = originMessages.some(
					(message) => message._id !== variables.tempId,
				);
				// Prefer the history the sender was actually viewing, unless it only
				// contains the optimistic bubble — then keep a pre-existing target
				// cache instead of overwriting its history with an empty page.
				const source = originHasHistory
					? oldOrigin!
					: (existingTarget ?? oldOrigin ?? emptyMessagesData());
				const mergedPages = source.pages.map((page, index) => {
					if (index !== 0) return page;
					const hasTemp = page.messages.some(
						(m) => m._id === variables.tempId,
					);
					if (hasTemp) {
						return {
							...page,
							messages: page.messages.map((m) =>
								m._id === variables.tempId ? sentMessage : m,
							),
						};
					}
					if (page.messages.some((m) => m._id === sentMessage._id)) {
						return page;
					}
					return { ...page, messages: [...page.messages, sentMessage] };
				});
				queryClient.setQueryData<MessagesData>(chatKeys.messages(newId), {
					...source,
					pages: mergedPages,
				});

				const state = useChatStore.getState();
				const isStillViewingOrigin =
					state.activeChatId === prevKey ||
					state.selectedChat?.id === prevKey ||
					state.selectedChat?.partnerId === prevKey;
				if (isStillViewingOrigin && state.selectedChat) {
					useChatStore.setState({
						activeChatId: newId,
						selectedChat: {
							...state.selectedChat,
							id: newId,
							partnerId: state.selectedChat.partnerId ?? prevKey,
						},
					});
				}
				if (prevKey) {
					queryClient.removeQueries({ queryKey: chatKeys.messages(prevKey) });
				}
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

export const useEditMessage = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: ({ messageId, text }: { messageId: string; text: string }) =>
			messageApi.editMessage(messageId, text) as Promise<Message>,
		onMutate: async ({ messageId, text }) => {
			await queryClient.cancelQueries({ queryKey: ["messages"] });
			const snapshots = queryClient
				.getQueryCache()
				.findAll({ queryKey: ["messages"] })
				.map((query) => ({
					queryKey: query.queryKey,
					data: query.state.data as MessagesData | undefined,
				}));
			const editedAt = new Date().toISOString();
			queryClient.setQueriesData<MessagesData>(
				{ queryKey: ["messages"] },
				(old) =>
					old
						? {
								...old,
								pages: old.pages.map((page) => ({
									...page,
									messages: page.messages.map((m) =>
										m._id === messageId ? { ...m, text, editedAt } : m,
									),
								})),
							}
						: old,
			);
			return { snapshots };
		},
		onError: (error, _variables, context) => {
			for (const snapshot of context?.snapshots ?? []) {
				if (snapshot.data !== undefined) {
					queryClient.setQueryData(snapshot.queryKey, snapshot.data);
				}
			}
			toastError(error, "Failed to edit message");
		},
		onSuccess: (updated) => {
			queryClient.setQueriesData<MessagesData>(
				{ queryKey: ["messages"] },
				(old) =>
					old
						? {
								...old,
								pages: old.pages.map((page) => ({
									...page,
									messages: page.messages.map((m) =>
										m._id === updated._id ? updated : m,
									),
								})),
							}
						: old,
			);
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
		// A pending contact-start chat with no conversation yet can legitimately
		// 400/404; surface every other failure instead of hiding it.
		onError: (error) => {
			const status = getErrorStatus(error);
			if (status === 400 || status === 404) return;
			toastError(error, "Failed to mark messages as read");
		},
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
			chatMatchesConversation(state.selectedChat, conversationId);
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
