import { create } from "zustand";
import { BASE_URL } from "@/config/axios";

export type ServerStatus = "unknown" | "waking" | "ready" | "unreachable";

/**
 * Probe `/ready` rather than `/health`: the new endpoint also verifies the
 * database connection, and the EasyPrivacy filter list (uBlock Origin, AdGuard,
 * Brave Shields) blocks the onrender.com `/health` path with
 * ERR_BLOCKED_BY_CLIENT.
 */
const PROBE_URL = `${(BASE_URL ?? "").replace(/\/+$/, "")}/ready`;
const ATTEMPT_TIMEOUT_MS = 7_000;
const POLL_INTERVAL_MS = 2_000;
const OVERALL_TIMEOUT_MS = 120_000;
const FAST_NETWORK_FAILURE_LIMIT = 3;
const UNEXPECTED_RESPONSE_LIMIT = 4;

type ServerStatusState = {
	status: ServerStatus;
	startedAt: number | null;
	attempts: number;
	error: string | null;
	startProbe: () => Promise<boolean>;
	retry: () => Promise<boolean>;
};

type ProbeResult =
	| { kind: "ready" }
	| { kind: "offline" }
	| { kind: "timeout" }
	| { kind: "network"; fast: boolean }
	| { kind: "unexpected" }
	| { kind: "transient" };

const ERROR_MESSAGES = {
	offline: "You appear to be offline. Reconnect, then try again.",
	blocked:
		"Couldn't reach the demo server. Check your connection or allow this site in your browser blocker.",
	unexpected:
		"The demo API is updating or unavailable right now. Try again shortly.",
	timeout:
		"The demo server is taking longer than expected to wake up. Give it a moment and try again.",
} as const;

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

let inFlightProbe: Promise<boolean> | null = null;

const isHtmlResponse = (response: Response): boolean => {
	const contentType = response.headers?.get?.("content-type") ?? "";
	return contentType.toLowerCase().includes("text/html");
};

const pingReady = async (): Promise<ProbeResult> => {
	if (typeof navigator !== "undefined" && navigator.onLine === false) {
		return { kind: "offline" };
	}

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
	const startedAt = Date.now();

	try {
		const response = await fetch(PROBE_URL, {
			method: "GET",
			cache: "no-store",
			headers: { Accept: "application/json" },
			signal: controller.signal,
		});

		if (!response.ok) {
			response.body?.cancel().catch(() => {});
			// 4xx (missing route, blocked origin) won't resolve by polling;
			// 408/429 and 5xx (edge/proxy while waking) are worth retrying.
			if (
				response.status >= 400 &&
				response.status < 500 &&
				response.status !== 408 &&
				response.status !== 429
			) {
				return { kind: "unexpected" };
			}
			return { kind: "transient" };
		}

		// Render serves an HTML loading page while a free instance spins up.
		if (isHtmlResponse(response)) {
			response.body?.cancel().catch(() => {});
			return { kind: "transient" };
		}

		let body: unknown = null;
		try {
			body = await response.json();
		} catch {
			body = null;
		}
		const status =
			body && typeof body === "object"
				? (body as { status?: unknown }).status
				: undefined;
		return status === "ok" ? { kind: "ready" } : { kind: "unexpected" };
	} catch {
		if (controller.signal.aborted) {
			return { kind: "timeout" };
		}
		return { kind: "network", fast: Date.now() - startedAt < 1_000 };
	} finally {
		clearTimeout(timer);
	}
};

export const useServerStatus = create<ServerStatusState>(() => ({
	status: "unknown",
	startedAt: null,
	attempts: 0,
	error: null,
	startProbe: () => startServerProbe(),
	retry: () => startServerProbe(),
}));

const runProbe = async (): Promise<boolean> => {
	const startedAt = Date.now();
	useServerStatus.setState({
		status: "waking",
		startedAt,
		attempts: 0,
		error: null,
	});

	const fail = (error: string): false => {
		useServerStatus.setState({ status: "unreachable", error });
		return false;
	};

	let fastNetworkFailures = 0;
	let unexpectedResponses = 0;

	while (Date.now() - startedAt < OVERALL_TIMEOUT_MS) {
		const result = await pingReady();
		useServerStatus.setState((state) => ({ attempts: state.attempts + 1 }));

		if (result.kind === "ready") {
			useServerStatus.setState({ status: "ready", error: null });
			return true;
		}

		if (result.kind === "offline") {
			return fail(ERROR_MESSAGES.offline);
		}

		if (result.kind === "network") {
			unexpectedResponses = 0;
			fastNetworkFailures = result.fast ? fastNetworkFailures + 1 : 0;
			if (fastNetworkFailures >= FAST_NETWORK_FAILURE_LIMIT) {
				return fail(ERROR_MESSAGES.blocked);
			}
		} else if (result.kind === "unexpected") {
			fastNetworkFailures = 0;
			unexpectedResponses += 1;
			if (unexpectedResponses >= UNEXPECTED_RESPONSE_LIMIT) {
				return fail(ERROR_MESSAGES.unexpected);
			}
		} else {
			// Timeout or transient edge/loading-page response: keep polling
			// while Render wakes the free instance (~1 minute).
			fastNetworkFailures = 0;
			unexpectedResponses = 0;
		}

		if (Date.now() - startedAt >= OVERALL_TIMEOUT_MS) break;
		await sleep(POLL_INTERVAL_MS);
	}

	return fail(ERROR_MESSAGES.timeout);
};

/**
 * Starts a readiness probe (or joins the one already running). Resolves `true`
 * once GET /ready responds with `{ status: "ok" }`. Retries automatically
 * after `unreachable`.
 */
export const startServerProbe = (): Promise<boolean> => {
	if (useServerStatus.getState().status === "ready") {
		return Promise.resolve(true);
	}
	if (inFlightProbe) return inFlightProbe;

	inFlightProbe = runProbe().finally(() => {
		inFlightProbe = null;
	});
	return inFlightProbe;
};

/** Resolves `true` once the API is reachable, starting or retrying a probe if needed. */
export const waitForServer = (): Promise<boolean> => {
	if (useServerStatus.getState().status === "ready") {
		return Promise.resolve(true);
	}
	return startServerProbe();
};

/** Marks the API unreachable after a network-level failure while the UI was live. */
export const markServerUnreachable = () => {
	if (useServerStatus.getState().status === "ready") {
		useServerStatus.setState({
			status: "unreachable",
			startedAt: Date.now(),
			error: "Lost connection to the demo server.",
		});
	}
};

// Recover automatically when the browser regains connectivity after an
// offline / blocked failure, without waiting for a manual Retry click.
if (typeof window !== "undefined") {
	window.addEventListener("online", () => {
		const { status } = useServerStatus.getState();
		if (status === "unreachable" || status === "unknown") {
			void startServerProbe();
		}
	});
}
