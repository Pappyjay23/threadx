import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authApi } from "@/api/auth";
import { userApi } from "@/api/user";
import { queryClient } from "@/config/queryClient";
import { getAccessToken, setAccessToken } from "@/config/token";
import type { AuthResponse } from "@/types/auth";
import type { Chat } from "@/types/chat";
import useChatStore from "./useChatStore";

type Listener = (...args: unknown[]) => void;

const hoisted = vi.hoisted(() => {
	class FakeSocket {
		connected = false;
		removedListeners = 0;
		disconnected = 0;
		connectCalls = 0;
		private listeners = new Map<string, Set<Listener>>();
		private authCallback?: (cb: (data: { token: string }) => void) => void;

		constructor(
			auth?: (cb: (data: { token: string }) => void) => void,
		) {
			this.authCallback = auth;
		}

		on(event: string, callback: Listener) {
			const set = this.listeners.get(event) ?? new Set<Listener>();
			set.add(callback);
			this.listeners.set(event, set);
			return this;
		}

		off(event: string, callback: Listener) {
			this.listeners.get(event)?.delete(callback);
			return this;
		}

		removeAllListeners() {
			this.removedListeners += 1;
			this.listeners.clear();
		}

		disconnect() {
			this.disconnected += 1;
			this.connected = false;
		}

		connect() {
			this.connectCalls += 1;
			this.connected = true;
		}

		emit(event: string, ...args: unknown[]) {
			for (const callback of [...(this.listeners.get(event) ?? [])]) {
				callback(...args);
			}
		}

		authToken() {
			let token = "";
			this.authCallback?.((data) => {
				token = data.token;
			});
			return token;
		}
	}

	const sockets: FakeSocket[] = [];
	const io = vi.fn(
		(
			_url: string,
			options?: {
				auth?: (cb: (data: { token: string }) => void) => void;
			},
		) => {
			const socket = new FakeSocket(options?.auth);
			sockets.push(socket);
			return socket;
		},
	);

	return { FakeSocket, sockets, io };
});

vi.mock("socket.io-client", () => ({ io: hoisted.io }));

