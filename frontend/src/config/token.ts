/**
 * The access token lives in memory only — never in localStorage or a
 * JavaScript-readable cookie — so XSS cannot exfiltrate a persisted token.
 * A page reload rehydrates the session through the httpOnly refresh cookie.
 */
let accessToken: string | null = null;

export const getAccessToken = () => accessToken;

export const setAccessToken = (token: string | null) => {
	accessToken = token;
};
