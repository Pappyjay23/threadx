import ServerStatusNote from "@/components/shared/ServerStatusNote";
import { GOOGLE_OAUTH_STATE_KEY } from "@/config/google";
import { useAuthStore } from "@/store/useAuthStore";
import { useEffect, useRef } from "react";
import { LuLoader } from "react-icons/lu";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

/**
 * Handles Google's redirect back to the SPA: validates the CSRF state, then
 * exchanges the one-time authorization code with the API and opens the
 * workspace. Shown as an unguarded route so auth guards cannot redirect away
 * before the exchange completes.
 */
const GoogleAuthCallbackPage = () => {
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const handledRef = useRef(false);

	useEffect(() => {
		if (handledRef.current) return;
		handledRef.current = true;

		const code = searchParams.get("code");
		const returnedState = searchParams.get("state");
		const oauthError = searchParams.get("error");
		const errorDescription = searchParams.get("error_description");

		const returnToLogin = (message: string) => {
			toast.error(message);
			navigate("/login", { replace: true });
		};

		if (oauthError) {
			returnToLogin(
				oauthError === "access_denied"
					? "Google sign-in was cancelled."
					: errorDescription || "Google sign-in failed. Please try again.",
			);
			return;
		}

		if (!code) {
			returnToLogin("Google sign-in response was incomplete. Please try again.");
			return;
		}

		let expectedState: string | null = null;
		try {
			expectedState = sessionStorage.getItem(GOOGLE_OAUTH_STATE_KEY);
			sessionStorage.removeItem(GOOGLE_OAUTH_STATE_KEY);
		} catch {
			expectedState = null;
		}

		if (!expectedState || returnedState !== expectedState) {
			returnToLogin("Google sign-in session expired. Please try again.");
			return;
		}

		void (async () => {
			try {
				await useAuthStore.getState().googleLogin(code);
				navigate("/", { replace: true });
			} catch {
				// useAuthStore.googleLogin already surfaced a toast for the failure.
				navigate("/login", { replace: true });
			}
		})();
	}, [navigate, searchParams]);

	return (
		<section
			role='status'
			aria-live='polite'
			className='relative min-h-svh bg-[#060415] text-white flex items-center justify-center overflow-hidden px-4'>
			<div className='absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-[#7556d3]/10 rounded-full blur-[140px] pointer-events-none' />

			<div className='relative z-10 flex flex-col items-center gap-4 text-center max-w-md w-full'>
				<LuLoader className='animate-spin text-2xl text-primary' />
				<h1 className='text-xl md:text-2xl font-semibold tracking-tight'>
					Completing Google sign-in...
				</h1>
				<p className='text-xs md:text-sm text-zinc-400 leading-relaxed'>
					We're securely exchanging your Google authorization code. This can
					take a little longer while the API wakes up.
				</p>
				<ServerStatusNote className='w-full text-left' />
			</div>
		</section>
	);
};

export default GoogleAuthCallbackPage;
