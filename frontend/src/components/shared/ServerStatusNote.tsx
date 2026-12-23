import { useEffect, useState } from "react";
import { FiRefreshCw, FiWifiOff } from "react-icons/fi";
import { useAuthStore } from "@/store/useAuthStore";
import { useServerStatus } from "@/store/useServerStatus";

/** Avoid flashing the waking note on warm (fast) loads. */
const WAKING_NOTE_DELAY_MS = 1_500;

const useElapsedSeconds = (startedAt: number | null) => {
	const [elapsed, setElapsed] = useState(0);

	useEffect(() => {
		if (startedAt === null) return;

		const update = () =>
			setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));

		update();
		const interval = window.setInterval(update, 1000);
		return () => window.clearInterval(interval);
	}, [startedAt]);

	return elapsed;
};

interface ServerStatusNoteProps {
	className?: string;
}

/**
 * Explains the free-tier cold start on public pages:
 * - while the API is waking (after a short grace period), or
 * - when it could not be reached, with a Retry action.
 * Renders nothing once the API is ready.
 */
const ServerStatusNote = ({ className = "" }: ServerStatusNoteProps) => {
	const status = useServerStatus((state) => state.status);
	const startedAt = useServerStatus((state) => state.startedAt);
	const error = useServerStatus((state) => state.error);
	const [showWaking, setShowWaking] = useState(false);
	const elapsed = useElapsedSeconds(status === "waking" ? startedAt : null);

	useEffect(() => {
		if (status !== "waking") {
			setShowWaking(false);
			return;
		}

		const timer = window.setTimeout(
			() => setShowWaking(true),
			WAKING_NOTE_DELAY_MS,
		);
		return () => window.clearTimeout(timer);
	}, [status, startedAt]);

	if (status === "unknown" || status === "ready") return null;
	if (status === "waking" && !showWaking) return null;

	const handleRetry = async () => {
		const ready = await useServerStatus.getState().retry();
		if (ready) {
			void useAuthStore.getState().checkAuth();
		}
	};

	return (
		<div
			role='status'
			aria-live='polite'
			className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#7556d3]/20 bg-[#0e0b24]/60 px-4 py-2.5 text-[11px] leading-relaxed text-zinc-300 backdrop-blur-md ${className}`}>
			{status === "waking" ? (
				<span className='flex items-center gap-2'>
					<span className='relative flex h-2 w-2 shrink-0'>
						<span className='absolute inline-flex h-full w-full animate-ping rounded-full bg-[#a286f7] opacity-60' />
						<span className='relative inline-flex h-2 w-2 rounded-full bg-[#a286f7]' />
					</span>
					<span>
						Waking the demo server — free-tier hosting sleeps when idle. First
						load can take up to a minute or two.
					</span>
				</span>
			) : (
				<span className='flex items-center gap-2'>
					<FiWifiOff className='shrink-0 text-red-400/80' />
					<span>
						{error ?? "Couldn't reach the demo server."} Check your connection
						and try again.
					</span>
				</span>
			)}

			{status === "waking" ? (
				<span className='ml-auto shrink-0 font-mono text-[10px] text-zinc-500'>
					{elapsed}s
				</span>
			) : (
				<button
					type='button'
					onClick={handleRetry}
					className='ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/80 transition hover:border-white/25 hover:text-white'>
					<FiRefreshCw className='text-[10px]' />
					Retry
				</button>
			)}
		</div>
	);
};

export default ServerStatusNote;
