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
import { queryClient } from "@/config/queryClient";
import { getAccessToken, setAccessToken } from "@/config/token";
import { io, type Socket } from "socket.io-client";
import {
	markServerUnreachable,
	useServerStatus,
	waitForServer,
} from "./useServerStatus";
import useChatStore from "./useChatStore";

type User = AuthResponse["user"];

const SERVER_UNREACHABLE_MESSAGE =
	"The demo server didn't wake up in time. Give it a moment and try again.";

/**
 * Auth flows race on first load: App calls `checkAuth()` while the landing /
 * login page can immediately start an explicit login. These module-level
 * guards keep only one session transition in control:
 * - `pendingCheckAuth` dedupes StrictMode double-invocation (and manual calls).
 * - `authEpoch` lets explicit auth/logout invalidate a checkAuth that is still
 *   in flight so its stale user/refresh response cannot overwrite the new
 *   session.
 * - `socketOwnerId` prevents reusing a socket authenticated as another user.
 */
let authEpoch = 0;
let pendingCheckAuth: Promise<void> | null = null;
let socketOwnerId: string | null = null;

const resetSessionState = () => {
	queryClient.clear();
	useChatStore.setState({
		activeChatId: undefined,
		selectedChat: null,
		replyingTo: null,
	});
};

/**
 * Starts an explicit auth transition. Bumps the epoch first (so a checkAuth
 * that hasn't finished its state writes is ignored), then waits for any
 * in-flight checkAuth to settle before the caller sends a new auth request.
 * Waiting ensures an earlier `/auth/refresh` Set-Cookie response can't land
 * after the new login/signup cookie and overwrite it.
 */
const beginExplicitAuth = async (): Promise<number> => {
	authEpoch += 1;
	const epoch = authEpoch;
	if (pendingCheckAuth) {
		try {
			await pendingCheckAuth;
		} catch {
			// Session checks are best-effort; stale results are ignored by epoch.
		}
	}
	return epoch;
};

