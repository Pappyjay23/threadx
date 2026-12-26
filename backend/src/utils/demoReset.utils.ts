import { logger } from "../config/logger.config.js";
import { getOnlineUserIds } from "../config/socket.config.js";
import User from "../models/user.model.js";
import { seedDemoData } from "../scripts/seed.js";

export type DemoResetDeps = {
	getOnlineUserIds: () => string[];
	hasOnlineDemoUser: (onlineIds: string[]) => Promise<boolean>;
	seedDemoData: () => Promise<unknown>;
	onResetError: (error: unknown) => void;
};

const defaultDeps: DemoResetDeps = {
	getOnlineUserIds,
	hasOnlineDemoUser: async (onlineIds) =>
		Boolean(
			await User.exists({
				isDemo: true,
				_id: { $in: onlineIds },
			}),
		),
	seedDemoData,
	onResetError: (error) =>
		logger.error(
			{ err: error },
			"Failed to reset demo workspace before login",
		),
};

let pendingDemoReset: Promise<void> | null = null;

/**
 * Sequential visitors should see a pristine showcase workspace, but a new
 * demo login must not wipe an active session (e.g. Demo + Ada testing
 * realtime in two browsers). Reseed only when no demo user currently has an
 * active socket; concurrent first logins share one single-flight reset.
 */
export const resetDemoWorkspaceIfAlone = async (
	overrides: Partial<DemoResetDeps> = {},
): Promise<void> => {
	const deps = { ...defaultDeps, ...overrides };

	const onlineIds = deps.getOnlineUserIds();
	if (onlineIds.length > 0 && (await deps.hasOnlineDemoUser(onlineIds))) {
		return;
	}

	if (!pendingDemoReset) {
		pendingDemoReset = (async () => {
			try {
				await deps.seedDemoData();
			} catch (error) {
				deps.onResetError(error);
			} finally {
				pendingDemoReset = null;
			}
		})();
	}
	await pendingDemoReset;
};
