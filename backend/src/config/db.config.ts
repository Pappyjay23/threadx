import mongoose from "mongoose";
import { ENV } from "./env.config.js";
import { logger } from "./logger.config.js";

const CONNECT_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [2_000, 4_000];
const SERVER_SELECTION_TIMEOUT_MS = 8_000;

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Connects to MongoDB, retrying transient failures (DNS blips, Atlas
 * failover) with backoff. Throws if every attempt fails, so the server
 * never starts listening without a database.
 */
export const connectDB = async () => {
	if (!ENV.MONGODB_URI) {
		throw new Error("MONGODB_URI is not set — check your environment variables");
	}

	let lastError: unknown;

	for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt += 1) {
		try {
			await mongoose.connect(ENV.MONGODB_URI, {
				serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
			});
			logger.info("Connected to MongoDB");
			return;
		} catch (error) {
			lastError = error;
			const retryDelay = RETRY_DELAYS_MS[attempt - 1];

			if (attempt < CONNECT_ATTEMPTS && retryDelay !== undefined) {
				logger.warn(
					{ err: error, attempt, maxAttempts: CONNECT_ATTEMPTS },
					`MongoDB connection attempt ${attempt}/${CONNECT_ATTEMPTS} failed — retrying in ${retryDelay / 1000}s`,
				);
				await mongoose.disconnect().catch(() => {});
				await sleep(retryDelay);
			}
		}
	}

	throw lastError instanceof Error
		? lastError
		: new Error("Error connecting to MongoDB");
};
