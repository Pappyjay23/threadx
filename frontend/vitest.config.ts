import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [react()],
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "./src"),
		},
	},
	test: {
		environment: "jsdom",
		setupFiles: ["./src/test/setup.ts"],
		restoreMocks: true,
		// jsdom startup + React renders are slow on cold/loaded machines;
		// limiting workers keeps startup reliable on modest hardware.
		testTimeout: 20_000,
		hookTimeout: 30_000,
		maxWorkers: 2,
		exclude: ["node_modules/**", "dist/**", "dev-dist/**", "e2e/**"],
	},
});
