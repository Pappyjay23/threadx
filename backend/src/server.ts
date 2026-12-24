import "./app.js";
import mongoose from "mongoose";
import { connectDB } from "./config/db.config.js";
import { ENV } from "./config/env.config.js";
import { logger } from "./config/logger.config.js";
import { io, server } from "./config/socket.config.js";
import { ensureDemoData } from "./scripts/seed.js";

const PORT = ENV.PORT || 5001;
const SHUTDOWN_TIMEOUT_MS = 10_000;
let isShuttingDown = false;

server.on("error", (error: NodeJS.ErrnoException) => {
	if (error.code === "EADDRINUSE") {
		logger.fatal(
			`Port ${PORT} is already in use — another ThreadX backend is probably running. Stop it and try again.`,
		);
	} else {
		logger.fatal({ err: error }, "HTTP server error");
	}
	process.exit(1);
});

const DEMO_MODE =
	(ENV.SEED_DEMO ?? "").toLowerCase() === "true" || ENV.SEED_DEMO === "1";

const seedDemoIfEnabled = async () => {
	if (!DEMO_MODE) return;

	try {
		const { seeded } = await ensureDemoData();
		logger.info(
			{ seeded },
			seeded
				? "Demo workspace was stale or missing — refreshed."
				: "Demo workspace is fresh.",
		);
	} catch (error) {
		logger.error({ err: error }, "Demo workspace refresh failed");
	}
};

/**
 * Graceful shutdown: stop accepting connections, disconnect Socket.IO clients,
 * then close the MongoDB connection. A hard timeout guarantees the process
 * still exits if a connection or query hangs (e.g. during a deploy restart).
 */
const shutdown = (signal: NodeJS.Signals) => {
	if (isShuttingDown) return;
	isShuttingDown = true;
	logger.info({ signal }, "Shutting down gracefully");

	const forceExit = setTimeout(() => {
		logger.error("Graceful shutdown timed out — forcing exit");
		process.exit(1);
	}, SHUTDOWN_TIMEOUT_MS);
	forceExit.unref();

	// `io.close()` disconnects all sockets and closes the underlying HTTP server.
	io.close(async (error?: Error) => {
		if (error) {
			logger.error({ err: error }, "Failed to close Socket.IO server");
		}
		try {
			await mongoose.disconnect();
			logger.info("Shutdown complete");
			process.exit(0);
		} catch (disconnectError) {
			logger.error(
				{ err: disconnectError },
				"Failed to disconnect MongoDB during shutdown",
			);
			process.exit(1);
		}
	});
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
	logger.error({ err: reason }, "Unhandled promise rejection");
});
process.on("uncaughtException", (error) => {
	logger.fatal({ err: error }, "Uncaught exception — exiting");
	process.exit(1);
});

connectDB()
	.then(async () => {
		await seedDemoIfEnabled();

		server.listen(PORT, () => {
			logger.info({ port: PORT }, "Server running");
		});
	})
	.catch((error) => {
		logger.fatal(
			{ err: error },
			`Failed to connect to MongoDB — exiting: ${error instanceof Error ? error.message : String(error)}`,
		);
		process.exit(1);
	});
