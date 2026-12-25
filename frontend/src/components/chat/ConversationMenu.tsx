import type { RefObject } from "react";
import { FiCheckCircle, FiTrash2 } from "react-icons/fi";
import { BsPin, BsPinFill } from "react-icons/bs";
import BottomSheet from "@/components/ui/BottomSheet";
import FloatingMenu from "@/components/ui/FloatingMenu";
import { useMediaQuery } from "@/hooks/useMediaQuery";

interface ConversationMenuProps {
	chatId: string;
	chatName?: string;
	isPinned: boolean;
	hasUnread: boolean;
	isGroup?: boolean;
	open: boolean;
	anchorRef?: RefObject<HTMLElement | null>;
	anchorPoint?: { x: number; y: number } | null;
	onClose: () => void;
	onPinToggle: (chatId: string) => void;
	onMarkRead: (chatId: string) => void;
	onDelete?: (chatId: string) => void;
}

const actionClass =
	"w-full flex items-center gap-3 px-3.5 py-3 md:py-2.5 text-xs transition-all duration-150 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed";

const ConversationMenu = ({
	chatId,
	chatName,
	isPinned,
	hasUnread,
	isGroup = false,
	open,
	anchorRef,
	anchorPoint,
	onClose,
	onPinToggle,
	onMarkRead,
	onDelete,
}: ConversationMenuProps) => {
	const isMobileViewport = useMediaQuery("(max-width: 767px)");

	if (!open) return null;

	const actions = (
		<div className='py-1'>
			<button
				type='button'
				onClick={() => {
					onPinToggle(chatId);
					onClose();
				}}
				className={`${actionClass} text-foreground/70 hover:text-white hover:bg-primary/10`}>
				{isPinned ? (
					<>
						<BsPinFill className='h-3.5 w-3.5 shrink-0' />
						Unpin chat
					</>
				) : (
					<>
						<BsPin className='h-3.5 w-3.5 shrink-0' />
						Pin chat
					</>
				)}
			</button>

			<button
				type='button'
				onClick={() => {
					onMarkRead(chatId);
					onClose();
				}}
				disabled={!hasUnread}
				className={`${actionClass} ${
					hasUnread
						? "text-foreground/70 hover:text-white hover:bg-primary/10"
						: "text-foreground/30"
				}`}>
				<FiCheckCircle className='h-3.5 w-3.5 shrink-0' />
				Mark as read
			</button>

			{onDelete && (
				<>
					<div className='h-px bg-primary/10 mx-2 my-1' />
					<button
						type='button'
						onClick={() => {
							onDelete(chatId);
							onClose();
						}}
						className={`${actionClass} text-red-400/80 hover:text-red-400 hover:bg-red-400/5`}>
						<FiTrash2 className='h-3.5 w-3.5 shrink-0' />
						{isGroup ? "Delete group" : "Delete chat"}
					</button>
				</>
			)}
		</div>
	);

	if (isMobileViewport) {
		return (
			<BottomSheet
				open={open}
				onClose={onClose}
				title={chatName ? `${chatName} actions` : "Chat actions"}
				ariaLabel={chatName ? `Actions for ${chatName}` : "Chat actions"}>
				{actions}
			</BottomSheet>
		);
	}

	return (
		<FloatingMenu
			open={open}
			anchorRef={anchorRef}
			anchorPoint={anchorPoint}
			onClose={onClose}
			width={192}
			align='start'
			ariaLabel={chatName ? `Actions for ${chatName}` : "Chat actions"}>
			{actions}
		</FloatingMenu>
	);
};

export default ConversationMenu;
