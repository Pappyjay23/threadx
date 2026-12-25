import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messageApi } from "@/api/message";
import useChatStore from "@/store/useChatStore";
import type { Message } from "@/types/chat";
import ChatBubble from "./ChatBubble";

vi.mock("sonner", () => ({
	toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("@/api/message", () => ({
	messageApi: {
		editMessage: vi.fn(),
		deleteMessage: vi.fn(),
		getChatPartners: vi.fn().mockResolvedValue([]),
		getContacts: vi.fn(),
		getMessagesByConversationId: vi.fn(),
		getMessagesByUserId: vi.fn(),
		sendMessage: vi.fn(),
		togglePinChat: vi.fn(),
		markAsRead: vi.fn(),
	},
}));

const defaultMatchMedia = window.matchMedia;

const mockMatchMedia = ({ mobile = false } = {}) => {
	window.matchMedia = vi.fn().mockImplementation((query: string) => ({
		matches: mobile && query.includes("max-width: 767px"),
		media: query,
		onchange: null,
		addListener: vi.fn(),
		removeListener: vi.fn(),
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
		dispatchEvent: vi.fn(),
	}));
};

let queryClient: QueryClient;
let wrapper: ({ children }: { children: ReactNode }) => ReactNode;

const baseMessage = (overrides: Partial<Message> = {}): Message => ({
	_id: "msg-1",
	senderId: "user-1",
	receiverId: "user-2",
	conversationId: "chat-1",
	text: "Original message",
	createdAt: "2026-01-01T10:00:00.000Z",
	updatedAt: "2026-01-01T10:00:00.000Z",
	...overrides,
});

const renderBubble = (
	message: Message,
	props: Partial<React.ComponentProps<typeof ChatBubble>> = {},
) =>
	render(
		<ChatBubble
			message={message}
			isSelf={message.senderId === "user-1"}
			{...props}
		/>,
		{ wrapper },
	);

beforeEach(() => {
	vi.clearAllMocks();
	mockMatchMedia();
	queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	wrapper = ({ children }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);
	useChatStore.setState({ replyingTo: null });
});

afterEach(() => {
	window.matchMedia = defaultMatchMedia;
});

describe("ChatBubble", () => {
	it("wraps long message and reply text without overflowing", () => {
		const longText = `https://example.com/${"a".repeat(220)}`;
		const longReply = `quoted-${"b".repeat(220)}`;
		const onJump = vi.fn();
		const { container } = renderBubble(
			baseMessage({
				text: longText,
				replyTo: baseMessage({
					_id: "reply-1",
					text: longReply,
					senderId: { _id: "user-2", firstName: "Ada", lastName: "M", picture: "" },
				} as Partial<Message>),
			}),
			{ onJumpToMessage: onJump },
		);

		const bubble = container.querySelector("[data-bubble='true']");
		expect(bubble).toHaveClass("min-w-0");
		expect(bubble).toHaveClass("break-words");
		const textNode = screen.getByText(longText);
		expect(textNode).toHaveClass("[overflow-wrap:anywhere]");
		const replyNode = screen.getByText(longReply);
		expect(replyNode).toHaveClass("[overflow-wrap:anywhere]");
		expect(replyNode.closest("button")).toHaveClass("min-w-0");

		fireEvent.click(replyNode.closest("button")!);
		expect(onJump).toHaveBeenCalledWith("reply-1");
	});

	it("shows an edited marker when the message was edited", () => {
		renderBubble(
			baseMessage({ editedAt: "2026-01-01T10:05:00.000Z" }),
		);
		expect(screen.getByText("(edited)")).toBeInTheDocument();
	});

	it("opens a message action sheet on mobile viewports", () => {
		mockMatchMedia({ mobile: true });
		renderBubble(baseMessage());

		fireEvent.click(screen.getByRole("button", { name: "Message options" }));

		expect(
			screen.getByRole("dialog", { name: "Message actions" }),
		).toBeInTheDocument();
		expect(screen.queryByRole("menu", { name: "Message actions" })).not.toBeInTheDocument();
	});

	it("hides Edit for image-only messages and other people's messages", () => {
		const { rerender } = renderBubble(
			baseMessage({ text: "", image: "https://res.cloudinary.com/demo/image/upload/pic.png" }),
		);
		fireEvent.click(screen.getByRole("button", { name: "Message options" }));
		expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();

		fireEvent.keyDown(window, { key: "Escape" });

		rerender(
			<ChatBubble
				message={baseMessage({ senderId: "user-2", text: "Someone else" })}
				isSelf={false}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Message options" }));
		expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
	});

	it("edits a message inline and saves with Enter", async () => {
		vi.mocked(messageApi.editMessage).mockResolvedValue(
			baseMessage({
				text: "Updated message",
				editedAt: "2026-01-01T10:05:00.000Z",
			}),
		);
		renderBubble(baseMessage());

		fireEvent.click(screen.getByRole("button", { name: "Message options" }));
		fireEvent.click(screen.getByRole("button", { name: "Edit" }));

		const editor = screen.getByLabelText("Edit message");
		expect(editor).toHaveValue("Original message");
		fireEvent.change(editor, { target: { value: "Updated message" } });
		fireEvent.keyDown(editor, { key: "Enter" });

		await waitFor(() => {
			expect(messageApi.editMessage).toHaveBeenCalledWith(
				"msg-1",
				"Updated message",
			);
		});
		await waitFor(() => {
			expect(screen.queryByLabelText("Edit message")).not.toBeInTheDocument();
		});
	});

	it("cancels inline editing on Escape without calling the API", () => {
		renderBubble(baseMessage());

		fireEvent.click(screen.getByRole("button", { name: "Message options" }));
		fireEvent.click(screen.getByRole("button", { name: "Edit" }));
		const editor = screen.getByLabelText("Edit message");
		fireEvent.change(editor, { target: { value: "Never mind" } });
		fireEvent.keyDown(editor, { key: "Escape" });

		expect(screen.queryByLabelText("Edit message")).not.toBeInTheDocument();
		expect(screen.getByText("Original message")).toBeInTheDocument();
		expect(messageApi.editMessage).not.toHaveBeenCalled();
	});

	it("shows inline edit controls for own image captions", () => {
		renderBubble(
			baseMessage({
				text: "Caption",
				image: "https://res.cloudinary.com/demo/image/upload/pic.png",
			}),
		);
		fireEvent.click(screen.getByRole("button", { name: "Message options" }));
		fireEvent.click(screen.getByRole("button", { name: "Edit" }));
		expect(screen.getByLabelText("Edit message")).toHaveValue("Caption");
		expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
	});
});
