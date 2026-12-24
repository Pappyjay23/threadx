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

beforeEach(() => {
	resetStore();
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const okResponse = { ok: true, body: null } as unknown as Response;

describe("useServerStatus probe", () => {
	it("becomes ready on the first successful health check", async () => {
		const fetchMock = vi.fn().mockResolvedValue(okResponse);
		vi.stubGlobal("fetch", fetchMock);

		const probe = waitForServer();
		await vi.advanceTimersByTimeAsync(0);

		await expect(probe).resolves.toBe(true);
		expect(useServerStatus.getState().status).toBe("ready");
		expect(useServerStatus.getState().attempts).toBe(1);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("stays waking, then resolves once a retry succeeds", async () => {
		const fetchMock = vi
			.fn()
			.mockRejectedValueOnce(new TypeError("Failed to fetch"))
			.mockResolvedValueOnce(okResponse);
		vi.stubGlobal("fetch", fetchMock);

		const probe = waitForServer();
		await vi.advanceTimersByTimeAsync(0);
		expect(useServerStatus.getState().status).toBe("waking");
		expect(useServerStatus.getState().attempts).toBe(1);

		await vi.advanceTimersByTimeAsync(2_000);
		await expect(probe).resolves.toBe(true);
		expect(useServerStatus.getState().status).toBe("ready");
		expect(fetchMock).toHaveBeenCalledTimes(2);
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

	it("times out to unreachable, then retries successfully on demand", async () => {
		const fetchMock = vi
			.fn()
			.mockRejectedValue(new TypeError("Failed to fetch"));
		vi.stubGlobal("fetch", fetchMock);

		const probe = startServerProbe();
		await vi.advanceTimersByTimeAsync(130_000);

		await expect(probe).resolves.toBe(false);
		expect(useServerStatus.getState().status).toBe("unreachable");
		expect(useServerStatus.getState().error).toContain("did not wake up");
		expect(fetchMock.mock.calls.length).toBeGreaterThan(1);

		fetchMock.mockResolvedValue(okResponse);
		const retry = useServerStatus.getState().retry();
		await vi.advanceTimersByTimeAsync(0);

		await expect(retry).resolves.toBe(true);
		expect(useServerStatus.getState().status).toBe("ready");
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
