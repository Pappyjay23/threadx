import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		environment: "node",
		include: ["src/**/*.test.ts"],
		setupFiles: ["./src/test/setup.ts"],
		// Integration suites share one test database and the Socket.IO server.
		// Reusing a single worker keeps the heavy module graph (mongoose,
		// socket.io, express) loaded once instead of per file.
		fileParallelism: false,
		isolate: false,
		testTimeout: 30_000,
		hookTimeout: 60_000,
	},
});
