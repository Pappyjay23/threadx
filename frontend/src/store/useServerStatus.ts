import { create } from "zustand";
import { BASE_URL } from "@/config/axios";

export type ServerStatus = "unknown" | "waking" | "ready" | "unreachable";

const HEALTH_URL = `${(BASE_URL ?? "").replace(/\/+$/, "")}/health`;
const ATTEMPT_TIMEOUT_MS = 7_000;
const POLL_INTERVAL_MS = 2_000;
const OVERALL_TIMEOUT_MS = 120_000;

type ServerStatusState = {
	status: ServerStatus;
	startedAt: number | null;
	attempts: number;
	error: string | null;
	startProbe: () => Promise<boolean>;
	retry: () => Promise<boolean>;
};

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

let inFlightProbe: Promise<boolean> | null = null;

const pingHealth = async (): Promise<boolean> => {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);

	try {
		const response = await fetch(HEALTH_URL, {
			method: "GET",
			cache: "no-store",
			signal: controller.signal,
		});
		// The body is irrelevant; release the connection quietly.
		response.body?.cancel().catch(() => {});
		return response.ok;
	} catch {
		return false;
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

	while (Date.now() - startedAt < OVERALL_TIMEOUT_MS) {
		const ok = await pingHealth();
		useServerStatus.setState((state) => ({ attempts: state.attempts + 1 }));

		if (ok) {
			useServerStatus.setState({ status: "ready", error: null });
			return true;
		}

		if (Date.now() - startedAt >= OVERALL_TIMEOUT_MS) break;
		await sleep(POLL_INTERVAL_MS);
	}

	useServerStatus.setState({
		status: "unreachable",
		error: "The demo server did not wake up in time.",
	});
	return false;
};

/**
 * Starts a health probe (or joins the one already running). Resolves `true`
 * once GET /health responds OK. Retries automatically after `unreachable`.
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
