import {
	AxiosError,
	type AxiosAdapter,
	type AxiosResponse,
	type InternalAxiosRequestConfig,
} from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axiosInstance, getErrorStatus, isNetworkError } from "./axios";
import { getAccessToken, setAccessToken } from "./token";

const makeResponse = (
	config: InternalAxiosRequestConfig,
	status: number,
	data: unknown,
): AxiosResponse => ({
	data,
	status,
	statusText: status === 200 ? "OK" : "Error",
	headers: {},
	config,
});

const makeHttpError = (
	config: InternalAxiosRequestConfig,
	status: number,
	data: unknown,
) =>
	new AxiosError(
		"Request failed",
		"ERR_BAD_REQUEST",
		config,
		{},
		makeResponse(config, status, data),
	);

type AdapterHolder = {
	defaults: { adapter?: typeof axiosInstance.defaults.adapter };
};

const holder = axiosInstance as unknown as AdapterHolder;
let originalAdapter: typeof axiosInstance.defaults.adapter;

beforeEach(() => {
	originalAdapter = holder.defaults.adapter;
	setAccessToken(null);
});

afterEach(() => {
	holder.defaults.adapter = originalAdapter;
	setAccessToken(null);
});

describe("error helpers", () => {
	it("getErrorStatus reads AxiosError responses and normalized errors", () => {
		expect(
			getErrorStatus({ isAxiosError: true, response: { status: 403 } }),
		).toBe(403);
		expect(getErrorStatus({ statusCode: 401, message: "x" })).toBe(401);
		expect(getErrorStatus({ statusCode: 0 })).toBeUndefined();
		expect(getErrorStatus(new Error("x"))).toBeUndefined();
		expect(getErrorStatus(null)).toBeUndefined();
	});

	it("isNetworkError detects missing responses and normalized network/timeout errors", () => {
		expect(isNetworkError({ isAxiosError: true, response: undefined })).toBe(
			true,
		);
		expect(
			isNetworkError({ isAxiosError: true, response: { status: 500 } }),
		).toBe(false);
		expect(isNetworkError({ statusCode: 0, error: "ERR_NETWORK" })).toBe(true);
		expect(isNetworkError({ statusCode: 0, error: "ERR_TIMEOUT" })).toBe(true);
		expect(isNetworkError({ statusCode: 404, error: "ERR_BAD_REQUEST" })).toBe(
			false,
		);
		expect(isNetworkError(null)).toBe(false);
	});
});

describe("refresh interceptor", () => {
	it("attaches the in-memory access token as a Bearer header", async () => {
		setAccessToken("memory-token");
		let seenAuthorization: string | undefined;

		const adapter: AxiosAdapter = async (config) => {
			seenAuthorization = config.headers?.Authorization as
				| string
				| undefined;
			return makeResponse(config, 200, { success: true, data: null });
		};
		holder.defaults.adapter = adapter;

		await axiosInstance.get("/user");
		expect(seenAuthorization).toBe("Bearer memory-token");
	});

	it("refreshes once for concurrent 401s and retries both requests with the new token", async () => {
		setAccessToken("expired-token");
		let refreshCalls = 0;
		const attempts: Record<string, number> = {};

		const adapter: AxiosAdapter = async (config) => {
			if (config.url === "/auth/refresh") {
				refreshCalls += 1;
				await new Promise((resolve) => setTimeout(resolve, 10));
				return makeResponse(config, 200, {
					success: true,
					data: { accessToken: "fresh-token" },
				});
			}

			const key = config.url ?? "";
			attempts[key] = (attempts[key] ?? 0) + 1;
			const authorization = config.headers?.Authorization;
			if (authorization === "Bearer fresh-token") {
				return makeResponse(config, 200, { success: true, data: key });
			}
			throw makeHttpError(config, 401, {
				success: false,
				message: "Token expired",
			});
		};
		holder.defaults.adapter = adapter;

		const [chats, contacts] = await Promise.all([
			axiosInstance.get("/messages/chats"),
			axiosInstance.get("/messages/contacts"),
		]);

		expect(chats.data.data).toBe("/messages/chats");
		expect(contacts.data.data).toBe("/messages/contacts");
		expect(refreshCalls).toBe(1);
		expect(attempts["/messages/chats"]).toBe(2);
		expect(attempts["/messages/contacts"]).toBe(2);
		expect(getAccessToken()).toBe("fresh-token");
	});

	it("dispatches auth:logout only when the refresh token is definitively rejected", async () => {
		setAccessToken("expired-token");
		const logoutListener = vi.fn();
		window.addEventListener("auth:logout", logoutListener);

		const adapter: AxiosAdapter = async (config) => {
			if (config.url === "/auth/refresh") {
				throw makeHttpError(config, 401, {
					success: false,
					message: "Unauthorized",
				});
			}
			throw makeHttpError(config, 401, {
				success: false,
				message: "Token expired",
			});
		};
		holder.defaults.adapter = adapter;

		await expect(axiosInstance.get("/user")).rejects.toMatchObject({
			statusCode: 401,
			message: "Unauthorized",
		});
		expect(logoutListener).toHaveBeenCalledTimes(1);
		window.removeEventListener("auth:logout", logoutListener);
	});

	it("keeps the session on transient network failures while refreshing", async () => {
		setAccessToken("expired-token");
		const logoutListener = vi.fn();
		window.addEventListener("auth:logout", logoutListener);

		const adapter: AxiosAdapter = async (config) => {
			if (config.url === "/auth/refresh") {
				throw new AxiosError("Network Error", "ERR_NETWORK", config);
			}
			throw makeHttpError(config, 401, {
				success: false,
				message: "Token expired",
			});
		};
		holder.defaults.adapter = adapter;

		await expect(axiosInstance.get("/user")).rejects.toMatchObject({
			statusCode: 0,
			error: "ERR_NETWORK",
		});
		expect(logoutListener).not.toHaveBeenCalled();
		window.removeEventListener("auth:logout", logoutListener);
	});
});
