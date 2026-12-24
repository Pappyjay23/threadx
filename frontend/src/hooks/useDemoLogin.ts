import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/config/demo";
import { useAuthStore } from "@/store/useAuthStore";
import { useServerStatus } from "@/store/useServerStatus";

/**
 * One-click sign-in into the public, pre-seeded demo workspace.
 * The label reflects the cold-start state of the free-tier API:
 * idle -> "Try the live demo" | waking -> "Waking the demo server…" | ready -> "Opening the demo…".
 */
export const useDemoLogin = () => {
	const navigate = useNavigate();
	const [isStarting, setIsStarting] = useState(false);
	const serverStatus = useServerStatus((state) => state.status);

	const startDemo = useCallback(async () => {
		if (isStarting) return;
		setIsStarting(true);

		try {
			await useAuthStore.getState().login(DEMO_EMAIL, DEMO_PASSWORD);
			navigate("/");
		} catch {
			// The auth store already surfaced a toast for the failure.
		} finally {
			setIsStarting(false);
		}
	}, [isStarting, navigate]);

	const label = isStarting
		? serverStatus === "ready"
			? "Opening the demo…"
			: "Waking the demo server…"
		: "Try the live demo";

	return { startDemo, isStarting, label };
};

export default useDemoLogin;
