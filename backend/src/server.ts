import "./app.js";
import { connectDB } from "./config/db.config.js";
import { ENV } from "./config/env.config.js";
import { server } from "./config/socket.config.js";
import { ensureDemoData } from "./scripts/seed.js";

const PORT = ENV.PORT || 5001;

server.on("error", (error: NodeJS.ErrnoException) => {
	if (error.code === "EADDRINUSE") {
		console.error(
			`Port ${PORT} is already in use — another ThreadX backend is probably running. Stop it and try again.`,
		);
	} else {
		console.error("HTTP server error:", error);
	}
	process.exit(1);
});

const DEMO_MODE =
	(ENV.SEED_DEMO ?? "").toLowerCase() === "true" || ENV.SEED_DEMO === "1";

const seedDemoIfEnabled = async () => {
	if (!DEMO_MODE) return;

	try {
		const { seeded } = await ensureDemoData();
		console.log(
			seeded
				? "Demo workspace was stale or missing — refreshed."
				: "Demo workspace is fresh.",
		);
	} catch (error) {
		console.error("Demo workspace refresh failed:", error);
	}
};

connectDB()
	.then(async () => {
		await seedDemoIfEnabled();

		server.listen(PORT, () => {
			console.log(`Server running on port ${PORT}`);
		});
	})
	.catch((error) => {
		console.error(
			"Failed to connect to MongoDB — exiting:",
			error instanceof Error ? error.message : error,
		);
		process.exit(1);
	});
