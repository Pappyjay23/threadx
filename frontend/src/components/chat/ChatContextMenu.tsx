import { FiSearch, FiX } from "react-icons/fi";
import BottomSheet from "@/components/ui/BottomSheet";
import FloatingMenu from "@/components/ui/FloatingMenu";
import { useMediaQuery } from "@/hooks/useMediaQuery";

interface ChatContextMenuProps {
	position: { top: number; left: number } | null;
	onSearchMessages: () => void;
	onCloseChat: () => void;
	onClose: () => void;
}

const actionClass =
	"w-full flex items-center gap-3 px-3.5 py-3 md:py-2.5 text-xs transition-all duration-200 cursor-pointer";

const ChatContextMenu = ({
	position,
	onSearchMessages,
	onCloseChat,
	onClose,
}: ChatContextMenuProps) => {
	const isMobileViewport = useMediaQuery("(max-width: 767px)");
	const open = Boolean(position);

	if (!open) return null;

	const actions = (
		<div className='py-1'>
			<button
				type='button'
				onClick={() => {
					onSearchMessages();
					onClose();
				}}
				className={`${actionClass} text-foreground/70 hover:text-white hover:bg-primary/10`}>
				<FiSearch className='h-3.5 w-3.5 shrink-0' />
				Search messages
			</button>

			<div className='h-px bg-primary/10 mx-2 my-1' />

			<button
				type='button'
				onClick={() => {
					onCloseChat();
					onClose();
				}}
				className={`${actionClass} text-red-400/80 hover:text-red-400 hover:bg-red-400/5`}>
				<FiX className='h-3.5 w-3.5 shrink-0' />
				Close chat
			</button>
		</div>
	);

	if (isMobileViewport) {
		return (
			<BottomSheet
				open={open}
				onClose={onClose}
				title='Chat actions'
				ariaLabel='Chat actions'>
				{actions}
			</BottomSheet>
		);
	}

	return (
		<FloatingMenu
			open={open}
			anchorPoint={position ? { x: position.left, y: position.top } : null}
			onClose={onClose}
			width={192}
			align='start'
			ariaLabel='Chat actions'>
			{actions}
		</FloatingMenu>
	);
};

export default ChatContextMenu;
