import { useServerStatus } from "@/store/useServerStatus";
import { GoogleLogin } from "@react-oauth/google";
import { useState } from "react";

interface GoogleAuthButtonProps {
	/** Called with the Google-issued ID token (JWT). Should throw on failure. */
	onCredential: (credential: string) => Promise<void>;
}

/**
 * Rendered only when VITE_GOOGLE_CLIENT_ID is configured (and the app is
 * wrapped in GoogleOAuthProvider), so the login/signup pages never mount
 * Google auth components without a provider. Uses Google's ID-token flow;
 * the backend verifies the JWT with `verifyIdToken` and our client ID.
 */
const GoogleAuthButton = ({ onCredential }: GoogleAuthButtonProps) => {
	const [isSubmitting, setIsSubmitting] = useState(false);
	const serverStatus = useServerStatus((state) => state.status);

	if (isSubmitting) {
		return (
			<div className='w-full flex items-center justify-center gap-3 bg-transparent border border-primary/50 text-zinc-200 text-xs md:text-sm font-medium py-3 px-4 rounded-full'>
				{serverStatus === "ready" ? "Signing in..." : "Waking server..."}
			</div>
		);
	}

	return (
		<div className='flex w-full justify-center overflow-hidden rounded-full'>
			<GoogleLogin
				onSuccess={async (credentialResponse) => {
					const credential = credentialResponse.credential;
					if (!credential) return;
					setIsSubmitting(true);
					try {
						await onCredential(credential);
					} catch (error) {
						console.error("Google auth error:", error);
					} finally {
						setIsSubmitting(false);
					}
				}}
				onError={() => {
					console.error("Google OAuth error");
				}}
				theme='filled_black'
				shape='pill'
				size='large'
				text='continue_with'
				width={300}
			/>
		</div>
	);
};

export default GoogleAuthButton;
