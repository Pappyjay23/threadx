import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Socket } from "socket.io-client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { chatKeys, type MessagesData } from "@/hooks/useChatQueries";
import { useAuthStore } from "@/store/useAuthStore";
import useChatStore from "@/store/useChatStore";
import type { Chat, Message } from "@/types/chat";
import useRealtimeChat from "./useRealtimeChat";

type Listener = (...args: unknown[]) => void;

class FakeSocket {
	connected: boolean;
	private listeners = new Map<string, Set<Listener>>();

	constructor(connected = true) {
		this.connected = connected;
	}

	on(event: string, callback: Listener) {
		const set = this.listeners.get(event) ?? new Set<Listener>();
		set.add(callback);
		this.listeners.set(event, set);
		return this;
	}

	off(event: string, callback: Listener) {
		this.listeners.get(event)?.delete(callback);
		return this;
	}

	emit(event: string, ...args: unknown[]) {
		for (const callback of [...(this.listeners.get(event) ?? [])]) {
			callback(...args);
		}
	}
}

const demoUser = {
	_id: "me",
	firstName: "Demo",
	lastName: "User",
	email: "demo@threadx.app",
	picture: "",
	authProvider: "email" as const,
	isDemo: false,
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
};

const chat: Chat = {
	id: "conv-1",
	type: "direct",
	name: "Ada",
	image: "",
	message: "",
	unread: 0,
	typing: false,
	isPinned: false,
	lastUpdated: "",
	lastUpdatedTimestamp: 0,
	partnerId: "user-2",
};

const message = (overrides: Partial<Message> = {}): Message => ({
	_id: "m-1",
	senderId: "user-2",
	receiverId: "me",
	conversationId: "conv-1",
	text: "Hello",
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
	...overrides,
});

let queryClient: QueryClient;
let wrapper: ({ children }: { children: ReactNode }) => ReactNode;
let visibility: DocumentVisibilityState = "visible";

const setVisibility = (next: DocumentVisibilityState) => {
	visibility = next;
};

const seedMessages = (key: string, messages: Message[]) => {
	queryClient.setQueryData<MessagesData>(chatKeys.messages(key), {
		pages: [{ messages, hasMore: false, lastReadAt: null }],
		pageParams: [undefined],
	});
};

const renderRealtime = (socket: FakeSocket) => {
	useAuthStore.setState({
		user: demoUser,
		isAuthenticated: true,
		socket: socket as unknown as Socket,
	});
	return renderHook(() => useRealtimeChat(), { wrapper });
};

beforeEach(() => {
	vi.clearAllMocks();
	visibility = "visible";
	Object.defineProperty(document, "visibilityState", {
		configurable: true,
		get: () => visibility,
	});
	queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	wrapper = ({ children }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);
	useAuthStore.setState({ user: demoUser, isAuthenticated: true, socket: null });
	useChatStore.setState({
		selectedChat: null,
		activeChatId: undefined,
		replyingTo: null,
	});
});

afterAll(() => {
	delete (document as unknown as Record<string, unknown>).visibilityState;
});

