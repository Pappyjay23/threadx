import axios from "axios";
import { getAccessToken, setAccessToken } from "./token";

export const BASE_URL = import.meta.env.VITE_THREADX_API_URL;

export const axiosInstance = axios.create({
	baseURL: `${BASE_URL}/api`,
	headers: {
		"Content-Type": "application/json",
	},
	withCredentials: true,
	timeout: 30_000,
});

/** Works for raw AxiosErrors and the normalized rejection objects below. */
export const getErrorStatus = (error: unknown): number | undefined => {
	if (axios.isAxiosError(error)) {
		return error.response?.status;
	}
	if (error && typeof error === "object" && "statusCode" in error) {
		const status = (error as { statusCode?: unknown }).statusCode;
		if (typeof status === "number" && status > 0) return status;
	}
	return undefined;
};

/** True when a request never got an HTTP response (offline, timeout, CORS). */
export const isNetworkError = (error: unknown): boolean => {
	if (axios.isAxiosError(error)) return !error.response;
	if (!error || typeof error !== "object") return false;
	const record = error as { statusCode?: unknown; error?: unknown };
	return (
		record.statusCode === 0 ||
		record.error === "ERR_NETWORK" ||
		record.error === "ERR_TIMEOUT"
	);
};

const isDefinitivelyInvalidRefresh = (err: unknown) => {
	const status = getErrorStatus(err);
	return status === 401 || status === 403;
};

const normalizeError = (error: unknown) => {
	if (axios.isAxiosError(error)) {
		const statusCode = error.response?.status ?? 0;
		const responseData: unknown = error.response?.data;

		if (responseData && typeof responseData === "object") {
			return { ...(responseData as Record<string, unknown>), statusCode };
		}

		const isTimeout = error.code === "ECONNABORTED";
		return {
			statusCode,
			message: isTimeout
				? "The request timed out. Please try again."
				: (error.message ?? "Something went wrong"),
			error: isTimeout ? "ERR_TIMEOUT" : "ERR_NETWORK",
		};
	}
	// Already normalized by this interceptor (e.g. a failed /auth/refresh).
	if (
		error &&
		typeof error === "object" &&
		"statusCode" in error &&
		"message" in error
	) {
		return error;
	}
	return {
		statusCode: 0,
		message: "Something went wrong",
		error: "ERR_UNKNOWN",
	};
};

axiosInstance.interceptors.request.use((config) => {
	const token = getAccessToken();
	if (token) {
		config.headers.Authorization = `Bearer ${token}`;
	}
	return config;
});

let refreshPromise: Promise<string> | null = null;

axiosInstance.interceptors.response.use(
	(response) => response,
	async (error) => {
		const originalRequest = error.config;
		const originalUrl: string | undefined = originalRequest?.url;
		const isAuthRoute =
			originalUrl === "/auth/login" ||
			originalUrl === "/auth/signup" ||
			originalUrl === "/auth/refresh" ||
			originalUrl === "/auth/forgot-password" ||
			originalUrl === "/auth/reset-password";

		if (
			error.response?.status === 401 &&
			originalRequest &&
			!originalRequest._retry &&
			originalUrl !== "/auth/refresh" &&
			!isAuthRoute
		) {
			originalRequest._retry = true;
			try {
				if (!refreshPromise) {
					refreshPromise = axiosInstance
						.post("/auth/refresh", undefined)
						.then((res) => {
							const newToken = res.data.data.accessToken as string;
							setAccessToken(newToken);
							return newToken;
						})
						.finally(() => {
							refreshPromise = null;
						});
				}

				const newToken = await refreshPromise;
				originalRequest.headers.Authorization = `Bearer ${newToken}`;
				return axiosInstance(originalRequest);
			} catch (refreshError) {
				// Only log out if refresh is definitively invalid (expired/invalid cookie).
				// For transient failures (network/5xx), keep the current auth state and let the caller decide.
				if (isDefinitivelyInvalidRefresh(refreshError)) {
					window.dispatchEvent(new Event("auth:logout"));
				}
				return Promise.reject(normalizeError(refreshError));
			}
		}
		return Promise.reject(normalizeError(error));
	},
);
