import { create } from "zustand";
import { toast } from "sonner";
import { authApi } from "@/api/auth";
import { userApi } from "@/api/user";
import type { AuthResponse, ErrorResponse } from "@/types/auth";
import {
	axiosInstance,
	BASE_URL,
	getErrorStatus,
	isNetworkError,
} from "@/config/axios";
import { getAccessToken, setAccessToken } from "@/config/token";
import { io, type Socket } from "socket.io-client";
import useChatStore from "./useChatStore";
import { markServerUnreachable, waitForServer } from "./useServerStatus";

type User = AuthResponse["user"];

const SERVER_UNREACHABLE_MESSAGE =
	"The demo server didn't wake up in time. Give it a moment and try again.";

/** Waits for the API (waking a free-tier host if needed) before an auth call. */
const ensureServerAwake = async () => {
	const ready = await waitForServer();
	if (!ready) {
		toast.error(SERVER_UNREACHABLE_MESSAGE);
		throw new Error("SERVER_UNREACHABLE");
	}
};

const handleAuthFailure = (error: unknown, fallbackMessage: string) => {
	if (isNetworkError(error)) markServerUnreachable();
	const message = (error as ErrorResponse)?.message ?? fallbackMessage;
	toast.error(message);
};

type AuthStore = {
	isAuthenticated: boolean;
	isLoading: boolean;
	user: User | null;
	socket: Socket | null;
	onlineUsers: string[];
	setIsAuthenticated: (isAuthenticated: boolean) => void;
	setIsLoading: (isLoading: boolean) => void;
	clearAuthState: () => void;
	checkAuth: () => Promise<void>;
	login: (email: string, password: string) => Promise<void>;
	signup: (
		firstName: string,
		lastName: string,
		email: string,
		password: string,
	) => Promise<void>;
	googleLogin: (code: string) => Promise<void>;
	logout: () => Promise<void>;
	updateProfile: (profilePic: string) => Promise<void>;
	connectSocket: () => void;
	disconnectSocket: () => void;
};

export const useAuthStore = create<AuthStore>((set, get) => ({
	isAuthenticated: false,
	isLoading: true,
	user: null,
	socket: null,
	onlineUsers: [],

	setIsAuthenticated: (isAuthenticated) => set({ isAuthenticated }),
	setIsLoading: (isLoading) => set({ isLoading }),

	clearAuthState: () => {
		setAccessToken(null);
		set({ user: null, isAuthenticated: false });
	},

	checkAuth: async () => {
		// Free-tier hosts sleep: wait for the API instead of hanging on a request.
		const ready = await waitForServer();
		if (!ready) {
			set({ isLoading: false });
			return;
		}

		// The access token lives in memory only, so every boot rehydrates the
		// session from the httpOnly refresh cookie.
		try {
			const { accessToken } = await authApi.refresh();
			setAccessToken(accessToken);
		} catch (err) {
			setAccessToken(null);
			if (isNetworkError(err)) markServerUnreachable();
			set({ user: null, isAuthenticated: false, isLoading: false });
			return;
		}

		try {
			const currentUser = await userApi.getCurrentUser();
			set({ user: currentUser, isAuthenticated: true });
			get().connectSocket();
		} catch (err) {
			if (isNetworkError(err)) markServerUnreachable();
			const status = getErrorStatus(err);
			if (status === 401 || status === 403) {
				setAccessToken(null);
				set({ user: null, isAuthenticated: false });
			}
		} finally {
			set({ isLoading: false });
		}
	},

	login: async (email, password) => {
		await ensureServerAwake();
		try {
			const response: AuthResponse = await authApi.login({ email, password });
			setAccessToken(response.accessToken);
			set({ user: response.user, isAuthenticated: true });

			get().connectSocket();
		} catch (error: unknown) {
			console.error("Error logging in:", error);
			handleAuthFailure(error, "Login failed");
			throw error;
		}
	},

	signup: async (firstName, lastName, email, password) => {
		await ensureServerAwake();
		try {
			const response: AuthResponse = await authApi.signup({
				firstName,
				lastName,
				email,
				password,
			});
			setAccessToken(response.accessToken);
			set({ user: response.user, isAuthenticated: true });

			get().connectSocket();
		} catch (error: unknown) {
			handleAuthFailure(error, "Signup failed");
			throw error;
		}
	},

	googleLogin: async (code) => {
		await ensureServerAwake();
		try {
			const response: AuthResponse = await authApi.googleLogin(code);
			setAccessToken(response.accessToken);
			set({ user: response.user, isAuthenticated: true });

			get().connectSocket();
		} catch (error: unknown) {
			handleAuthFailure(error, "Google login failed");
			throw error;
		}
	},

	logout: async () => {
		try {
			await authApi.logout();

			get().disconnectSocket();
		} catch (error) {
			console.error("Logout error:", error);
		} finally {
			setAccessToken(null);
			set({ user: null, isAuthenticated: false });
		}
	},

	updateProfile: async (profilePic) => {
		try {
			const response = await axiosInstance.patch("/auth/update-profile", {
				profilePic,
			});
			set({ user: response.data.user });
			toast.success("Profile updated successfully!");
		} catch (error: unknown) {
			console.log("Error in updateProfile:", error);
			const message =
				(error as ErrorResponse)?.message ?? "Error updating profile";
			toast.error(message);
		}
	},

	connectSocket: () => {
		const { user } = get();
		if (!user) return;

		// Reuse a healthy socket; replace a dead one instead of leaking it.
		const existing = get().socket;
		if (existing) {
			if (existing.connected) return;
			existing.removeAllListeners();
			existing.disconnect();
		}

		const socket = io(BASE_URL, {
			withCredentials: true,
			// Read the token at every handshake/reconnect attempt, so a token
			// refreshed by the Axios interceptor is picked up automatically.
			auth: (cb) => cb({ token: getAccessToken() ?? "" }),
			transports: ["websocket", "polling"],
		});

		socket.on("connect", () => {
			useChatStore.getState().initGlobalSubscriptions();
		});

		// Re-authenticate with a fresh access token before reconnecting.
		socket.on("connect_error", async (err) => {
			if (
				err.message === "Unauthorized - Authentication failed" ||
				err.message === "Unauthorized - No Token Provided"
			) {
				socket.disconnect();

				try {
					// POST /auth/refresh rotates the httpOnly refresh cookie.
					const { accessToken } = await authApi.refresh();
					setAccessToken(accessToken);
					// The dynamic auth callback reads the new token on connect.
					socket.connect();
				} catch (error) {
					const status = getErrorStatus(error);
					if (status === 401 || status === 403) {
						const { logout } = get();
						void logout();
					} else {
						console.error(
							"Socket re-authentication failed:",
							(error as ErrorResponse)?.message ?? error,
						);
					}
				}
			} else {
				console.error("Socket connection error:", err.message);
			}
		});

		set({ socket });

		// Listen for online users
		socket.on("getOnlineUsers", (userIds) => {
			set({ onlineUsers: userIds });
		});
	},

	disconnectSocket: () => {
		const { socket } = get();
		if (socket) {
			socket.removeAllListeners();
			socket.disconnect();
		}
		set({ socket: null, onlineUsers: [] });
	},
}));
