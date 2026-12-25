import { useAuthStore } from "@/store/useAuthStore";
import {
	useChatsQuery,
	useMarkAsRead,
	useMessagesQuery,
	useSendMessage,
} from "@/hooks/useChatQueries";
import useChatStore from "@/store/useChatStore";
import { useEffect, useRef, useState } from "react";
import { FiArrowDown, FiMessageSquare, FiSearch, FiX } from "react-icons/fi";
import { IoCloseOutline } from "react-icons/io5";
import { toast } from "sonner";
import { chatMatchesConversation } from "@/utils/chat";
import EmptyState from "../shared/EmptyState";
import ChatBubble from "./ChatBubble";
import ChatInput from "./ChatInput";
import ChatProfilePanel from "./ChatProfilePanel";
import MessageSkeletonLoader from "./MessageSkeletonLoader";
import PresenceAvatar from "./PresenceAvatar";
import DateSeparator from "./DateSeparator";
import { getDateLabel } from "@/utils/helpers";
import ChatContextMenu from "./ChatContextMenu";
import type { PopulatedSender } from "@/types/chat";

interface ChatActiveAreaProps {
	chatId?: string;
	onCloseChat: () => void;
	onOpenHeaderProfile: () => void;
}

const ChatActiveArea = ({ chatId, onCloseChat }: ChatActiveAreaProps) => {
	const storedSelectedChat = useChatStore((state) => state.selectedChat);
	const setReplyingTo = useChatStore((state) => state.setReplyingTo);
	const { user, onlineUsers } = useAuthStore();

	const { data: chats = [] } = useChatsQuery();
	// Prefer the live chat-list entry (keeps group members/typing fresh) and
	// fall back to the synthetic entry created when starting from a contact.
	const selectedChat =
		chats.find((chat) => chatMatchesConversation(chat, chatId)) ??
		(chatMatchesConversation(storedSelectedChat, chatId)
			? storedSelectedChat
			: null);

	const {
		messages,
		lastReadAt,
		hasMore: messagesHasMore,
		isLoading: isMessagesLoading,
		isLoadingMore: isLoadingMoreMessages,
		loadMore,
	} = useMessagesQuery(chatId);
	// `mutate` is referentially stable; the mutation object itself changes
	// every render and must never be an effect dependency.
	const markAsRead = useMarkAsRead().mutate;
	const sendMessage = useSendMessage(chatId);

	const isDirect = selectedChat?.type === "direct";
	const isOnline =
		isDirect &&
		selectedChat?.partnerId &&
		onlineUsers.includes(selectedChat.partnerId);

	const activeChat = chats.find((c) => chatMatchesConversation(c, chatId));
	const isTyping = activeChat?.typing;

	const [showProfile, setShowProfile] = useState(false);
	const [isSearchOpen, setIsSearchOpen] = useState(false);
	const [messageSearch, setMessageSearch] = useState("");
	const [contextMenu, setContextMenu] = useState<{
		top: number;
		left: number;
	} | null>(null);
	const [showScrollButton, setShowScrollButton] = useState(false);
	// Keyed by chat id so cached chats never inherit the previous chat's scroll
	// state when switching conversations.
	const [initialScrolledChatId, setInitialScrolledChatId] = useState<
		string | null
	>(null);
	const hasInitialScrolled = Boolean(chatId) && initialScrolledChatId === chatId;
	const [isTabVisible, setIsTabVisible] = useState(
		() =>
			typeof document === "undefined" ||
			document.visibilityState !== "hidden",
	);

	const scrollContainerRef = useRef<HTMLDivElement>(null);
	const messageEndRef = useRef<HTMLDivElement>(null);
	const topSentinelRef = useRef<HTMLDivElement>(null);
	const searchInputRef = useRef<HTMLInputElement>(null);
	const unreadDividerIndex = useRef<number | null>(null);
	const jumpInProgressRef = useRef(false);
	const workspaceLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
		null,
	);
	const workspaceTouchStartRef = useRef<{ x: number; y: number } | null>(null);

	useEffect(() => {
		const handleVisibilityChange = () => {
			setIsTabVisible(document.visibilityState !== "hidden");
		};
		document.addEventListener("visibilitychange", handleVisibilityChange);
		return () =>
			document.removeEventListener("visibilitychange", handleVisibilityChange);
	}, []);

	useEffect(
		() => () => {
			if (workspaceLongPressTimerRef.current) {
				clearTimeout(workspaceLongPressTimerRef.current);
			}
		},
		[],
	);

	// Calculate unread divider index (first unread message FROM THE OTHER PERSON)
	useEffect(() => {
		if (!lastReadAt || messages.length === 0) {
			unreadDividerIndex.current = null;
			return;
		}

		const firstUnreadIndex = messages.findIndex(
			(msg) =>
				new Date(msg.createdAt) > new Date(lastReadAt) &&
				msg.senderId !== user?._id,
		);
		unreadDividerIndex.current =
			firstUnreadIndex >= 0 ? firstUnreadIndex : null;
	}, [messages, lastReadAt, user?._id]);

	const handleWorkspaceContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
		const target = e.target as HTMLElement;
		const bubbleElement = target.closest("[data-bubble='true']");

		if (bubbleElement) {
			return;
		}

		e.preventDefault();
		e.stopPropagation();
		setContextMenu({ top: e.clientY, left: e.clientX });
	};

	const cancelWorkspaceLongPress = () => {
		if (workspaceLongPressTimerRef.current) {
			clearTimeout(workspaceLongPressTimerRef.current);
			workspaceLongPressTimerRef.current = null;
		}
		workspaceTouchStartRef.current = null;
	};

	const handleWorkspaceTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
		const target = e.target as HTMLElement;
		if (target.closest("[data-bubble='true']") || e.touches.length !== 1) {
			return;
		}
		const touch = e.touches[0];
		cancelWorkspaceLongPress();
		workspaceTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
		workspaceLongPressTimerRef.current = setTimeout(() => {
			workspaceLongPressTimerRef.current = null;
			workspaceTouchStartRef.current = null;
			setContextMenu({ top: touch.clientY, left: touch.clientX });
		}, 500);
	};

	const handleWorkspaceTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
		if (!workspaceTouchStartRef.current || e.touches.length !== 1) return;
		const touch = e.touches[0];
		const dx = touch.clientX - workspaceTouchStartRef.current.x;
		const dy = touch.clientY - workspaceTouchStartRef.current.y;
		if (Math.hypot(dx, dy) > 10) cancelWorkspaceLongPress();
	};

	useEffect(() => {
		if (chatId) {
			setInitialScrolledChatId(null);
			setShowProfile(false);
			setIsSearchOpen(false);
			setMessageSearch("");
			setShowScrollButton(false);
			setContextMenu(null);
			setReplyingTo(null);
		}
	}, [chatId, setReplyingTo]);

	// Mark as read AFTER messages are loaded and scrolled, but only while the
	// tab is visible. Background tabs keep unread counts honest until the user
	// returns, which re-runs this effect.
	useEffect(() => {
		if (
			chatId &&
			isTabVisible &&
			!isMessagesLoading &&
			messages.length > 0 &&
			hasInitialScrolled
		) {
			const timer = setTimeout(() => {
				markAsRead(chatId);
			}, 500);
			return () => clearTimeout(timer);
		}
	}, [
		chatId,
		isTabVisible,
		isMessagesLoading,
		messages.length,
		hasInitialScrolled,
		markAsRead,
	]);

	// Detect scroll position for the "scroll to bottom" button
	useEffect(() => {
		const container = scrollContainerRef.current;
		if (!container) return;

		const handleScroll = () => {
			const distanceFromBottom =
				container.scrollHeight - container.scrollTop - container.clientHeight;
			setShowScrollButton(distanceFromBottom > 200);
		};

		handleScroll();

		container.addEventListener("scroll", handleScroll, { passive: true });
		return () => container.removeEventListener("scroll", handleScroll);
	}, [messages]);

	const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
		messageEndRef.current?.scrollIntoView({ behavior });
	};

	// Scroll logic
	useEffect(() => {
		if (!messageEndRef.current || messages.length === 0) return;

		const container = scrollContainerRef.current;
		if (!container) return;

		// If this is a socket update (not initial load), handle it separately
		if (hasInitialScrolled) {
			const distanceFromBottom =
				container.scrollHeight - container.scrollTop - container.clientHeight;

			if (distanceFromBottom < 100) {
				scrollToBottom("smooth");
			}
			return;
		}

		// Initial load — wait for DOM to render
		const chatIdAtSchedule = chatId;
		const timer = window.setTimeout(() => {
			if (!container || scrollContainerRef.current !== container) return;

			const markScrolled = () => {
				if (chatIdAtSchedule) setInitialScrolledChatId(chatIdAtSchedule);
			};

			if (lastReadAt) {
				let lastReadMessageIndex = -1;

				for (let i = 0; i < messages.length; i++) {
					const msg = messages[i];
					if (
						new Date(msg.createdAt) > new Date(lastReadAt) &&
						msg.senderId !== user?._id
					) {
						lastReadMessageIndex = i - 1;
						break;
					}
				}

				if (lastReadMessageIndex >= 0) {
					const messageElements = container.querySelectorAll(
						'[data-bubble="true"]',
					);
					const targetElement = messageElements[lastReadMessageIndex];
					if (targetElement) {
						targetElement.scrollIntoView({
							behavior: "instant",
							block: "start",
						});
						markScrolled();
						return;
					}
				} else if (lastReadMessageIndex === -1) {
					const hasUnreadFromOther = messages.some(
						(msg) =>
							new Date(msg.createdAt) > new Date(lastReadAt) &&
							msg.senderId !== user?._id,
					);
					if (hasUnreadFromOther) {
						container.scrollTop = 0;
						markScrolled();
						return;
					}
				}
			}

			scrollToBottom("instant");
			markScrolled();
		}, 100);
		return () => window.clearTimeout(timer);
	}, [messages, chatId, hasInitialScrolled, lastReadAt, user?._id]);

	const handleJumpToMessage = async (targetId: string) => {
		if (jumpInProgressRef.current) return;
		jumpInProgressRef.current = true;

		const findAndScroll = () => {
			const element = document.getElementById(`msg-${targetId}`);
			if (!element) return false;
			element.scrollIntoView({ behavior: "smooth", block: "center" });
			element.classList.add("highlight-pulse");
			window.setTimeout(() => element.classList.remove("highlight-pulse"), 2000);
			return true;
		};

		try {
			if (messageSearch.trim()) {
				setMessageSearch("");
				await new Promise<void>((resolve) =>
					window.requestAnimationFrame(() => resolve()),
				);
				await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
			}
			if (findAndScroll()) return;

			let attempts = 0;
			while (messagesHasMore && attempts < 10) {
				attempts++;
				try {
					await loadMore();
				} catch {
					break;
				}
				await new Promise<void>((resolve) =>
					window.requestAnimationFrame(() => resolve()),
				);
				await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
				if (findAndScroll()) return;
			}

			toast.info(
				"That message isn't loaded yet. Scroll up to load older messages.",
			);
		} finally {
			jumpInProgressRef.current = false;
		}
	};

	// Load older messages when top sentinel is visible
	useEffect(() => {
		if (!topSentinelRef.current) return;

		const observer = new IntersectionObserver(
			async (entries) => {
				if (
					!entries[0].isIntersecting ||
					!messagesHasMore ||
					isLoadingMoreMessages
				)
					return;

				const container = scrollContainerRef.current;
				const prevScrollHeight = container?.scrollHeight ?? 0;

				await loadMore();

				requestAnimationFrame(() => {
					if (container) {
						container.scrollTop += container.scrollHeight - prevScrollHeight;
					}
				});
			},
			{ threshold: 0.1 },
		);

		observer.observe(topSentinelRef.current);
		return () => observer.disconnect();
	}, [chatId, messagesHasMore, isLoadingMoreMessages, loadMore]);

	// Focus search input when opened
	useEffect(() => {
		if (isSearchOpen) {
			const timer = setTimeout(() => searchInputRef.current?.focus(), 50);
			return () => clearTimeout(timer);
		}
	}, [isSearchOpen]);

	const filteredMessages = messageSearch.trim()
		? messages.filter((msg) =>
				msg.text?.toLowerCase().includes(messageSearch.toLowerCase()),
			)
		: messages;

	if (!chatId) {
		return (
			<div className='hidden md:flex flex-1 items-center justify-center p-6'>
				<EmptyState
					icon={<FiMessageSquare className='text-5xl' />}
					title='No conversation selected'
					description='Choose a chat from the list or start a new conversation to see messages here.'
					className='max-w-md'
				/>
			</div>
		);
	}

	return (
		<div className='flex-1 min-w-0 flex-col bg-workspace-noise h-full relative flex z-20 overflow-hidden'>
			<div className='border-b border-primary/10 backdrop-blur-md'>
				<div className='p-4 flex items-center justify-between gap-3'>
					<button
						type='button'
						className='flex items-center gap-3 cursor-pointer group min-w-0 flex-1 text-left'
						aria-label='Open conversation details'
						onClick={() => setShowProfile(true)}>
						<PresenceAvatar
							isOnline={!!isOnline}
							size='md'
							src={selectedChat?.image}
							name={selectedChat?.name}
						/>
						<div className='min-w-0'>
							<p className='text-sm font-semibold text-white/90 group-hover:text-primary/90 transition-colors duration-300 mb-1 capitalize truncate'>
								{selectedChat?.name ??
									(isDirect ? "ThreadX User" : "ThreadX Group")}
							</p>
							<span
								className={`text-[10px] ${
									isTyping
										? "text-primary italic animate-pulse"
										: isOnline
											? "text-[#10b981]"
											: "text-white/40"
								} font-light tracking-wide truncate max-w-50 block capitalize`}>
								{isTyping
									? "Typing..."
									: isDirect
										? isOnline
											? "Online"
											: "Offline"
										: selectedChat?.members
												?.map((m) => m.name.split(" ")[0])
												.join(", ") || "Group"}
							</span>
						</div>
					</button>

					<div className='flex items-center gap-1 md:gap-2 shrink-0'>
						<button
							type='button'
							aria-label='Search messages'
							aria-expanded={isSearchOpen}
							onClick={() => {
								setIsSearchOpen((prev) => !prev);
								if (isSearchOpen) setMessageSearch("");
							}}
							className={`p-2 border rounded-full transition-all duration-300 ease-in-out cursor-pointer shrink-0 ${
								isSearchOpen
									? "text-[#a286f7] border-[#7556d3]/50 bg-[#7556d3]/10"
									: "text-foreground border-transparent hover:border-primary/50 hover:bg-white/5"
							}`}>
							<FiSearch className='text-xs md:text-sm' />
						</button>

						<button
							type='button'
							aria-label='Close conversation'
							onClick={onCloseChat}
							className='p-2 text-foreground border border-transparent hover:border-primary/50 rounded-full hover:bg-white/5 transition-all duration-500 ease-in-out cursor-pointer shrink-0'>
							<FiX className='text-xs md:text-sm' />
						</button>
					</div>
				</div>

				{/* Search bar below header */}
				<div
					className={`overflow-hidden transition-all duration-300 ease-in-out ml-auto ${
						isSearchOpen
							? "max-h-14 opacity-100 pb-3 w-64"
							: "max-h-0 opacity-0 pb-0 w-64 pointer-events-none"
					}`}>
					<div className='relative flex items-center px-4'>
						<FiSearch className='absolute left-7 h-3.5 w-3.5 text-foreground/40 shrink-0' />
						<input
							ref={searchInputRef}
							value={messageSearch}
							onChange={(e) => setMessageSearch(e.target.value)}
							placeholder='Search messages...'
							aria-label='Search messages'
							className='w-full bg-white/5 border border-primary/20 rounded-full py-1.5 pl-8 pr-8 text-[10px] md:text-xs text-white/80 placeholder:text-foreground/30 focus:outline-none focus:border-primary/50 transition-colors'
						/>
						{messageSearch && (
							<button
								type='button'
								aria-label='Clear message search'
								onClick={() => setMessageSearch("")}
								className='absolute right-7 text-foreground/40 hover:text-white transition-colors cursor-pointer'>
								<IoCloseOutline className='text-sm' />
							</button>
						)}
					</div>
				</div>
			</div>

			{/* Messages Viewport */}
			<div
				ref={scrollContainerRef}
				role='log'
				aria-label='Messages'
				onContextMenu={handleWorkspaceContextMenu}
				onTouchStart={handleWorkspaceTouchStart}
				onTouchMove={handleWorkspaceTouchMove}
				onTouchEnd={cancelWorkspaceLongPress}
				onTouchCancel={cancelWorkspaceLongPress}
				className='flex-1 overflow-y-auto p-4 space-y-1 relative'>
				<div ref={topSentinelRef} className='py-1'>
					{isLoadingMoreMessages && (
						<div className='flex justify-center py-2'>
							<span className='text-xs text-foreground/50'>
								Loading older messages...
							</span>
						</div>
					)}
				</div>

				{isMessagesLoading ? (
					<MessageSkeletonLoader />
				) : filteredMessages.length > 0 ? (
					filteredMessages.map((msg, index) => {
						const msgDate = msg?.createdAt ? new Date(msg.createdAt) : null;
						const prevMsg = filteredMessages[index - 1];
						const prevDate = prevMsg?.createdAt
							? new Date(prevMsg.createdAt)
							: null;

						const showDateSeparator =
							msgDate &&
							(!prevDate || msgDate.toDateString() !== prevDate.toDateString());

						const showUnreadDivider =
							!messageSearch.trim() &&
							unreadDividerIndex.current !== null &&
							index === unreadDividerIndex.current;

						return (
							<div key={msg?._id}>
								{showDateSeparator && (
									<DateSeparator label={getDateLabel(msgDate)} />
								)}
								{showUnreadDivider && (
									<div className='flex items-center gap-3 my-4'>
										<div className='flex-1 h-px bg-primary/30' />
										<span className='text-[10px] font-semibold text-primary uppercase tracking-wider whitespace-nowrap'>
											New messages
										</span>
										<div className='flex-1 h-px bg-primary/30' />
									</div>
								)}
								<ChatBubble
									message={msg}
									isSelf={
										typeof msg.senderId === "string"
											? msg.senderId === user?._id
											: (msg.senderId as PopulatedSender)?._id === user?._id
									}
									searchQuery={messageSearch}
									onJumpToMessage={handleJumpToMessage}
								/>
							</div>
						);
					})
				) : (
					<div className='h-full flex items-center justify-center'>
						<EmptyState
							icon={<FiMessageSquare className='text-5xl' />}
							title={
								messageSearch
									? "No messages match your search."
									: "No messages yet"
							}
							description={
								messageSearch
									? "Try a different search term."
									: "Start a conversation by sending a message"
							}
							className='max-w-md'
						/>
					</div>
				)}

				{isTyping && (
					<div className={`flex w-full justify-start mb-3 px-2`}>
						<div className='max-w-[85%] md:max-w-[70%] group relative flex items-start gap-2 flex-row'>
							<div className='flex-1'>
								<p className='text-[10px] font-light text-white/60 mb-1 text-left ml-1 capitalize'>
									{activeChat?.typingUser ||
										(isDirect ? (selectedChat?.name ?? "User") : "Someone")}
								</p>

								<div className='w-17 shadow-lg text-white/80 rounded-t-lg rounded-br-lg bg-secondary border border-primary/10'>
									<div className='py-2 px-4 flex items-center justify-center gap-1.5'>
										<span
											className='w-1.5 h-1.5 bg-primary/60 rounded-full animate-typing-bounce'
											style={{ animationDelay: "0ms" }}
										/>
										<span
											className='w-1.5 h-1.5 bg-primary/60 rounded-full animate-typing-bounce'
											style={{ animationDelay: "150ms" }}
										/>
										<span
											className='w-1.5 h-1.5 bg-primary/60 rounded-full animate-typing-bounce'
											style={{ animationDelay: "300ms" }}
										/>
									</div>
								</div>
							</div>

							<div className='w-6 shrink-0' />
						</div>
					</div>
				)}

				<div ref={messageEndRef} />
			</div>

			{showScrollButton && (
				<button
					onClick={() => scrollToBottom()}
					className='absolute bottom-20 left-1/2 -translate-x-1/2 p-2 bg-primary/90 hover:bg-primary text-white rounded-full shadow-lg shadow-primary/20 transition-all duration-200 cursor-pointer z-50 animate-fade-in'
					aria-label='Scroll to bottom'>
					<FiArrowDown className='text-sm' />
				</button>
			)}

			<ChatInput
				onSendMessage={(text, imageFile, imagePreview) => {
					const tempId = `temp-${Date.now()}`;
					// Read before ChatInput clears the reply target right after this call.
					const replyingTo = useChatStore.getState().replyingTo;
					void sendMessage
						.mutateAsync({
							text,
							imageFile,
							imagePreview,
							replyTo: replyingTo,
							tempId,
						})
						.catch(() => {
							// Failure toast is handled inside the mutation.
						});
				}}
			/>

			<ChatProfilePanel
				isOpen={showProfile}
				onClose={() => setShowProfile(false)}
				chat={selectedChat}
			/>

			<ChatContextMenu
				position={contextMenu}
				onSearchMessages={() => setIsSearchOpen(true)}
				onCloseChat={onCloseChat}
				onClose={() => setContextMenu(null)}
			/>
		</div>
	);
};

export default ChatActiveArea;