describe("useRealtimeChat cache reconciliation", () => {
	it("patches edited messages and the active reply target", () => {
		const original = message({ _id: "m-edit", text: "Before" });
		queryClient.setQueryData<Chat[]>(chatKeys.chats, [chat]);
		seedMessages("conv-1", [original]);
		useChatStore.setState({
			selectedChat: chat,
			activeChatId: "conv-1",
			replyingTo: original,
		});
		const socket = new FakeSocket();
		renderRealtime(socket);

		act(() => {
			socket.emit("messageEdited", {
				messageId: "m-edit",
				conversationId: "conv-1",
				text: "After",
				editedAt: "2026-01-02T00:00:00.000Z",
			});
		});

		expect(
			queryClient.getQueryData<MessagesData>(chatKeys.messages("conv-1"))
				?.pages[0]?.messages[0],
		).toMatchObject({
			text: "After",
			editedAt: "2026-01-02T00:00:00.000Z",
		});
		expect(useChatStore.getState().replyingTo).toMatchObject({
			_id: "m-edit",
			text: "After",
			editedAt: "2026-01-02T00:00:00.000Z",
		});
	});

	it("appends a live message to an open contact-start cache and isolates other chats", () => {
		const synthetic: Chat = { ...chat, id: "user-9", partnerId: "user-9" };
		queryClient.setQueryData<Chat[]>(chatKeys.chats, []);
		seedMessages("user-9", [message({ _id: "old-contact" })]);
		seedMessages("conv-1", [message({ _id: "old-open" })]);
		useChatStore.setState({
			selectedChat: synthetic,
			activeChatId: "user-9",
			replyingTo: null,
		});
		const socket = new FakeSocket();
		renderRealtime(socket);

		act(() => {
			socket.emit(
				"newMessage",
				message({
					_id: "live-contact",
					conversationId: "conv-new",
					senderId: "user-9",
					text: "New chat",
				}),
			);
			socket.emit(
				"newMessage",
				message({
					_id: "live-other",
					conversationId: "conv-1",
					senderId: "user-2",
					text: "Elsewhere",
				}),
			);
		});

		expect(
			queryClient
				.getQueryData<MessagesData>(chatKeys.messages("user-9"))
				?.pages[0]?.messages.map((m) => m._id),
		).toEqual(["old-contact", "live-contact"]);
		// The unrelated live message must not be appended to the synthetic cache.
		expect(
			queryClient
				.getQueryData<MessagesData>(chatKeys.messages("user-9"))
				?.pages[0]?.messages.some((m) => m._id === "live-other"),
		).toBe(false);
	});

	it("does not append another conversation's message into the active chat cache", () => {
		const otherChat: Chat = {
			...chat,
			id: "conv-2",
			partnerId: "user-3",
			name: "Other",
		};
		queryClient.setQueryData<Chat[]>(chatKeys.chats, [chat, otherChat]);
		seedMessages("conv-1", [message({ _id: "open-old" })]);
		seedMessages("conv-2", [message({ _id: "other-old", conversationId: "conv-2" })]);
		useChatStore.setState({
			selectedChat: chat,
			activeChatId: "conv-1",
			replyingTo: null,
		});
		const socket = new FakeSocket();
		renderRealtime(socket);

		act(() => {
			socket.emit(
				"newMessage",
				message({
					_id: "other-live",
					conversationId: "conv-2",
					senderId: "user-3",
					receiverId: "me",
				}),
			);
		});

		expect(
			queryClient
				.getQueryData<MessagesData>(chatKeys.messages("conv-1"))
				?.pages[0]?.messages.map((m) => m._id),
		).toEqual(["open-old"]);
		expect(
			queryClient
				.getQueryData<MessagesData>(chatKeys.messages("conv-2"))
				?.pages[0]?.messages.map((m) => m._id),
		).toEqual(["other-old", "other-live"]);
	});

	it("suppresses unread flashes for a visible synthetic open chat but not a hidden tab", () => {
		const synthetic: Chat = { ...chat, id: "user-2", partnerId: "user-2" };
		queryClient.setQueryData<Chat[]>(chatKeys.chats, [chat]);
		useChatStore.setState({
			selectedChat: synthetic,
			activeChatId: "user-2",
			replyingTo: null,
		});
		const socket = new FakeSocket();
		renderRealtime(socket);

		act(() => {
			socket.emit("unreadUpdate", { conversationId: "conv-1", count: 4 });
		});
		expect(
			queryClient.getQueryData<Chat[]>(chatKeys.chats)?.[0]?.unread,
		).toBe(0);

		act(() => {
			socket.emit("typing:update", {
				conversationId: "conv-1",
				isTyping: true,
				senderName: "Ada",
			});
		});
		expect(
			queryClient.getQueryData<Chat[]>(chatKeys.chats)?.[0],
		).toMatchObject({ typing: true, typingUser: "Ada" });

		setVisibility("hidden");
		act(() => {
			socket.emit("unreadUpdate", { conversationId: "conv-1", count: 2 });
		});
		expect(
			queryClient.getQueryData<Chat[]>(chatKeys.chats)?.[0]?.unread,
		).toBe(2);

		act(() => {
			socket.emit("messagesRead", {
				conversationId: "conv-1",
				userId: "me",
			});
		});
		expect(
			queryClient.getQueryData<Chat[]>(chatKeys.chats)?.[0]?.unread,
		).toBe(0);
	});

	it("clears the reply target when its message is deleted", () => {
		const target = message({ _id: "m-delete" });
		seedMessages("conv-1", [target]);
		useChatStore.setState({
			selectedChat: chat,
			activeChatId: "conv-1",
			replyingTo: target,
		});
		const socket = new FakeSocket();
		renderRealtime(socket);

		act(() => {
			socket.emit("messageDeleted", {
				messageId: "m-delete",
				conversationId: "conv-1",
			});
		});

		expect(useChatStore.getState().replyingTo).toBeNull();
		expect(
			queryClient.getQueryData<MessagesData>(chatKeys.messages("conv-1"))
				?.pages[0]?.messages,
		).toHaveLength(0);
	});

	it("reconciles chats and the active conversation after a reconnect", () => {
		const socket = new FakeSocket(true);
		useChatStore.setState({
			selectedChat: chat,
			activeChatId: "conv-1",
			replyingTo: null,
		});
		renderRealtime(socket);
		const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

		act(() => {
			socket.emit("connect");
		});

		expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: chatKeys.chats });
		expect(invalidateSpy).toHaveBeenCalledWith({
			queryKey: chatKeys.messages("conv-1"),
		});
	});

	it("does not invalidate on the initial connect, only after a reconnect", () => {
		const socket = new FakeSocket(false);
		renderRealtime(socket);
		const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

		act(() => {
			socket.emit("connect");
		});
		expect(invalidateSpy).not.toHaveBeenCalled();

		act(() => {
			socket.emit("connect");
		});
		expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: chatKeys.chats });
	});
});
