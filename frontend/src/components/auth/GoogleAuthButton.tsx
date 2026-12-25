import {
	GOOGLE_OAUTH_STATE_KEY,
	getGoogleRedirectUri,
} from "@/config/google";
import { useGoogleLogin, useGoogleOAuth } from "@react-oauth/google";
import { useMemo, useState } from "react";
import { toast } from "sonner";

const createOAuthState = () => {
	if (
		typeof crypto !== "undefined" &&
		typeof crypto.randomUUID === "function"
	) {
		return crypto.randomUUID();
	}
	return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

/**
 * Custom-styled Google button using the authorization-code flow in redirect
 * mode. No popup is opened, so popup blockers and privacy extensions cannot
 * break sign-in: the browser navigates to Google, then returns to
 * `/auth/google/callback` with a single-use code that the API exchanges
 * server-side.
 */
const GoogleAuthButton = () => {
	const { scriptLoadedSuccessfully } = useGoogleOAuth();
	const [isRedirecting, setIsRedirecting] = useState(false);
	const redirectState = useMemo(createOAuthState, []);

	const googleLogin = useGoogleLogin({
		flow: "auth-code",
		ux_mode: "redirect",
		redirect_uri: getGoogleRedirectUri(),
		state: redirectState,
	});

	const handleClick = () => {
		if (isRedirecting) return;

		if (!scriptLoadedSuccessfully) {
			toast.error("Google sign-in is still loading. Please try again in a moment.");
			return;
		}

		try {
			sessionStorage.setItem(GOOGLE_OAUTH_STATE_KEY, redirectState);
		} catch {
			toast.error(
				"Google sign-in needs browser storage. Please check your browser settings and try again.",
			);
			return;
		}

		setIsRedirecting(true);
		googleLogin();

		// If navigation did not happen for any reason, allow another attempt.
		window.setTimeout(() => setIsRedirecting(false), 8_000);
	};

	return (
		<button
			type='button'
			onClick={handleClick}
			disabled={isRedirecting}
			className='w-full flex items-center justify-center gap-3 bg-transparent border border-primary/50 hover:border-[#7556d3]/50 text-zinc-200 hover:text-white text-xs md:text-sm font-medium py-3 px-4 rounded-full transition-all duration-300 cursor-pointer active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed'>
			<svg className='h-4 w-4' viewBox='0 0 24 24'>
				<path
					fill='#EA4335'
					d='M12 5.04c1.64 0 3.12.56 4.28 1.67l3.2-3.2C17.52 1.56 14.96 1 12 1 7.35 1 3.4 3.65 1.5 7.5l3.86 3A7.02 7.02 0 0 1 12 5.04z'
				/>
				<path
					fill='#4285F4'
					d='M23.49 12.27c0-.81-.07-1.59-.2-2.36H12v4.51h6.46a5.5 5.5 0 0 1-2.4 3.61l3.71 2.87c2.17-2 3.42-4.94 3.42-8.63z'
				/>
				<path
					fill='#FBBC05'
					d='M5.36 14.5a6.95 6.95 0 0 1 0-5c-.17-.5-.4-1-.7-1.48l-3.86-3A11.96 11.96 0 0 0 0 12c0 2.53.78 4.88 2.14 6.83l3.86-3a7.1 7.1 0 0 1-.64-1.33z'
				/>
				<path
					fill='#34A853'
					d='M12 23c3.24 0 5.97-1.08 7.96-2.92l-3.71-2.87a7.03 7.03 0 0 1-10.45-3.71l-3.87 3A11.97 11.97 0 0 0 12 23z'
				/>
			</svg>
			{isRedirecting ? "Redirecting to Google..." : "Continue with Google"}
		</button>
	);
};

export default GoogleAuthButton;