vi.mock("sonner", () => ({
	toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("@/api/auth", () => ({
	authApi: {
		login: vi.fn(),
		signup: vi.fn(),
		googleLogin: vi.fn(),
		refresh: vi.fn(),
		logout: vi.fn(),
		forgotPassword: vi.fn(),
		resetPassword: vi.fn(),
	},
}));

vi.mock("@/api/user", () => ({
	userApi: { getCurrentUser: vi.fn() },
}));

vi.mock("./useServerStatus", () => ({
	waitForServer: vi.fn().mockResolvedValue(true),
	markServerUnreachable: vi.fn(),
	useServerStatus: { getState: () => ({ error: null }) },
}));

import { useAuthStore } from "./useAuthStore";

const oldAda: AuthResponse["user"] = {
	_id: "ada-id",
	firstName: "Ada",
	lastName: "Mensah",
	email: "ada@threadx.app",
	picture: "",
	authProvider: "email",
	isDemo: true,
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
};

const demoUser: AuthResponse["user"] = {
	_id: "demo-id",
	firstName: "Demo",
	lastName: "User",
	email: "demo@threadx.app",
	picture: "",
	authProvider: "email",
	isDemo: true,
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
};

const chat = {
	id: "chat-1",
	type: "direct",
	name: "Ada Mensah",
	image: "",
	message: "",
	unread: 1,
	typing: false,
	isPinned: false,
	lastUpdated: "",
	lastUpdatedTimestamp: 0,
	partnerId: "ada-id",
} satisfies Chat;

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(authApi.logout).mockResolvedValue(undefined);
	useAuthStore.getState().disconnectSocket();
	useAuthStore.setState({
		user: null,
		isAuthenticated: false,
		isLoading: true,
		socket: null,
		onlineUsers: [],
	});
	setAccessToken(null);
	queryClient.clear();
	useChatStore.setState({
		activeChatId: undefined,
		selectedChat: null,
		replyingTo: null,
		isSoundEnabled: false,
	});
	hoisted.sockets.length = 0;
});

describe("auth session concurrency", () => {
	it("deduplicates concurrent checkAuth calls and connects one socket", async () => {
		let resolveRefresh!: (value: { accessToken: string }) => void;
		let resolveUser!: (value: AuthResponse["user"]) => void;
		vi.mocked(authApi.refresh).mockReturnValue(
			new Promise((resolve) => {
				resolveRefresh = resolve;
			}),
		);
		vi.mocked(userApi.getCurrentUser).mockReturnValue(
			new Promise((resolve) => {
				resolveUser = resolve as (value: AuthResponse["user"]) => void;
			}) as ReturnType<typeof userApi.getCurrentUser>,
		);

		const first = useAuthStore.getState().checkAuth();
		const second = useAuthStore.getState().checkAuth();
		expect(second).toBe(first);

		await waitFor(() => expect(authApi.refresh).toHaveBeenCalledTimes(1));
		resolveRefresh({ accessToken: "boot-token" });
		await waitFor(() =>
			expect(userApi.getCurrentUser).toHaveBeenCalledTimes(1),
		);
		resolveUser(demoUser);
		await Promise.all([first, second]);

		expect(authApi.refresh).toHaveBeenCalledTimes(1);
		expect(userApi.getCurrentUser).toHaveBeenCalledTimes(1);
		expect(hoisted.io).toHaveBeenCalledTimes(1);
		expect(hoisted.sockets[0]?.authToken()).toBe("boot-token");
		expect(useAuthStore.getState()).toMatchObject({
			user: demoUser,
			isAuthenticated: true,
			isLoading: false,
			socket: hoisted.sockets[0],
		});
	});

	it("does not let a delayed checkAuth overwrite an explicit demo login", async () => {
		let resolveOldUser!: (value: AuthResponse["user"]) => void;
		let resolveLogin!: (value: AuthResponse) => void;
		vi.mocked(authApi.refresh).mockResolvedValue({ accessToken: "old-token" });
		vi.mocked(userApi.getCurrentUser).mockReturnValue(
			new Promise((resolve) => {
				resolveOldUser = resolve as (value: AuthResponse["user"]) => void;
			}) as ReturnType<typeof userApi.getCurrentUser>,
		);
		vi.mocked(authApi.login).mockReturnValue(
			new Promise((resolve) => {
				resolveLogin = resolve;
			}),
		);

		const check = useAuthStore.getState().checkAuth();
		await waitFor(() =>
			expect(userApi.getCurrentUser).toHaveBeenCalledTimes(1),
		);

		// Demo login starts while the old session's /user response is pending.
		const login = useAuthStore
			.getState()
			.login("demo@threadx.app", "ThreadxDemo!2026");
		expect(authApi.login).not.toHaveBeenCalled();

		// The old checkAuth response resolves; its result must be ignored and
		// the explicit login must only start after the check settles.
		resolveOldUser(oldAda);
		await check;
		await waitFor(() =>
			expect(authApi.login).toHaveBeenCalledTimes(1),
		);
		resolveLogin({ accessToken: "demo-token", user: demoUser });
		await login;

		expect(useAuthStore.getState()).toMatchObject({
			user: demoUser,
			isAuthenticated: true,
			isLoading: false,
		});
		expect(getAccessToken()).toBe("demo-token");
		expect(hoisted.io).toHaveBeenCalledTimes(1);
		expect(hoisted.sockets[0]?.authToken()).toBe("demo-token");
	});

	it("lets demo login proceed after an in-flight refresh fails", async () => {
		let rejectRefresh!: (error: unknown) => void;
		vi.mocked(authApi.refresh).mockReturnValue(
			new Promise((_resolve, reject) => {
				rejectRefresh = reject;
			}),
		);
		vi.mocked(authApi.login).mockResolvedValue({
			accessToken: "demo-token",
			user: demoUser,
		});

		const check = useAuthStore.getState().checkAuth();
		await waitFor(() => expect(authApi.refresh).toHaveBeenCalledTimes(1));
		const login = useAuthStore
			.getState()
			.login("demo@threadx.app", "ThreadxDemo!2026");
		expect(authApi.login).not.toHaveBeenCalled();

		rejectRefresh({ statusCode: 401, message: "No refresh token" });
		await check;
		await login;

		expect(useAuthStore.getState()).toMatchObject({
			user: demoUser,
			isAuthenticated: true,
			isLoading: false,
		});
		expect(getAccessToken()).toBe("demo-token");
		expect(userApi.getCurrentUser).not.toHaveBeenCalled();
	});

	it("replaces a connected socket owned by a different user and ignores stale events", () => {
		useAuthStore.setState({
			user: oldAda,
			isAuthenticated: true,
			isLoading: false,
		});
		useAuthStore.getState().connectSocket();
		const oldSocket = hoisted.sockets[0]!;
		oldSocket.connected = true;

		setAccessToken("demo-token");
		useAuthStore.setState({ user: demoUser });
		useAuthStore.getState().connectSocket();

		expect(oldSocket.removedListeners).toBeGreaterThan(0);
		expect(oldSocket.disconnected).toBeGreaterThan(0);
		expect(hoisted.io).toHaveBeenCalledTimes(2);
		const newSocket = hoisted.sockets[1]!;
		expect(newSocket.authToken()).toBe("demo-token");
		expect(useAuthStore.getState().socket).toBe(newSocket);
		expect(useAuthStore.getState().onlineUsers).toEqual([]);

		newSocket.emit("getOnlineUsers", ["demo-id"]);
		expect(useAuthStore.getState().onlineUsers).toEqual(["demo-id"]);
		// Reusing the same connected user socket keeps working without a third.
		newSocket.connected = true;
		useAuthStore.getState().connectSocket();
		expect(hoisted.io).toHaveBeenCalledTimes(2);
	});

	it("disconnects and clears user caches on logout even when the API call fails", async () => {
		const consoleSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => {});
		vi.mocked(authApi.logout).mockRejectedValue(new Error("network down"));
		useAuthStore.setState({
			user: demoUser,
			isAuthenticated: true,
			isLoading: false,
		});
		useAuthStore.getState().connectSocket();
		const socket = hoisted.sockets[0]!;
		socket.connected = true;
		setAccessToken("demo-token");
		queryClient.setQueryData(["chats"], [chat]);
		useChatStore.setState({
			activeChatId: chat.id,
			selectedChat: chat,
			replyingTo: {
				_id: "msg-1",
				senderId: "ada-id",
				conversationId: chat.id,
				text: "hello",
				createdAt: "2026-01-01T00:00:00.000Z",
				updatedAt: "2026-01-01T00:00:00.000Z",
			},
		});

		await expect(useAuthStore.getState().logout()).resolves.toBeUndefined();

		expect(socket.removedListeners).toBeGreaterThan(0);
		expect(socket.disconnected).toBeGreaterThan(0);
		expect(useAuthStore.getState()).toMatchObject({
			user: null,
			isAuthenticated: false,
			isLoading: false,
			socket: null,
			onlineUsers: [],
		});
		expect(getAccessToken()).toBeNull();
		expect(queryClient.getQueryData(["chats"])).toBeUndefined();
		expect(useChatStore.getState()).toMatchObject({
			activeChatId: undefined,
			selectedChat: null,
			replyingTo: null,
		});
		expect(consoleSpy).toHaveBeenCalled();
	});
});
