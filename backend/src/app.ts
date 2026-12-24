import { randomUUID } from "node:crypto";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { pinoHttp } from "pino-http";
import { ENV } from "./config/env.config.js";
import { logger } from "./config/logger.config.js";
import { allowedOrigins, app } from "./config/socket.config.js";
import { originValidator } from "./middlewares/origin.middleware.js";
import authRoutes from "./routes/auth.routes.js";
import messageRoutes from "./routes/message.routes.js";
import userRoutes from "./routes/user.routes.js";

/**
 * Express app wiring lives here (separate from server.ts) so tests can
 * import the app without starting the MongoDB connection or HTTP listener.
 * `app` itself is created in socket.config.ts because Socket.IO shares the
 * same HTTP server instance.
 */
if (ENV.NODE_ENV === "production") {
	// Behind Render's proxy: trust one hop so req.ip is the real client address
	// (used by Arcjet's fallback fingerprint).
	app.set("trust proxy", 1);
}

// Structured request logging with a per-request id (echoed as x-request-id).
app.use(
	pinoHttp({
		logger,
		genReqId: (req, res) => {
			const header = req.headers["x-request-id"];
			const id =
				typeof header === "string" && header ? header : randomUUID();
			res.setHeader("x-request-id", id);
			return id;
		},
		autoLogging: {
			// Probe traffic would otherwise flood logs on every warm-up poll.
			ignore: (req) => req.url === "/health" || req.url === "/ready",
		},
		customLogLevel: (_req, res, err) =>
			err || res.statusCode >= 500
				? "error"
				: res.statusCode >= 400
					? "warn"
					: "info",
	}),
);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(originValidator(allowedOrigins));

// Liveness: fast, no dependencies (used for cold-start warm-up).
app.get("/health", (_, res) => {
	res.json({ status: "ok", message: "ThreadX API is running" });
});

// Readiness: verifies the database is reachable before reporting healthy.
app.get("/ready", async (_req, res) => {
	if (mongoose.connection.readyState !== 1) {
		return res.status(503).json({
			status: "unavailable",
			database: "disconnected",
		});
	}

	try {
		await mongoose.connection.db?.admin().ping();
		return res.json({ status: "ok", database: "connected" });
	} catch (error) {
		logger.error({ err: error }, "Readiness check failed");
		return res.status(503).json({
			status: "unavailable",
			database: "unreachable",
		});
	}
});

app.use("/api/auth", authRoutes);
app.use("/api/user", userRoutes);
app.use("/api/messages", messageRoutes);

// Unknown routes return JSON instead of Express' default HTML 404 page.
app.use((_req: Request, res: Response) => {
	res.status(404).json({ success: false, message: "Route not found" });
});

app.use(
	(
		err: Error & { status?: number; type?: string },
		_req: Request,
		res: Response,
		_next: NextFunction,
	) => {
		if (err.message === "Not allowed by CORS") {
			return res.status(403).json({
				success: false,
				message: "Origin not allowed",
			});
		}

		// Malformed JSON bodies rejected by express.json().
		if (
			err instanceof SyntaxError &&
			err.status === 400 &&
			err.type === "entity.parse.failed"
		) {
			return res.status(400).json({
				success: false,
				message: "Malformed JSON body",
			});
		}

		// Mongoose validation / ObjectId cast errors that reach the error handler.
		if (err.name === "CastError" || err.name === "ValidationError") {
			return res.status(400).json({
				success: false,
				message: "Invalid request data",
			});
		}

		logger.error({ err }, "Unhandled error");

		res.status(500).json({
			success: false,
			message: "Internal server error",
		});
	},
);

export default app;
