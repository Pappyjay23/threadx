import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { messageApi } from "@/api/message";
import { useAuthStore } from "@/store/useAuthStore";
import useChatStore from "@/store/useChatStore";
import type { Chat, Message } from "@/types/chat";
import {
	chatKeys,
	useEditMessage,
	useMarkAsRead,
	useSendMessage,
	useTogglePin,
	type MessagesData,
} from "./useChatQueries";

vi.mock("sonner", () => ({
	toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("@/api/message", () => ({
	messageApi: {
		sendMessage: vi.fn(),
		togglePinChat: vi.fn(),
		getChatPartners: vi.fn().mockResolvedValue([]),
		getContacts: vi.fn(),
		getMessagesByConversationId: vi.fn(),
		getMessagesByUserId: vi.fn(),
		deleteMessage: vi.fn(),
		editMessage: vi.fn(),
		markAsRead: vi.fn(),
	},
}));

const demoUser = {
	_id: "user-1",
	firstName: "Demo",
	lastName: "User",
	email: "demo@threadx.app",
	picture: "",
	authProvider: "email" as const,
	isDemo: true,
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
};

const chat: Chat = {
	id: "chat-1",
	type: "direct",
	name: "Ada Mensah",
	image: "",
	message: "Latest",
	unread: 0,
	typing: false,
	isPinned: false,
	lastUpdated: "",
	lastUpdatedTimestamp: 0,
	partnerId: "user-2",
};

const serverMessage = (overrides: Partial<Message> = {}): Message => ({
	_id: "server-1",
	senderId: "user-1",
	receiverId: "user-2",
	conversationId: "chat-1",
	text: "Hello",
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
	...overrides,
});

let queryClient: QueryClient;
let wrapper: ({ children }: { children: ReactNode }) => ReactNode;

beforeEach(() => {
	vi.clearAllMocks();
	queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	wrapper = ({ children }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);

	useAuthStore.setState({ user: demoUser, isAuthenticated: true, socket: null });
	useChatStore.setState({
		selectedChat: chat,
		activeChatId: chat.id,
		replyingTo: null,
	});
});

describe("optimistic chat mutations", () => {
	it("appends a temporary message and swaps it for the server document", async () => {
		let resolveSend!: (value: Message) => void;
		vi.mocked(messageApi.sendMessage).mockImplementation(
			() =>
				new Promise<Message>((resolve) => {
					resolveSend = resolve;
				}),
		);

		const { result } = renderHook(() => useSendMessage("chat-1"), {
			wrapper,
		});

		act(() => {
			result.current.mutate({ text: "Hello", tempId: "temp-1" });
		});

		await waitFor(() => {
			const data = queryClient.getQueryData<MessagesData>(
				chatKeys.messages("chat-1"),
			);
			expect(data?.pages[0]?.messages[0]).toMatchObject({
				_id: "temp-1",
				text: "Hello",
			});
		});
		expect(messageApi.sendMessage).toHaveBeenCalledWith(
			"chat-1",
			expect.objectContaining({
				text: "Hello",
				clientId: "temp-1",
				conversationId: "chat-1",
			}),
		);

		await act(async () => {
			resolveSend(serverMessage());
		});

		await waitFor(() => {
			const data = queryClient.getQueryData<MessagesData>(
				chatKeys.messages("chat-1"),
			);
			expect(data?.pages[0]?.messages[0]).toMatchObject({
				_id: "server-1",
				text: "Hello",
			});
		});
		expect(toast.error).not.toHaveBeenCalled();
	});

	it("rolls back the optimistic message and toasts when sending fails", async () => {
		vi.mocked(messageApi.sendMessage).mockRejectedValue({
			success: false,
			message: "Failed to send message",
		});

		const { result } = renderHook(() => useSendMessage("chat-1"), {
			wrapper,
		});

		act(() => {
			result.current.mutate({ text: "Will fail", tempId: "temp-2" });
		});

		await waitFor(() => {
			const data = queryClient.getQueryData<MessagesData>(
				chatKeys.messages("chat-1"),
			);
			expect(data?.pages[0]?.messages ?? []).toHaveLength(0);
		});
		expect(toast.error).toHaveBeenCalledWith("Failed to send message");
	});

	it("revokes the image preview URL when sending fails", async () => {
		const revokeSpy = vi.fn();
		const originalRevoke = URL.revokeObjectURL;
		URL.revokeObjectURL = revokeSpy;
		vi.mocked(messageApi.sendMessage).mockRejectedValue({
			success: false,
			message: "Upload failed",
		});

		try {
			const { result } = renderHook(() => useSendMessage("chat-1"), {
				wrapper,
			});

			await act(async () => {
				await result.current
					.mutateAsync({
						text: "With image",
						tempId: "temp-img",
						imagePreview: "blob:preview-url",
					})
					.catch(() => {});
			});

			expect(revokeSpy).toHaveBeenCalledWith("blob:preview-url");
		} finally {
			URL.revokeObjectURL = originalRevoke;
		}
	});

	it("preserves loaded history when a contact-start send rekeys the cache", async () => {
		const synthetic: Chat = {
			...chat,
			id: "user-2",
			partnerId: "user-2",
		};
		useChatStore.setState({
			selectedChat: synthetic,
			activeChatId: "user-2",
			replyingTo: null,
		});
		queryClient.setQueryData<MessagesData>(chatKeys.messages("user-2"), {
			pages: [
				{
					messages: [serverMessage({ _id: "old-1", text: "Earlier" })],
					hasMore: false,
					lastReadAt: null,
				},
			],
			pageParams: [undefined],
		});

		let resolveSend!: (value: Message) => void;
		vi.mocked(messageApi.sendMessage).mockImplementation(
			() =>
				new Promise<Message>((resolve) => {
					resolveSend = resolve;
				}),
		);

		const { result } = renderHook(() => useSendMessage("user-2"), { wrapper });
		act(() => {
			result.current.mutate({ text: "New", tempId: "temp-rekey" });
		});

		await waitFor(() => {
			expect(
				queryClient.getQueryData<MessagesData>(chatKeys.messages("user-2"))
					?.pages[0]?.messages,
			).toHaveLength(2);
		});
		expect(messageApi.sendMessage).toHaveBeenCalledWith(
			"user-2",
			expect.objectContaining({ conversationId: "user-2" }),
		);

		await act(async () => {
			resolveSend(
				serverMessage({
					_id: "server-rekey",
					conversationId: "conv-real",
					text: "New",
				}),
			);
		});

		await waitFor(() => {
			const messages = queryClient.getQueryData<MessagesData>(
				chatKeys.messages("conv-real"),
			)?.pages[0]?.messages;
			expect(messages?.map((message) => message._id)).toEqual([
				"old-1",
				"server-rekey",
			]);
		});
		expect(
			queryClient.getQueryData(chatKeys.messages("user-2")),
		).toBeUndefined();
		expect(useChatStore.getState().activeChatId).toBe("conv-real");
		expect(useChatStore.getState().selectedChat).toMatchObject({
			id: "conv-real",
			partnerId: "user-2",
		});
	});

	it("keeps a pre-existing target cache history when the origin only had the optimistic bubble", async () => {
		const synthetic: Chat = { ...chat, id: "user-2", partnerId: "user-2" };
		useChatStore.setState({
			selectedChat: synthetic,
			activeChatId: "user-2",
			replyingTo: null,
		});
		queryClient.setQueryData<MessagesData>(chatKeys.messages("conv-real"), {
			pages: [
				{
					messages: [serverMessage({ _id: "target-old", text: "Target history" })],
					hasMore: false,
					lastReadAt: null,
				},
			],
			pageParams: [undefined],
		});

		let resolveSend!: (value: Message) => void;
		vi.mocked(messageApi.sendMessage).mockImplementation(
			() =>
				new Promise<Message>((resolve) => {
					resolveSend = resolve;
				}),
		);

		const { result } = renderHook(() => useSendMessage("user-2"), { wrapper });
		act(() => {
			result.current.mutate({ text: "New", tempId: "temp-target" });
		});
		await waitFor(() => {
			expect(
				queryClient.getQueryData<MessagesData>(chatKeys.messages("user-2"))
					?.pages[0]?.messages,
			).toHaveLength(1);
		});

		await act(async () => {
			resolveSend(
				serverMessage({
					_id: "server-target",
					conversationId: "conv-real",
					text: "New",
				}),
			);
		});

		await waitFor(() => {
			expect(
				queryClient
					.getQueryData<MessagesData>(chatKeys.messages("conv-real"))
					?.pages[0]?.messages.map((message) => message._id),
			).toEqual(["target-old", "server-target"]);
		});
	});

	it("does not hijack the active chat when a contact-start send resolves after switching chats", async () => {
		const synthetic: Chat = { ...chat, id: "user-2", partnerId: "user-2" };
		useChatStore.setState({
			selectedChat: synthetic,
			activeChatId: "user-2",
			replyingTo: null,
		});
		const otherChat: Chat = {
			...chat,
			id: "chat-2",
			partnerId: "user-3",
			name: "Other",
		};

		let resolveSend!: (value: Message) => void;
		vi.mocked(messageApi.sendMessage).mockImplementation(
			() =>
				new Promise<Message>((resolve) => {
					resolveSend = resolve;
				}),
		);

		const { result } = renderHook(() => useSendMessage("user-2"), { wrapper });
		act(() => {
			result.current.mutate({ text: "Pending", tempId: "temp-race" });
		});
		await waitFor(() => {
			expect(
				queryClient.getQueryData<MessagesData>(chatKeys.messages("user-2"))
					?.pages[0]?.messages,
			).toHaveLength(1);
		});

		// User switches to another conversation while the send is in flight.
		act(() => {
			useChatStore.setState({
				selectedChat: otherChat,
				activeChatId: "chat-2",
			});
		});

		await act(async () => {
			resolveSend(
				serverMessage({
					_id: "server-race",
					conversationId: "conv-race",
					text: "Pending",
				}),
			);
		});

		await waitFor(() => {
			expect(
				queryClient
					.getQueryData<MessagesData>(chatKeys.messages("conv-race"))
					?.pages[0]?.messages[0]?._id,
			).toBe("server-race");
		});
		expect(useChatStore.getState().activeChatId).toBe("chat-2");
		expect(useChatStore.getState().selectedChat?.id).toBe("chat-2");
	});

	it("rolls back an optimistic edit and toasts when editing fails", async () => {
		queryClient.setQueryData<MessagesData>(chatKeys.messages("chat-1"), {
			pages: [
				{
					messages: [serverMessage({ _id: "msg-edit", text: "Original" })],
					hasMore: false,
					lastReadAt: null,
				},
			],
			pageParams: [undefined],
		});

		let rejectEdit!: (error: unknown) => void;
		vi.mocked(messageApi.editMessage).mockImplementation(
			() =>
				new Promise<Message>((_resolve, reject) => {
					rejectEdit = reject;
				}),
		);

		const { result } = renderHook(() => useEditMessage(), { wrapper });
		act(() => {
			result.current.mutate({ messageId: "msg-edit", text: "Updated" });
		});

		await waitFor(() => {
			const edited = queryClient.getQueryData<MessagesData>(
				chatKeys.messages("chat-1"),
			)?.pages[0]?.messages[0];
			expect(edited?.text).toBe("Updated");
			expect(edited?.editedAt).toBeTruthy();
		});

		await act(async () => {
			rejectEdit({ success: false, message: "Edit rejected" });
		});

		await waitFor(() => {
			const reverted = queryClient.getQueryData<MessagesData>(
				chatKeys.messages("chat-1"),
			)?.pages[0]?.messages[0];
			expect(reverted?.text).toBe("Original");
			expect(reverted?.editedAt).toBeUndefined();
		});
		expect(toast.error).toHaveBeenCalledWith("Edit rejected");
	});

	it("applies the server copy after an optimistic edit succeeds", async () => {
		queryClient.setQueryData<MessagesData>(chatKeys.messages("chat-1"), {
			pages: [
				{
					messages: [serverMessage({ _id: "msg-edit", text: "Original" })],
					hasMore: false,
					lastReadAt: null,
				},
			],
			pageParams: [undefined],
		});

		vi.mocked(messageApi.editMessage).mockResolvedValue(
			serverMessage({
				_id: "msg-edit",
				text: "Final text",
				editedAt: "2026-01-02T03:04:05.000Z",
			}),
		);

		const { result } = renderHook(() => useEditMessage(), { wrapper });
		await act(async () => {
			await result.current.mutateAsync({
				messageId: "msg-edit",
				text: "Final text",
			});
		});

		const edited = queryClient.getQueryData<MessagesData>(
			chatKeys.messages("chat-1"),
		)?.pages[0]?.messages[0];
		expect(edited).toMatchObject({
			text: "Final text",
			editedAt: "2026-01-02T03:04:05.000Z",
		});
		expect(messageApi.editMessage).toHaveBeenCalledWith(
			"msg-edit",
			"Final text",
		);
	});

	it("clears unread when mark-as-read succeeds for a partner-id chat", async () => {
		queryClient.setQueryData<Chat[]>(chatKeys.chats, [
			{ ...chat, unread: 3 },
		]);
		vi.mocked(messageApi.markAsRead).mockResolvedValue(undefined);

		const { result } = renderHook(() => useMarkAsRead(), { wrapper });
		await act(async () => {
			await result.current.mutateAsync("user-2");
		});

		expect(
			queryClient.getQueryData<Chat[]>(chatKeys.chats)?.[0]?.unread,
		).toBe(0);
		expect(toast.error).not.toHaveBeenCalled();
	});

	it("silently ignores expected 400/404 read failures but reports other errors", async () => {
		vi.mocked(messageApi.markAsRead).mockRejectedValue({
			statusCode: 404,
			message: "Conversation not found",
		});

		const { result } = renderHook(() => useMarkAsRead(), { wrapper });
		await act(async () => {
			result.current.mutate("user-2");
		});
		await waitFor(() => {
			expect(messageApi.markAsRead).toHaveBeenCalledTimes(1);
		});
		expect(toast.error).not.toHaveBeenCalled();

		vi.mocked(messageApi.markAsRead).mockRejectedValue({
			statusCode: 500,
			message: "Server exploded",
		});
		await act(async () => {
			try {
				await result.current.mutateAsync("chat-1");
			} catch {
				// Expected rejection; asserted via toast below.
			}
		});
		await waitFor(() => {
			expect(toast.error).toHaveBeenCalledWith("Server exploded");
		});
	});

	it("rolls back an optimistic pin when the request fails", async () => {
		queryClient.setQueryData<Chat[]>(chatKeys.chats, [chat]);
		let rejectPin!: (error: unknown) => void;
		vi.mocked(messageApi.togglePinChat).mockImplementation(
			() =>
				new Promise((_resolve, reject) => {
					rejectPin = reject;
				}),
		);

		const { result } = renderHook(() => useTogglePin(), { wrapper });

		act(() => {
			result.current.mutate("chat-1");
		});

		await waitFor(() => {
			expect(
				queryClient.getQueryData<Chat[]>(chatKeys.chats)?.[0]?.isPinned,
			).toBe(true);
		});

		await act(async () => {
			rejectPin({ success: false, message: "Could not update pin" });
		});

		await waitFor(() => {
			expect(
				queryClient.getQueryData<Chat[]>(chatKeys.chats)?.[0]?.isPinned,
			).toBe(false);
		});
		expect(toast.error).toHaveBeenCalledWith("Could not update pin");
	});
});
