/** Public callback route Google redirects back to after consent. */
export const GOOGLE_OAUTH_CALLBACK_PATH = "/auth/google/callback";

/** Session storage key used to verify the OAuth CSRF `state` round-trip. */
export const GOOGLE_OAUTH_STATE_KEY = "threadx_google_oauth_state";

/** Exact redirect URI registered in Google Cloud Console (origin + callback path). */
export const getGoogleRedirectUri = () =>
	`${window.location.origin}${GOOGLE_OAUTH_CALLBACK_PATH}`;
