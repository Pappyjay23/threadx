import type { Message, PopulatedSender } from "@/types/chat";
import { useDeleteMessage, useEditMessage } from "@/hooks/useChatQueries";
import useChatStore from "@/store/useChatStore";
import { useEffect, useRef, useState } from "react";
import DeleteConfirmDialog from "./DeleteConfirmDialog";
import HighlightedText from "./HighlightedText";
import ImageLightbox from "./ImageLightbox";
import MessageDropdown from "./MessageDropdown";
import LazyImage from "./LazyImage";

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_TOLERANCE = 10;
const EDIT_MAX_LENGTH = 2000;

interface ChatBubbleProps {
	message: Message;
	isSelf: boolean;
	searchQuery?: string;
	onJumpToMessage?: (messageId: string) => void | Promise<void>;
}

const ChatBubble = ({
	message,
	isSelf,
	searchQuery = "",
	onJumpToMessage,
}: ChatBubbleProps) => {
	const setReplyingTo = useChatStore((state) => state.setReplyingTo);
	const deleteMessage = useDeleteMessage();
	const editMessage = useEditMessage();
	const [lightboxOpen, setLightboxOpen] = useState(false);
	const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const [isEditing, setIsEditing] = useState(false);
	const [editDraft, setEditDraft] = useState(message.text ?? "");
	const editTextareaRef = useRef<HTMLTextAreaElement>(null);
	const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const longPressTriggeredRef = useRef(false);
	const touchStartRef = useRef<{ x: number; y: number } | null>(null);
	const suppressClickUntilRef = useRef(0);

	const cancelLongPress = () => {
		if (longPressTimerRef.current) {
			clearTimeout(longPressTimerRef.current);
			longPressTimerRef.current = null;
		}
		touchStartRef.current = null;
	};

	useEffect(() => cancelLongPress, []);

	useEffect(() => {
		if (!isEditing) return;
		const frame = window.requestAnimationFrame(() => {
			const textarea = editTextareaRef.current;
			if (!textarea) return;
			textarea.focus();
			textarea.setSelectionRange(textarea.value.length, textarea.value.length);
		});
		return () => window.cancelAnimationFrame(frame);
	}, [isEditing]);

	const handleConfirmDelete = async () => {
		try {
			await deleteMessage.mutateAsync(message._id);
		} catch {
			// Failure toast and rollback are handled by the mutation.
		}
		setConfirmDeleteOpen(false);
	};

	const scrollToMessage = (targetId: string) => {
		const element = document.getElementById(`msg-${targetId}`);
		if (element) {
			element.scrollIntoView({ behavior: "smooth", block: "center" });
			element.classList.add("highlight-pulse");
			setTimeout(() => element.classList.remove("highlight-pulse"), 2000);
		}
	};

	const handleReplyJump = () => {
		if (!message.replyTo) return;
		if (onJumpToMessage) {
			void onJumpToMessage(message.replyTo._id);
		} else {
			scrollToMessage(message.replyTo._id);
		}
	};

	const startEditing = () => {
		setEditDraft(message.text ?? "");
		setIsEditing(true);
	};

	const cancelEditing = () => {
		setIsEditing(false);
		setEditDraft(message.text ?? "");
	};

	const saveEdit = async () => {
		const trimmed = editDraft.trim();
		if (!trimmed || editMessage.isPending) return;
		if (trimmed === (message.text ?? "").trim()) {
			cancelEditing();
			return;
		}
		try {
			await editMessage.mutateAsync({ messageId: message._id, text: trimmed });
			setIsEditing(false);
		} catch {
			// Rollback + toast are handled by the mutation; keep the editor open
			// so the sender can retry or cancel.
		}
	};

	const handleEditKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			event.nativeEvent.stopImmediatePropagation?.();
			cancelEditing();
			return;
		}
		if (event.key !== "Enter" || event.shiftKey) return;
		if (event.nativeEvent.isComposing) return;
		const touchPointer =
			typeof window !== "undefined" &&
			typeof window.matchMedia === "function" &&
			window.matchMedia("(pointer: coarse)").matches;
		if (touchPointer) return;
		event.preventDefault();
		void saveEdit();
	};

	const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
		if (isEditing || event.touches.length !== 1) return;
		const target = event.target as HTMLElement;
		if (target.closest("button")) return;
		const touch = event.touches[0];
		longPressTriggeredRef.current = false;
		cancelLongPress();
		touchStartRef.current = { x: touch.clientX, y: touch.clientY };
		longPressTimerRef.current = setTimeout(() => {
			longPressTimerRef.current = null;
			touchStartRef.current = null;
			longPressTriggeredRef.current = true;
			suppressClickUntilRef.current = Date.now() + 600;
			setMenuOpen(true);
		}, LONG_PRESS_MS);
	};

	const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
		if (!touchStartRef.current || event.touches.length !== 1) return;
		const touch = event.touches[0];
		const dx = touch.clientX - touchStartRef.current.x;
		const dy = touch.clientY - touchStartRef.current.y;
		if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE) cancelLongPress();
	};

	const handleTouchEnd = () => {
		if (longPressTriggeredRef.current) {
			longPressTriggeredRef.current = false;
			suppressClickUntilRef.current = Date.now() + 600;
		}
		cancelLongPress();
	};

	const handleClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
		if (Date.now() < suppressClickUntilRef.current) {
			suppressClickUntilRef.current = 0;
			event.preventDefault();
			event.stopPropagation();
		}
	};

	const sender = message.senderId as unknown as PopulatedSender;
	const senderName = isSelf
		? "Me"
		: sender?.firstName
			? `${sender.firstName}${sender.lastName ? ` ${sender.lastName}` : ""}`
			: "User";

	const timestamp = new Date(message.createdAt).toLocaleTimeString([], {
		hour: "2-digit",
		minute: "2-digit",
	});
	const canEdit = isSelf && Boolean(message.text?.trim());
	const canSaveEdit =
		Boolean(editDraft.trim()) &&
		editDraft.trim() !== (message.text ?? "").trim() &&
		!editMessage.isPending;
	const editRows = Math.min(6, Math.max(2, editDraft.split("\n").length));

	return (
		<>
			<div
				id={`msg-${message._id}`}
				onTouchStart={handleTouchStart}
				onTouchMove={handleTouchMove}
				onTouchEnd={handleTouchEnd}
				onTouchCancel={handleTouchEnd}
				onClickCapture={handleClickCapture}
				className={`flex w-full ${isSelf ? "justify-end" : "justify-start"} mb-3 px-2 transition-colors duration-500`}>
				<div
					className={`min-w-0 max-w-[85%] md:max-w-[70%] group relative flex items-start gap-2 ${isSelf ? "flex-row-reverse" : "flex-row"}`}>
					<div className='flex-1 min-w-0'>
						<p
							className={`text-[10px] font-light text-white/40 mb-1 ${isSelf ? "text-right mr-1" : "text-left ml-1"} capitalize truncate`}>
							{senderName}
						</p>

						<div
							data-bubble='true'
							className={`min-w-0 max-w-[min(20rem,100%)] text-xs shadow-lg overflow-hidden flex flex-col break-words [overflow-wrap:anywhere] ${
								isEditing ? "w-64" : ""
							} ${
								isSelf
									? "bg-primary/60 text-white rounded-t-lg rounded-bl-lg"
									: "text-white/80 rounded-t-lg rounded-br-lg bg-secondary border border-primary/10"
							}`}>
							{/* Reply Preview */}
							{message.replyTo && (
								<button
									type='button'
									onClick={handleReplyJump}
									className='mx-2 mt-2 mb-1 p-2 rounded bg-black/20 border-l-4 border-primary/50 cursor-pointer hover:bg-black/30 transition-colors flex flex-col gap-1 min-w-0 text-left'>
									<span className='block text-[10px] font-bold text-primary/90 capitalize truncate max-w-full'>
										{typeof message.replyTo.senderId === "object"
											? (message.replyTo.senderId as PopulatedSender).firstName
											: "User"}
									</span>
									<span className='block text-[10px] text-white/60 line-clamp-2 italic break-words [overflow-wrap:anywhere]'>
										{message.replyTo.text ||
											(message.replyTo.image ? "📷 Image" : "Message")}
									</span>
								</button>
							)}

							{message.image && (
								<LazyImage
									src={message.image}
									alt='Shared image'
									onClick={() => setLightboxOpen(true)}
									className='w-full max-w-xs rounded-sm cursor-zoom-in transition-opacity duration-200 hover:opacity-90 select-none'
								/>
							)}
							{isEditing ? (
								<div
									className={`p-2 min-w-0 ${message.image ? "border-t border-white/10" : ""}`}>
									<textarea
										ref={editTextareaRef}
										value={editDraft}
										rows={editRows}
										maxLength={EDIT_MAX_LENGTH}
										aria-label='Edit message'
										onChange={(event) => setEditDraft(event.target.value)}
										onKeyDown={handleEditKeyDown}
										className='w-full min-w-0 resize-none overflow-y-auto max-h-32 rounded-md bg-black/20 border border-white/20 px-2 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none focus:border-primary/70'
									/>
									<div className='mt-1.5 flex items-center justify-end gap-1.5'>
										<span className='mr-auto text-[10px] text-white/40'>
											{editDraft.trim().length}/{EDIT_MAX_LENGTH}
										</span>
										<button
											type='button'
											onClick={cancelEditing}
											disabled={editMessage.isPending}
											className='px-2 py-1 rounded-md text-[10px] text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40'>
											Cancel
										</button>
										<button
											type='button'
											onClick={() => void saveEdit()}
											disabled={!canSaveEdit}
											className='px-2.5 py-1 rounded-md text-[10px] font-semibold bg-primary/80 text-white hover:bg-primary transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default'>
											{editMessage.isPending ? "Saving..." : "Save"}
										</button>
									</div>
								</div>
							) : (
								message.text && (
									<div
										className={`py-2 px-4 font-light select-text min-w-0 break-words [overflow-wrap:anywhere] ${
											message.image ? "border-t border-white/10" : ""
										}`}>
										<HighlightedText text={message.text} query={searchQuery} />
									</div>
								)
							)}
						</div>

						<span
							className={`block text-[10px] text-foreground/80 mt-1 ${isSelf ? "text-right mr-1" : "text-left ml-1"}`}>
							{timestamp}
							{message.editedAt && (
								<span
									title={`Edited ${new Date(message.editedAt).toLocaleString()}`}
									className='ml-1 text-foreground/50'>
									(edited)
								</span>
							)}
						</span>
					</div>

					{!isEditing && (
						<MessageDropdown
							message={message.text}
							isSelf={isSelf}
							onDelete={() => setConfirmDeleteOpen(true)}
							onReply={() => setReplyingTo(message)}
							onEdit={startEditing}
							canEdit={canEdit}
							open={menuOpen}
							onOpenChange={setMenuOpen}
						/>
					)}
				</div>
			</div>

			{message.image && (
				<ImageLightbox
					src={message.image}
					isOpen={lightboxOpen}
					onClose={() => setLightboxOpen(false)}
				/>
			)}

			<DeleteConfirmDialog
				isOpen={confirmDeleteOpen}
				onConfirm={handleConfirmDelete}
				onCancel={() => setConfirmDeleteOpen(false)}
			/>
		</>
	);
};

export default ChatBubble;
