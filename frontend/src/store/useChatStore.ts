import { create } from "zustand";
import type { Chat, Message } from "@/types/chat";

/**
 * UI-only chat state. Server data (chats, contacts, messages) lives in
 * TanStack Query caches (see `hooks/useChatQueries.ts`).
 */
type ChatUiState = {
	activeChatId?: string;
	setActiveChatId: (id?: string) => void;
	/** Selected chat for the open conversation (also holds a synthetic entry
	 * for a contact not yet in the chat list). */
	selectedChat: Chat | null;
	setSelectedChat: (chat: Chat | null) => void;
	replyingTo: Message | null;
	setReplyingTo: (message: Message | null) => void;
	isSoundEnabled: boolean;
	toggleSound: () => void;
};

const useChatStore = create<ChatUiState>((set, get) => ({
	activeChatId: undefined,
	setActiveChatId: (activeChatId) =>
		set((state) => ({
			activeChatId,
			// A reply target belongs to the conversation it was picked in.
			replyingTo:
				state.activeChatId === activeChatId ? state.replyingTo : null,
		})),
	selectedChat: null,
	setSelectedChat: (selectedChat) => set({ selectedChat }),
	replyingTo: null,
	setReplyingTo: (replyingTo) => set({ replyingTo }),
	isSoundEnabled: localStorage.getItem("isSoundEnabled") === "true",
	toggleSound: () => {
		const next = !get().isSoundEnabled;
		localStorage.setItem("isSoundEnabled", String(next));
		set({ isSoundEnabled: next });
	},
}));

export default useChatStore;
