import { useServerStatus } from "@/store/useServerStatus";
import { useGoogleLogin } from "@react-oauth/google";
import { useState } from "react";

interface GoogleAuthButtonProps {
	/** Called with the one-time Google authorization code. Should throw on failure. */
	onCode: (code: string) => Promise<void>;
}

/**
 * Custom-styled Google button. Uses the authorization-code flow: the popup
 * returns a single-use code, which the API exchanges server-side for tokens
 * and verifies the resulting ID token against our client ID.
 * Rendered only when VITE_GOOGLE_CLIENT_ID is configured (and the app is
 * wrapped in GoogleOAuthProvider).
 */
const GoogleAuthButton = ({ onCode }: GoogleAuthButtonProps) => {
	const [isSubmitting, setIsSubmitting] = useState(false);
	const serverStatus = useServerStatus((state) => state.status);

	const googleLogin = useGoogleLogin({
		flow: "auth-code",
		onSuccess: async (codeResponse) => {
			setIsSubmitting(true);
			try {
				await onCode(codeResponse.code);
			} catch (error) {
				console.error("Google auth error:", error);
			} finally {
				setIsSubmitting(false);
			}
		},
		onError: () => {
			console.error("Google OAuth error");
			setIsSubmitting(false);
		},
	});

	const label = isSubmitting
		? serverStatus === "ready"
			? "Signing in..."
			: "Waking server..."
		: "Continue with Google";

	return (
		<button
			type='button'
			onClick={() => googleLogin()}
			disabled={isSubmitting}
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
			{label}
		</button>
	);
};

export default GoogleAuthButton;
