import { describe, expect, it } from "vitest";
import type { Chat } from "@/types/chat";
import {
	chatMatchesConversation,
	isChatOpenForConversation,
	resolveDirectPartnerId,
} from "./chat";

const baseChat: Chat = {
	id: "conv-1",
	partnerId: "user-2",
	type: "direct",
	name: "Ada",
	image: "",
	message: "",
	unread: 0,
	typing: false,
	isPinned: false,
	lastUpdated: "",
	lastUpdatedTimestamp: 0,
};

const syntheticChat: Chat = {
	...baseChat,
	id: "user-2",
	partnerId: "user-2",
};

describe("chat conversation matching", () => {
	it("matches by conversation id or partner id and ignores nullish chats", () => {
		expect(chatMatchesConversation(baseChat, "conv-1")).toBe(true);
		expect(chatMatchesConversation(baseChat, "user-2")).toBe(true);
		expect(chatMatchesConversation(baseChat, "other")).toBe(false);
		expect(chatMatchesConversation(null, "conv-1")).toBe(false);
		expect(chatMatchesConversation(baseChat, undefined)).toBe(false);
	});

	it("treats a synthetic contact-start chat as the real open conversation", () => {
		expect(
			isChatOpenForConversation("conv-1", syntheticChat, "user-2", [baseChat]),
		).toBe(true);
		expect(
			isChatOpenForConversation("conv-1", syntheticChat, "user-2", []),
		).toBe(false);
		expect(
			isChatOpenForConversation("conv-1", baseChat, "conv-1", [baseChat]),
		).toBe(true);
		// A different open chat must not be treated as this conversation.
		expect(
			isChatOpenForConversation(
				"conv-1",
				{ ...baseChat, id: "conv-9", partnerId: "user-9" },
				"conv-9",
				[baseChat],
			),
		).toBe(false);
	});

	it("resolves the partner user id from the chat list or message direction", () => {
		expect(
			resolveDirectPartnerId(
				{ senderId: "user-3", receiverId: "me" },
				"me",
				[baseChat],
				"conv-1",
			),
		).toBe("user-2");
		expect(
			resolveDirectPartnerId({ senderId: "user-3" }, "me", [], "conv-x"),
		).toBe("user-3");
		expect(
			resolveDirectPartnerId(
				{ senderId: "me", receiverId: "user-4" },
				"me",
				[],
				"conv-x",
			),
		).toBe("user-4");
	});
});
