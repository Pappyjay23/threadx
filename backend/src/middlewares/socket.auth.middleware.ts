import cookie from "cookie";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { ENV } from "../config/env.config.js";
import { logger } from "../config/logger.config.js";
import User from "../models/user.model.js";
import type { NextFunction } from "express";
import type { Socket } from "socket.io";

export interface AuthenticatedSocket extends Socket {
	user?: any;
	userId?: string;
}

export const socketAuthMiddleware = async (
	socket: AuthenticatedSocket,
	next: NextFunction,
) => {
	try {
		let token: string | undefined;

		// Try to get token from cookies first
		const rawCookies = socket.handshake.headers.cookie;
		if (rawCookies) {
			const parsedCookies = cookie.parse(rawCookies);
			token = parsedCookies.accessToken;
		}

		// Fallback: try auth token from handshake (for tunneled connections)
		if (!token && socket.handshake.auth?.token) {
			token = socket.handshake.auth.token;
		}

		if (!token) {
			logger.warn(
				"Socket connection rejected: No token found in cookies or auth",
			);
			return next(new Error("Unauthorized - No Token Provided"));
		}

		const decoded = jwt.verify(
			token,
			ENV.JWT_ACCESS_SECRET as string,
		) as JwtPayload;

		const user = await User.findById(decoded.id).select("-password -__v");
		if (!user) {
			logger.warn("Socket connection rejected: User not found");
			return next(new Error("User not found"));
		}

		socket.user = user;
		socket.userId = user._id.toString();

		logger.debug(
			{ userId: socket.userId },
			`Socket authenticated for user: ${user.firstName} ${user.lastName}`,
		);
		next();
	} catch (error: unknown) {
		logger.warn({ err: error }, "Error in socket authentication");
		next(new Error("Unauthorized - Authentication failed"));
	}
};