/** Waits for the API (waking a free-tier host if needed) before an auth call. */
const ensureServerAwake = async () => {
	const ready = await waitForServer();
	if (!ready) {
		toast.error(
			useServerStatus.getState().error ?? SERVER_UNREACHABLE_MESSAGE,
		);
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
		get().disconnectSocket();
		resetSessionState();
		set({ user: null, isAuthenticated: false });
	},

	checkAuth: () => {
		if (pendingCheckAuth) return pendingCheckAuth;
		const epoch = authEpoch;
		const run = (async () => {
			try {
				// Free-tier hosts sleep: wait for the API instead of hanging.
				const ready = await waitForServer();
				if (epoch !== authEpoch) return;
				if (!ready) return;

				// The access token lives in memory only, so every boot rehydrates
				// the session from the httpOnly refresh cookie.
				let accessToken: string;
				try {
					({ accessToken } = await authApi.refresh());
				} catch (err) {
					if (epoch !== authEpoch) return;
					setAccessToken(null);
					if (isNetworkError(err)) markServerUnreachable();
					resetSessionState();
					set({ user: null, isAuthenticated: false });
					return;
				}
				if (epoch !== authEpoch) return;
				setAccessToken(accessToken);

				try {
					const currentUser = await userApi.getCurrentUser();
					if (epoch !== authEpoch) return;
					resetSessionState();
					set({ user: currentUser, isAuthenticated: true });
					get().connectSocket();
				} catch (err) {
					if (epoch !== authEpoch) return;
					if (isNetworkError(err)) markServerUnreachable();
					const status = getErrorStatus(err);
					if (status === 401 || status === 403) {
						setAccessToken(null);
						resetSessionState();
						set({ user: null, isAuthenticated: false });
					}
				}
			} finally {
				if (epoch === authEpoch) set({ isLoading: false });
			}
		})();
		const tracked: { promise: Promise<void> | null } = { promise: null };
		tracked.promise = run.finally(() => {
			if (pendingCheckAuth === tracked.promise) pendingCheckAuth = null;
		});
		pendingCheckAuth = tracked.promise;
		return tracked.promise;
	},

	login: async (email, password) => {
		const epoch = await beginExplicitAuth();
		try {
			await ensureServerAwake();
			const response: AuthResponse = await authApi.login({ email, password });
			if (epoch !== authEpoch) return;
			resetSessionState();
			setAccessToken(response.accessToken);
			set({ user: response.user, isAuthenticated: true, isLoading: false });
			get().connectSocket();
		} catch (error: unknown) {
			if (epoch === authEpoch) set({ isLoading: false });
			if ((error as Error)?.message === "SERVER_UNREACHABLE") throw error;
			console.error("Error logging in:", error);
			handleAuthFailure(error, "Login failed");
			throw error;
		}
	},

	signup: async (firstName, lastName, email, password) => {
		const epoch = await beginExplicitAuth();
		try {
			await ensureServerAwake();
			const response: AuthResponse = await authApi.signup({
				firstName,
				lastName,
				email,
				password,
			});
			if (epoch !== authEpoch) return;
			resetSessionState();
			setAccessToken(response.accessToken);
			set({ user: response.user, isAuthenticated: true, isLoading: false });
			get().connectSocket();
		} catch (error: unknown) {
			if (epoch === authEpoch) set({ isLoading: false });
			if ((error as Error)?.message === "SERVER_UNREACHABLE") throw error;
			handleAuthFailure(error, "Signup failed");
			throw error;
		}
	},

	googleLogin: async (code) => {
		const epoch = await beginExplicitAuth();
		try {
			await ensureServerAwake();
			const response: AuthResponse = await authApi.googleLogin(code);
			if (epoch !== authEpoch) return;
			resetSessionState();
			setAccessToken(response.accessToken);
			set({ user: response.user, isAuthenticated: true, isLoading: false });
			get().connectSocket();
		} catch (error: unknown) {
			if (epoch === authEpoch) set({ isLoading: false });
			if ((error as Error)?.message === "SERVER_UNREACHABLE") throw error;
			handleAuthFailure(error, "Google login failed");
			throw error;
		}
	},

	logout: async () => {
		// Invalidate any in-flight session check, then clear local state
		// immediately even if the network logout request eventually fails.
		authEpoch += 1;
		get().disconnectSocket();
		resetSessionState();
		setAccessToken(null);
		set({
			user: null,
			isAuthenticated: false,
			isLoading: false,
		});

		// Let an earlier refresh's Set-Cookie settle before clearing the cookie
		// so it cannot resurrect the session after logout.
		if (pendingCheckAuth) {
			try {
				await pendingCheckAuth;
			} catch {
				// Ignored; local logout already completed.
			}
		}
		try {
			await authApi.logout();
		} catch (error) {
			console.error("Logout error:", error);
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

		// Reuse a healthy socket only if it belongs to this same user; a socket
		// authenticated as someone else must be replaced so presence and queries
		// match the current session.
		const existing = get().socket;
		if (existing) {
			if (existing.connected && socketOwnerId === user._id) return;
			existing.removeAllListeners();
			existing.disconnect();
		}

		socketOwnerId = user._id;
		const socket = io(BASE_URL, {
			withCredentials: true,
			// Read the token at every handshake/reconnect attempt, so a token
			// refreshed by the Axios interceptor is picked up automatically.
			auth: (cb) => cb({ token: getAccessToken() ?? "" }),
			transports: ["websocket", "polling"],
		});

		// Re-authenticate with a fresh access token before reconnecting.
		socket.on("connect_error", async (err) => {
			if (get().socket !== socket) return;
			if (
				err.message === "Unauthorized - Authentication failed" ||
				err.message === "Unauthorized - No Token Provided"
			) {
				socket.disconnect();

				try {
					// POST /auth/refresh rotates the httpOnly refresh cookie.
					const { accessToken } = await authApi.refresh();
					if (get().socket !== socket) return;
					setAccessToken(accessToken);
					// The dynamic auth callback reads the new token on connect.
					socket.connect();
				} catch (error) {
					if (get().socket !== socket) return;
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

		// Listen for online users. Ignore late events from replaced sockets.
		socket.on("getOnlineUsers", (userIds) => {
			if (get().socket !== socket) return;
			set({ onlineUsers: userIds });
		});

		set({ socket, onlineUsers: [] });
	},

	disconnectSocket: () => {
		const { socket } = get();
		if (socket) {
			socket.removeAllListeners();
			socket.disconnect();
		}
		socketOwnerId = null;
		set({ socket: null, onlineUsers: [] });
	},
}));

export default useAuthStore;
