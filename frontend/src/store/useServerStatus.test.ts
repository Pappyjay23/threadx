import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	markServerUnreachable,
	startServerProbe,
	useServerStatus,
	waitForServer,
} from "./useServerStatus";

const resetStore = () =>
	useServerStatus.setState({
		status: "unknown",
		startedAt: null,
		attempts: 0,
		error: null,
	});

const setOnline = (online: boolean) => {
	Object.defineProperty(window.navigator, "onLine", {
		configurable: true,
		value: online,
	});
};

beforeEach(() => {
	resetStore();
	setOnline(true);
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const jsonResponse = (
	status = 200,
	body: unknown = { status: "ok", database: "connected" },
): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		headers: {
			get: (name: string) =>
				name.toLowerCase() === "content-type"
					? "application/json; charset=utf-8"
					: null,
		},
		json: async () => body,
		body: null,
	}) as unknown as Response;

const htmlResponse = (status = 200): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		headers: {
			get: (name: string) =>
				name.toLowerCase() === "content-type"
					? "text/html; charset=utf-8"
					: null,
		},
		json: async () => {
			throw new Error("Unexpected HTML");
		},
		body: null,
	}) as unknown as Response;

const okResponse = jsonResponse();

describe("useServerStatus probe", () => {
	it("becomes ready on the first successful /ready check", async () => {
		const fetchMock = vi.fn().mockResolvedValue(okResponse);
		vi.stubGlobal("fetch", fetchMock);

		const probe = waitForServer();
		await vi.advanceTimersByTimeAsync(0);

		await expect(probe).resolves.toBe(true);
		expect(useServerStatus.getState().status).toBe("ready");
		expect(useServerStatus.getState().attempts).toBe(1);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		// Must not probe /health: EasyPrivacy blocks onrender.com/health.
		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringMatching(/\/ready$/),
			expect.objectContaining({
				cache: "no-store",
				headers: { Accept: "application/json" },
			}),
		);
	});

	it("keeps waking through loading pages/5xx and resolves when ready arrives", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(htmlResponse())
			.mockResolvedValueOnce(jsonResponse(503, { status: "unavailable" }))
			.mockResolvedValueOnce(okResponse);
		vi.stubGlobal("fetch", fetchMock);

		const probe = waitForServer();
		await vi.advanceTimersByTimeAsync(0);
		expect(useServerStatus.getState().status).toBe("waking");
		expect(useServerStatus.getState().attempts).toBe(1);

		await vi.advanceTimersByTimeAsync(2_000);
		expect(useServerStatus.getState().status).toBe("waking");
		expect(useServerStatus.getState().attempts).toBe(2);

		await vi.advanceTimersByTimeAsync(2_000);
		await expect(probe).resolves.toBe(true);
		expect(useServerStatus.getState().status).toBe("ready");
		expect(fetchMock).toHaveBeenCalledTimes(3);
	});

	it("dedupes concurrent callers onto a single in-flight probe", async () => {
		let resolveFetch!: (value: Response) => void;
		const fetchMock = vi.fn().mockImplementation(
			() =>
				new Promise<Response>((resolve) => {
					resolveFetch = resolve;
				}),
		);
		vi.stubGlobal("fetch", fetchMock);

		const first = waitForServer();
		const second = startServerProbe();
		expect(fetchMock).toHaveBeenCalledTimes(1);

		resolveFetch(okResponse);
		await vi.advanceTimersByTimeAsync(0);

		await expect(first).resolves.toBe(true);
		await expect(second).resolves.toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("fails fast when requests are blocked/rejected, then retries on demand", async () => {
		const fetchMock = vi
			.fn()
			.mockRejectedValue(new TypeError("Failed to fetch"));
		vi.stubGlobal("fetch", fetchMock);

		const probe = startServerProbe();
		await vi.advanceTimersByTimeAsync(10_000);

		await expect(probe).resolves.toBe(false);
		expect(useServerStatus.getState().status).toBe("unreachable");
		expect(useServerStatus.getState().error).toMatch(/browser blocker/i);
		expect(fetchMock).toHaveBeenCalledTimes(3);

		fetchMock.mockResolvedValue(okResponse);
		const retry = useServerStatus.getState().retry();
		await vi.advanceTimersByTimeAsync(0);

		await expect(retry).resolves.toBe(true);
		expect(useServerStatus.getState().status).toBe("ready");
	});

	it("fails fast when /ready is missing or returns a non-JSON error", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(jsonResponse(404, { message: "Route not found" }));
		vi.stubGlobal("fetch", fetchMock);

		const probe = startServerProbe();
		await vi.advanceTimersByTimeAsync(10_000);

		await expect(probe).resolves.toBe(false);
		expect(useServerStatus.getState().status).toBe("unreachable");
		expect(useServerStatus.getState().error).toMatch(
			/updating or unavailable/i,
		);
		expect(fetchMock).toHaveBeenCalledTimes(4);
	});

	it("times out when the API keeps returning 5xx, then retries successfully", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(jsonResponse(503, { status: "unavailable" }));
		vi.stubGlobal("fetch", fetchMock);

		const probe = startServerProbe();
		await vi.advanceTimersByTimeAsync(130_000);

		await expect(probe).resolves.toBe(false);
		expect(useServerStatus.getState().status).toBe("unreachable");
		expect(useServerStatus.getState().error).toMatch(
			/taking longer than expected/i,
		);
		expect(fetchMock.mock.calls.length).toBeGreaterThan(1);

		fetchMock.mockResolvedValue(okResponse);
		const retry = useServerStatus.getState().retry();
		await vi.advanceTimersByTimeAsync(0);

		await expect(retry).resolves.toBe(true);
		expect(useServerStatus.getState().status).toBe("ready");
	});

	it("fails immediately with an offline message and skips fetching", async () => {
		setOnline(false);
		const fetchMock = vi.fn().mockResolvedValue(okResponse);
		vi.stubGlobal("fetch", fetchMock);

		const probe = startServerProbe();
		await vi.advanceTimersByTimeAsync(0);

		await expect(probe).resolves.toBe(false);
		expect(useServerStatus.getState().status).toBe("unreachable");
		expect(useServerStatus.getState().error).toMatch(/offline/i);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("markServerUnreachable only downgrades a live ready state", () => {
		useServerStatus.setState({ status: "ready", startedAt: null, error: null });
		markServerUnreachable();
		expect(useServerStatus.getState().status).toBe("unreachable");
		expect(useServerStatus.getState().error).toContain("Lost connection");

		useServerStatus.setState({ status: "waking", error: null });
		markServerUnreachable();
		expect(useServerStatus.getState().status).toBe("waking");
	});
});
