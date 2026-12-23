import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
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
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(originValidator(allowedOrigins));

app.get("/health", (_, res) => {
	res.json({ status: "ok", message: "ThreadX API is running" });
});

app.use("/api/auth", authRoutes);
app.use("/api/user", userRoutes);
app.use("/api/messages", messageRoutes);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
	if (err.message === "Not allowed by CORS") {
		return res.status(403).json({
			success: false,
			message: "Origin not allowed",
		});
	}

	console.error(err.stack);

	res.status(500).json({
		success: false,
		message: "Internal server error",
	});
});

export default app;
