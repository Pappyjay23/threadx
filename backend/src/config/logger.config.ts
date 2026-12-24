import pino from "pino";
import { ENV } from "./env.config.js";

/**
 * Structured JSON logger (silent under NODE_ENV=test). Sensitive headers are
 * redacted so request logs never leak tokens or cookies.
 */
const configuredLevel = process.env.LOG_LEVEL?.trim();

export const logger = pino({
	level: configuredLevel || (ENV.NODE_ENV === "test" ? "silent" : "info"),
	base: { service: "threadx-api" },
	redact: {
		paths: [
			"req.headers.authorization",
			"req.headers.cookie",
			'res.headers["set-cookie"]',
		],
		censor: "[redacted]",
	},
});
