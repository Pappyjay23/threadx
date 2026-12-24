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
