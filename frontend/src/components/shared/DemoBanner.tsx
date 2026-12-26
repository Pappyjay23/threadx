import { useAuthStore } from "@/store/useAuthStore";
import { FiLogOut } from "react-icons/fi";
import { useNavigate } from "react-router-dom";

/**
 * Slim in-app banner shown only for the public demo account.
 * Lets visitors know the workspace is shared and resets between visits,
 * and gives them a one-click way out of the demo session.
 */
const DemoBanner = () => {
	const navigate = useNavigate();
	const user = useAuthStore((state) => state.user);
	const logout = useAuthStore((state) => state.logout);

	if (!user?.isDemo) return null;

	const handleExit = async () => {
		await logout();
		navigate("/landing");
	};

	return (
		<div className='flex shrink-0 items-center justify-center gap-2 border-b border-[#7556d3]/20 bg-[#0e0b24]/80 px-3 py-1.5 text-center text-[10px] text-zinc-300 sm:gap-3 sm:text-[11px]'>
			<span>
				<span className='font-semibold text-[#c4b5fd]'>Live demo</span>
				<span className='hidden sm:inline'>
					{' '}
					· This shared workspace resets between visits — feel free to explore.
				</span>
				<span className='sm:hidden'> · Resets between visits.</span>
			</span>
			<button
				type='button'
				onClick={handleExit}
				className='inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-white/10 px-2.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-white/70 transition hover:border-white/25 hover:text-white sm:text-[10px]'>
				<FiLogOut className='text-[10px]' />
				Exit demo
			</button>
		</div>
	);
};

export default DemoBanner;
