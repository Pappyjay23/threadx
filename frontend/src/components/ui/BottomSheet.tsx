import {
	useEffect,
	useRef,
	type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { IoCloseOutline } from "react-icons/io5";

interface BottomSheetProps {
	open: boolean;
	onClose: () => void;
	title?: string;
	ariaLabel?: string;
	children: ReactNode;
}

/**
 * Mobile-friendly bottom action sheet rendered in a portal. Focuses the first
 * action on open, closes on backdrop/Escape, locks body scroll, and restores
 * focus to the previously focused element.
 */
const BottomSheet = ({
	open,
	onClose,
	title,
	ariaLabel,
	children,
}: BottomSheetProps) => {
	const panelRef = useRef<HTMLDivElement>(null);
	const previousFocusRef = useRef<HTMLElement | null>(null);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	useEffect(() => {
		if (!open) return;

		previousFocusRef.current = document.activeElement as HTMLElement | null;
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			onCloseRef.current();
		};
		document.addEventListener("keydown", handleKeyDown, true);

		const frame = window.requestAnimationFrame(() => {
			panelRef.current
				?.querySelector<HTMLElement>(
					"button:not(:disabled), [href], [tabindex]:not([tabindex='-1'])",
				)
				?.focus({ preventScroll: true });
		});

		return () => {
			window.cancelAnimationFrame(frame);
			document.removeEventListener("keydown", handleKeyDown, true);
			document.body.style.overflow = previousOverflow;
			previousFocusRef.current?.focus?.({ preventScroll: true });
		};
	}, [open]);

	if (!open || typeof document === "undefined") return null;

	return createPortal(
		<div className='fixed inset-0 z-[1300] flex items-end justify-center'>
			<div
				aria-hidden='true'
				className='absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in'
				onClick={() => onCloseRef.current()}
			/>
			<div
				ref={panelRef}
				role='dialog'
				aria-modal='true'
				aria-label={ariaLabel ?? title ?? "Actions"}
				className='relative z-10 w-full max-w-md bg-secondary border border-primary/20 border-b-0 rounded-t-2xl shadow-2xl shadow-black/50 pb-[max(1rem,env(safe-area-inset-bottom))] animate-slide-up'>
				{title && (
					<div className='flex items-center justify-between px-4 py-3 border-b border-primary/10'>
						<h2 className='text-sm font-semibold text-white/90'>{title}</h2>
						<button
							type='button'
							onClick={() => onCloseRef.current()}
							aria-label='Close menu'
							className='p-2 rounded-full text-white/50 hover:text-white hover:bg-white/5 transition-colors cursor-pointer'>
							<IoCloseOutline className='text-lg' />
						</button>
					</div>
				)}
				{children}
			</div>
		</div>,
		document.body,
	);
};

export default BottomSheet;
