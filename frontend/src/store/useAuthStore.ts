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
	googleLogin: (credential: string) => Promise<void>;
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

	googleLogin: async (credential) => {
		await ensureServerAwake();
		try {
			const response: AuthResponse = await authApi.googleLogin(credential);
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
		if (!user || get().socket?.connected) return;

		const token = getAccessToken();

		const socket = io(BASE_URL, {
			withCredentials: true,
			auth: {
				token: token,
			},
			transports: ["websocket", "polling"],
		});

		socket.on("connect", () => {
			console.log("Socket connected successfully with ID:", socket.id);
			useChatStore.getState().initGlobalSubscriptions();
		});

		// Handle Reconnection Auth Errors with Socket
		socket.on("connect_error", async (err) => {
			if (
				err.message === "Unauthorized - Authentication failed" ||
				err.message === "Unauthorized - No Token Provided"
			) {
				console.log(
					"Socket auth failed, attempting to refresh token via axios...",
				);

				socket.disconnect();

				try {
					await axiosInstance.get("/auth/refresh");

					socket.connect();
				} catch {
					const { logout } = get();

					console.log("Session expired, redirecting to login.");
					logout();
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
		if (socket?.connected) {
			socket.disconnect();
			set({ socket: null });
		}
	},
}));
