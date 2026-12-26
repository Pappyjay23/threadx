import { describe, expect, it, vi } from "vitest";
import {
	resetDemoWorkspaceIfAlone,
	type DemoResetDeps,
} from "../utils/demoReset.utils.js";

const createDeps = (overrides: Partial<DemoResetDeps> = {}) => ({
	getOnlineUserIds: vi.fn<() => string[]>(() => []),
	hasOnlineDemoUser: vi.fn<(ids: string[]) => Promise<boolean>>(
		async () => false,
	),
	seedDemoData: vi.fn(async () => ({
		users: 4,
		conversations: 5,
		messages: 26,
	})),
	onResetError: vi.fn(),
	...overrides,
});

describe("resetDemoWorkspaceIfAlone", () => {
	it("resets when no user is online", async () => {
		const deps = createDeps();

		await resetDemoWorkspaceIfAlone(deps);

		expect(deps.seedDemoData).toHaveBeenCalledTimes(1);
		expect(deps.hasOnlineDemoUser).not.toHaveBeenCalled();
	});

	it("does not reset while a demo user is online", async () => {
		const deps = createDeps({
			getOnlineUserIds: vi.fn(() => ["demo-id"]),
			hasOnlineDemoUser: vi.fn(async () => true),
		});

		await resetDemoWorkspaceIfAlone(deps);

		expect(deps.hasOnlineDemoUser).toHaveBeenCalledWith(["demo-id"]);
		expect(deps.seedDemoData).not.toHaveBeenCalled();
	});

	it("resets when only real (non-demo) users are online", async () => {
		const deps = createDeps({
			getOnlineUserIds: vi.fn(() => ["real-user-id"]),
			hasOnlineDemoUser: vi.fn(async () => false),
		});

		await resetDemoWorkspaceIfAlone(deps);

		expect(deps.seedDemoData).toHaveBeenCalledTimes(1);
	});

	it("swallows reset failures so login can continue", async () => {
		const error = new Error("seed failed");
		const deps = createDeps({
			seedDemoData: vi.fn(async () => {
				throw error;
			}),
		});

		await expect(resetDemoWorkspaceIfAlone(deps)).resolves.toBeUndefined();

		expect(deps.onResetError).toHaveBeenCalledWith(error);
	});

	it("coalesces concurrent callers into one reset", async () => {
		let finishReset!: (value: unknown) => void;
		const seedDemoData = vi.fn(
			() =>
				new Promise((resolve) => {
					finishReset = resolve;
				}),
		);
		const deps = createDeps({ seedDemoData });

		const first = resetDemoWorkspaceIfAlone({ ...deps });
		await vi.waitFor(() => expect(seedDemoData).toHaveBeenCalledTimes(1));
		const second = resetDemoWorkspaceIfAlone({ ...deps });
		await vi.waitFor(() =>
			expect(deps.getOnlineUserIds).toHaveBeenCalledTimes(2),
		);

		finishReset({ users: 4, conversations: 5, messages: 26 });
		await Promise.all([first, second]);

		expect(seedDemoData).toHaveBeenCalledTimes(1);
	});
});
