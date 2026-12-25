import { useEffect, useRef, useState } from "react";
import { BsThreeDotsVertical } from "react-icons/bs";
import {
	IoCheckmark,
	IoCopyOutline,
	IoTrashOutline,
} from "react-icons/io5";
import { FiCornerUpLeft, FiEdit2 } from "react-icons/fi";
import { toast } from "sonner";
import BottomSheet from "@/components/ui/BottomSheet";
import FloatingMenu from "@/components/ui/FloatingMenu";
import { useMediaQuery } from "@/hooks/useMediaQuery";

interface MessageDropdownProps {
	message?: string;
	isSelf: boolean;
	onDelete: () => void;
	onReply: () => void;
	onEdit: () => void;
	canEdit: boolean;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	disabled?: boolean;
}

const actionClass =
	"w-full flex items-center gap-3 px-3.5 py-3 md:py-2.5 text-xs transition-colors cursor-pointer text-left disabled:opacity-50 disabled:cursor-default";

const MessageDropdown = ({
	message,
	isSelf,
	onDelete,
	onReply,
	onEdit,
	canEdit,
	open,
	onOpenChange,
	disabled = false,
}: MessageDropdownProps) => {
	const isMobileViewport = useMediaQuery("(max-width: 767px)");
	const triggerRef = useRef<HTMLButtonElement>(null);
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const [copied, setCopied] = useState(false);

	const close = () => onOpenChange(false);

	useEffect(() => {
		if (open) return;
		setCopied(false);
		if (copyTimerRef.current) {
			clearTimeout(copyTimerRef.current);
			copyTimerRef.current = null;
		}
	}, [open]);

	useEffect(
		() => () => {
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
		},
		[],
	);

	const handleCopy = async () => {
		if (!message) return;
		try {
			await navigator.clipboard.writeText(message);
			setCopied(true);
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
			copyTimerRef.current = setTimeout(() => {
				setCopied(false);
				onOpenChange(false);
			}, 1500);
		} catch {
			toast.error("Failed to copy message");
		}
	};

	const handleReply = () => {
		close();
		onReply();
	};

	const handleEdit = () => {
		close();
		onEdit();
	};

	const handleDelete = () => {
		close();
		onDelete();
	};

	const actions = (
		<div className='py-1'>
			<button
				type='button'
				onClick={handleReply}
				className={`${actionClass} text-white/70 hover:text-white hover:bg-white/5`}>
				<FiCornerUpLeft className='text-sm shrink-0' />
				Reply
			</button>

			{canEdit && (
				<button
					type='button'
					onClick={handleEdit}
					className={`${actionClass} text-white/70 hover:text-white hover:bg-white/5`}>
					<FiEdit2 className='text-sm shrink-0' />
					Edit
				</button>
			)}

			{message && (
				<button
					type='button'
					onClick={handleCopy}
					disabled={copied}
					className={`${actionClass} ${
						copied
							? "text-green-400 cursor-default"
							: "text-white/70 hover:text-white hover:bg-white/5"
					}`}>
					{copied ? (
						<>
							<IoCheckmark className='text-sm shrink-0' />
							Copied
						</>
					) : (
						<>
							<IoCopyOutline className='text-sm shrink-0' />
							Copy
						</>
					)}
				</button>
			)}

			{isSelf && (
				<button
					type='button'
					onClick={handleDelete}
					className={`${actionClass} text-red-400 hover:text-red-300 hover:bg-white/5`}>
					<IoTrashOutline className='text-sm shrink-0' />
					Delete
				</button>
			)}
		</div>
	);

	return (
		<>
			<div className='relative top-5 shrink-0'>
				<button
					ref={triggerRef}
					type='button'
					disabled={disabled}
					onClick={() => onOpenChange(!open)}
					aria-label='Message options'
					aria-haspopup='menu'
					aria-expanded={open}
					className='opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100 p-1.5 rounded-full text-white/40 hover:text-white/70 hover:bg-white/5 transition-all duration-150 cursor-pointer disabled:opacity-30'>
					<BsThreeDotsVertical className='text-sm' />
				</button>
			</div>

			{isMobileViewport ? (
				<BottomSheet
					open={open}
					onClose={close}
					title='Message actions'
					ariaLabel='Message actions'>
					{actions}
				</BottomSheet>
			) : (
				<FloatingMenu
					open={open}
					anchorRef={triggerRef}
					onClose={close}
					width={176}
					align={isSelf ? "end" : "start"}
					ariaLabel='Message actions'>
					{actions}
				</FloatingMenu>
			)}
		</>
	);
};

export default MessageDropdown;
