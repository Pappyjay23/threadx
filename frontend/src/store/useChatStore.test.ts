import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { messageApi } from "@/api/message";
import type { Chat, Message } from "@/types/chat";
import { useAuthStore } from "./useAuthStore";
import useChatStore from "./useChatStore";

vi.mock("sonner", () => ({
	toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("@/api/message", () => ({
	messageApi: {
		sendMessage: vi.fn(),
		togglePinChat: vi.fn(),
		getChatPartners: vi.fn().mockResolvedValue([]),
		getMessagesByConversationId: vi.fn(),
		getMessagesByUserId: vi.fn(),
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
	_id: "server-msg-1",
	senderId: "user-1",
	receiverId: "user-2",
	conversationId: "chat-1",
	text: "Hello",
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
	...overrides,
});

beforeEach(() => {
	vi.clearAllMocks();
	useAuthStore.setState({
		user: demoUser,
		isAuthenticated: true,
		socket: null,
	});
	useChatStore.setState({
		chats: [chat],
		selectedChat: chat,
		activeChatId: chat.id,
		messages: [],
		replyingTo: null,
		lastReadAt: null,
		messagesHasMore: false,
	});
});

describe("optimistic messaging", () => {
	it("adds a temporary message immediately and swaps it for the server document", async () => {
		let resolveSend!: (value: Message) => void;
		vi.mocked(messageApi.sendMessage).mockImplementation(
			() =>
				new Promise<Message>((resolve) => {
					resolveSend = resolve;
				}),
		);

		const pending = useChatStore.getState().sendMessage({ text: "Hello" });

		const optimistic = useChatStore.getState().messages;
		expect(optimistic).toHaveLength(1);
		expect(optimistic[0]?._id).toMatch(/^temp-/);
		expect(optimistic[0]?.text).toBe("Hello");
		expect(messageApi.sendMessage).toHaveBeenCalledWith(
			"chat-1",
			expect.objectContaining({ text: "Hello", conversationId: "chat-1" }),
		);

		resolveSend(serverMessage({ text: "Hello" }));
		await pending;

		const confirmed = useChatStore.getState().messages;
		expect(confirmed).toHaveLength(1);
		expect(confirmed[0]?._id).toBe("server-msg-1");
		expect(toast.error).not.toHaveBeenCalled();
	});

	it("rolls back the temporary message and toasts when sending fails", async () => {
		vi.mocked(messageApi.sendMessage).mockRejectedValue({
			success: false,
			message: "Failed to send message",
		});

		await useChatStore.getState().sendMessage({ text: "Will fail" });

		expect(useChatStore.getState().messages).toHaveLength(0);
		expect(toast.error).toHaveBeenCalledWith("Failed to send message");
	});

	it("keeps a message sent while history is loading when the older history resolves later", async () => {
		type History = {
			messages: Message[];
			hasMore: boolean;
			lastReadAt: string | null;
		};
		let resolveHistory!: (value: History) => void;
		vi.mocked(messageApi.getMessagesByConversationId).mockImplementation(
			() =>
				new Promise<History>((resolve) => {
					resolveHistory = resolve;
				}),
		);
		vi.mocked(messageApi.sendMessage).mockResolvedValue(
			serverMessage({ _id: "server-new", text: "Sent while loading" }),
		);

		const loading = useChatStore.getState().getMessages("chat-1");
		await useChatStore
			.getState()
			.sendMessage({ text: "Sent while loading" });
		expect(
			useChatStore.getState().messages.map((message) => message._id),
		).toEqual(["server-new"]);

		// The history request started before the send, so its page lacks the new message.
		resolveHistory({
			messages: [serverMessage({ _id: "old-1", text: "Historical" })],
			hasMore: false,
			lastReadAt: null,
		});
		await loading;

		expect(
			useChatStore.getState().messages.map((message) => message._id),
		).toEqual(["old-1", "server-new"]);
		expect(useChatStore.getState().isMessagesLoading).toBe(false);
	});

	it("ignores a stale history response after a newer conversation load starts", async () => {
		const resolvers: Record<string, (value: {
			messages: Message[];
			hasMore: boolean;
			lastReadAt: string | null;
		}) => void> = {};
		vi.mocked(messageApi.getMessagesByConversationId).mockImplementation(
			(id: string) =>
				new Promise((resolve) => {
					resolvers[id] = resolve;
				}),
		);

		const firstLoad = useChatStore.getState().getMessages("chat-1");
		const secondLoad = useChatStore.getState().getMessages("chat-2");

		resolvers["chat-2"]?.({
			messages: [
				serverMessage({
					_id: "chat-2-message",
					conversationId: "chat-2",
					text: "Second chat",
				}),
			],
			hasMore: false,
			lastReadAt: null,
		});
		await secondLoad;

		// The slow response for the first conversation arrives last and is dropped.
		resolvers["chat-1"]?.({
			messages: [
				serverMessage({
					_id: "chat-1-message",
					conversationId: "chat-1",
					text: "First chat",
				}),
			],
			hasMore: false,
			lastReadAt: null,
		});
		await firstLoad;

		expect(
			useChatStore.getState().messages.map((message) => message._id),
		).toEqual(["chat-2-message"]);
		expect(useChatStore.getState().isMessagesLoading).toBe(false);
	});

	it("rolls back an optimistic pin when the request fails", async () => {
		vi.mocked(messageApi.togglePinChat).mockRejectedValue({
			success: false,
			message: "Could not update pin",
		});

		const pending = useChatStore.getState().togglePin("chat-1");
		expect(useChatStore.getState().chats[0]?.isPinned).toBe(true);

		await pending;

		expect(useChatStore.getState().chats[0]?.isPinned).toBe(false);
		expect(toast.error).toHaveBeenCalledWith("Could not update pin");
	});
});
