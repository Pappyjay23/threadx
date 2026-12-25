import { beforeEach, describe, expect, it } from "vitest";
import useChatStore from "./useChatStore";

beforeEach(() => {
	localStorage.clear();
	useChatStore.setState({
		activeChatId: undefined,
		selectedChat: null,
		replyingTo: null,
		isSoundEnabled: false,
	});
});

describe("chat UI store", () => {
	it("toggles sound preference and persists it", () => {
		expect(useChatStore.getState().isSoundEnabled).toBe(false);

		useChatStore.getState().toggleSound();
		expect(useChatStore.getState().isSoundEnabled).toBe(true);
		expect(localStorage.getItem("isSoundEnabled")).toBe("true");

		useChatStore.getState().toggleSound();
		expect(useChatStore.getState().isSoundEnabled).toBe(false);
		expect(localStorage.getItem("isSoundEnabled")).toBe("false");
	});

	it("tracks the active chat, selected chat and reply target", () => {
		useChatStore.getState().setActiveChatId("chat-1");
		expect(useChatStore.getState().activeChatId).toBe("chat-1");

		useChatStore.getState().setReplyingTo({
			_id: "message-1",
			senderId: "user-1",
			conversationId: "chat-1",
			text: "Original",
			createdAt: "2026-01-01T00:00:00.000Z",
			updatedAt: "2026-01-01T00:00:00.000Z",
		});
		expect(useChatStore.getState().replyingTo?._id).toBe("message-1");

		useChatStore.getState().setActiveChatId(undefined);
		useChatStore.getState().setReplyingTo(null);
		expect(useChatStore.getState().activeChatId).toBeUndefined();
		expect(useChatStore.getState().replyingTo).toBeNull();
	});

	it("clears the reply target when switching chats but keeps it on reselect", () => {
		useChatStore.getState().setActiveChatId("chat-1");
		useChatStore.getState().setReplyingTo({
			_id: "message-1",
			senderId: "user-1",
			conversationId: "chat-1",
			text: "Original",
			createdAt: "2026-01-01T00:00:00.000Z",
			updatedAt: "2026-01-01T00:00:00.000Z",
		});

		useChatStore.getState().setActiveChatId("chat-1");
		expect(useChatStore.getState().replyingTo?._id).toBe("message-1");

		useChatStore.getState().setActiveChatId("chat-2");
		expect(useChatStore.getState().activeChatId).toBe("chat-2");
		expect(useChatStore.getState().replyingTo).toBeNull();
	});
});
