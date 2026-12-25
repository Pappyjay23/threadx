import {
	computeFloatingPosition,
	type FloatingAlign,
	type FloatingPosition,
	type FloatingRect,
} from "@/utils/floatingPosition";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type CSSProperties,
	type ReactNode,
	type RefObject,
} from "react";
import { createPortal } from "react-dom";

const DEFAULT_GAP = 8;
const DEFAULT_MARGIN = 8;

interface FloatingMenuProps {
	open: boolean;
	anchorRef?: RefObject<HTMLElement | null>;
	/** Virtual anchor when opening at a pointer/long-press position. */
	anchorPoint?: { x: number; y: number } | null;
	onClose: () => void;
	children: ReactNode;
	align?: FloatingAlign;
	/** Pixel width, or "anchor" to match the trigger width. */
	width?: number | "anchor";
	minWidth?: number;
	maxHeightCap?: number;
	gap?: number;
	margin?: number;
	className?: string;
	ariaLabel?: string;
	/** Focused once after the menu is positioned and visible. */
	initialFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Portaled, viewport-aware floating panel shared by chat menus.
 * Renders to document.body so overflow-hidden/scrollable parents and modal
 * stacking contexts never clip it, flips above the trigger when needed,
 * clamps to the viewport, and closes on outside pointerdown/Escape.
 */
const FloatingMenu = ({
	open,
	anchorRef,
	anchorPoint,
	onClose,
	children,
	align = "start",
	width = "anchor",
	minWidth = 0,
	maxHeightCap,
	gap = DEFAULT_GAP,
	margin = DEFAULT_MARGIN,
	className = "",
	ariaLabel,
	initialFocusRef,
}: FloatingMenuProps) => {
	const menuRef = useRef<HTMLDivElement>(null);
	const hasFocusedRef = useRef(false);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;
	const [position, setPosition] = useState<FloatingPosition | null>(null);

	const updatePosition = useCallback(() => {
		const anchor = anchorRef?.current;
		const menu = menuRef.current;
		if (!menu || (!anchor && !anchorPoint)) return;

		let rect: FloatingRect;
		if (anchor) {
			rect = anchor.getBoundingClientRect();
		} else if (anchorPoint) {
			rect = {
				top: anchorPoint.y,
				bottom: anchorPoint.y,
				left: anchorPoint.x,
				right: anchorPoint.x,
				width: 0,
				height: 0,
			};
		} else {
			return;
		}

		const viewportWidth = window.innerWidth;
		const viewportHeight = window.innerHeight;
		const maxWidth = Math.max(0, viewportWidth - margin * 2);
		const baseWidth =
			width === "anchor"
				? Math.max(rect.width, minWidth)
				: Math.max(width, minWidth);
		const menuWidth = Math.min(Math.max(baseWidth, 0), maxWidth);
		const borderY = Math.max(0, menu.offsetHeight - menu.clientHeight);
		const naturalHeight = menu.scrollHeight + borderY;

		setPosition(
			computeFloatingPosition({
				trigger: rect,
				menuHeight: naturalHeight,
				menuWidth,
				viewportWidth,
				viewportHeight,
				align,
				gap,
				margin,
				maxHeightCap,
			}),
		);
	}, [
		anchorRef,
		anchorPoint,
		align,
		gap,
		margin,
		maxHeightCap,
		minWidth,
		width,
	]);

	useLayoutEffect(() => {
		if (!open) {
			setPosition(null);
			return;
		}
		updatePosition();
	}, [open, updatePosition]);

	useEffect(() => {
		if (!open) {
			hasFocusedRef.current = false;
			return;
		}
		if (!position || hasFocusedRef.current) return;
		const target = initialFocusRef?.current;
		if (!target) return;
		hasFocusedRef.current = true;
		target.focus({ preventScroll: true });
	}, [open, position, initialFocusRef]);

	useEffect(() => {
		if (!open) return;

		const handlePointerDown = (event: PointerEvent) => {
			const target = event.target as Node | null;
			if (!target) return;
			if (anchorRef?.current?.contains(target)) return;
			if (menuRef.current?.contains(target)) return;
			onCloseRef.current();
		};
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			onCloseRef.current();
			anchorRef?.current
				?.querySelector<HTMLElement>("button, [role='button']")
				?.focus({ preventScroll: true });
		};

		document.addEventListener("pointerdown", handlePointerDown);
		window.addEventListener("keydown", handleKeyDown, true);
		return () => {
			document.removeEventListener("pointerdown", handlePointerDown);
			window.removeEventListener("keydown", handleKeyDown, true);
		};
	}, [open, anchorRef]);

	useEffect(() => {
		if (!open) return;

		let frame = 0;
		const scheduleUpdate = () => {
			if (frame) return;
			frame = window.requestAnimationFrame(() => {
				frame = 0;
				updatePosition();
			});
		};
		const handleScroll = (event: Event) => {
			if (
				event.target instanceof Node &&
				menuRef.current?.contains(event.target)
			) {
				return;
			}
			scheduleUpdate();
		};

		window.addEventListener("scroll", handleScroll, true);
		window.addEventListener("resize", scheduleUpdate);
		window.visualViewport?.addEventListener("resize", scheduleUpdate);
		window.visualViewport?.addEventListener("scroll", scheduleUpdate);
		return () => {
			if (frame) window.cancelAnimationFrame(frame);
			window.removeEventListener("scroll", handleScroll, true);
			window.removeEventListener("resize", scheduleUpdate);
			window.visualViewport?.removeEventListener("resize", scheduleUpdate);
			window.visualViewport?.removeEventListener("scroll", scheduleUpdate);
		};
	}, [open, updatePosition]);

	if (!open || typeof document === "undefined") return null;

	const hiddenWidth =
		width === "anchor" ? Math.max(minWidth, 176) : Math.max(width, minWidth);
	const style: CSSProperties = position
		? {
				position: "fixed",
				left: position.left,
				width: position.width,
				maxWidth: position.maxWidth,
				maxHeight: position.maxHeight,
				overflowY: position.scrolls ? "auto" : "hidden",
				visibility: "visible",
				...(position.placement === "top"
					? { bottom: position.bottom }
					: { top: position.top }),
			}
		: {
				position: "fixed",
				left: 0,
				top: 0,
				width: hiddenWidth,
				maxWidth: `calc(100vw - ${margin * 2}px)`,
				maxHeight:
					maxHeightCap !== undefined
						? Math.min(maxHeightCap, 10000)
						: `calc(100vh - ${margin * 2}px)`,
				overflow: "hidden",
				visibility: "hidden",
			};

	return createPortal(
		<div
			ref={menuRef}
			role='menu'
			aria-label={ariaLabel}
			data-floating-menu='true'
			data-placement={position?.placement}
			style={style}
			className={`z-[9999] overscroll-contain rounded-lg border border-primary/20 bg-secondary text-foreground shadow-xl shadow-black/40 ${className}`}>
			{children}
		</div>,
		document.body,
	);
};

export default FloatingMenu;
