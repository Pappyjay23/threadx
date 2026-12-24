import { isSpoofedBot } from "@arcjet/inspect";
import type { AuthRequest } from "./auth.middleware.js";
import type { NextFunction, Response } from "express";
import { ENV } from "../config/env.config.js";
import { logger } from "../config/logger.config.js";

export const arcjetProtection = (ajInstance: any) => {
	return async (req: AuthRequest, res: Response, next: NextFunction) => {
		// Tests never call out to Arcjet; in local dev without a key the guard
		// fails open (production requires ARCJET_KEY once env validation lands).
		if (
			ENV.NODE_ENV === "test" ||
			(!ENV.ARCJET_KEY && ENV.NODE_ENV !== "production")
		) {
			return next();
		}

		try {
			const decision = await ajInstance.protect(req, {
				fingerprint: req.user?.id || req.ip,
			});

			if (decision.isDenied()) {
				if (decision.reason.isRateLimit()) {
					return res
						.status(429)
						.json({ message: "Too many requests. Please try again later." });
				} else if (decision.reason.isBot()) {
					return res.status(403).json({ message: "No bots allowed" });
				} else {
					return res
						.status(403)
						.json({ message: "Access denied by security policy." });
				}
			}

			if (decision.results.some(isSpoofedBot)) {
				return res.status(403).json({
					error: "Spoofed bot detected",
					message: "Malicious bot activity detected.",
				});
			}

			next();
		} catch (error) {
			logger.warn({ err: error }, "Arcjet middleware error — failing open");
			next();
		}
	};
};
