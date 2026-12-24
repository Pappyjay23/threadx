import { defineConfig, devices } from "@playwright/test";

const API_PORT = Number(process.env.E2E_API_PORT ?? 5055);
// 4321 avoids common dev ports and Windows dynamic-exclusion collisions.
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 4321);
const E2E_MONGODB_URI =
	process.env.E2E_MONGODB_URI ?? "mongodb://127.0.0.1:27017/threadx-e2e";

// Optional escape hatch for offline/restricted networks: point at an already
// installed Chromium instead of Playwright's pinned download.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
	testDir: "./e2e",
	// Generous base timeout: the free-tier/CI cold paths and two-context
	// realtime spec can be slow on modest machines. Waits resolve as soon as
	// conditions hold, so fast runners are unaffected.
	timeout: 90_000,
	expect: { timeout: 15_000 },
	fullyParallel: false,
	workers: 1,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
	use: {
		baseURL: `http://localhost:${WEB_PORT}`,
		trace: "retain-on-failure",
		// The PWA service worker is irrelevant for E2E and can serve stale assets.
		serviceWorkers: "block",
	},
	projects: [
		{
			name: "chromium",
			use: {
				...devices["Desktop Chrome"],
				...(executablePath ? { launchOptions: { executablePath } } : {}),
			},
		},
	],
	webServer: [
		{
			command: "npm run start:e2e",
			cwd: "../backend",
			url: `http://localhost:${API_PORT}/health`,
			reuseExistingServer: !process.env.CI,
			timeout: 120_000,
			env: {
				PORT: String(API_PORT),
				E2E_MONGODB_URI,
			},
		},
		{
			command: `npm run dev -- --port ${WEB_PORT} --strictPort`,
			cwd: ".",
			url: `http://localhost:${WEB_PORT}`,
			reuseExistingServer: !process.env.CI,
			timeout: 60_000,
			env: {
				VITE_THREADX_API_URL: `http://localhost:${API_PORT}`,
			},
		},
	],
});
