import type { Response } from "express";
import { ENV } from "../config/env.config.js";

export const sendSuccessResponse = <T>(
	res: Response,
	status: number,
	message: string,
	data?: T,
) => {
	res.status(status).json({
		success: true,
		message,
		data,
	});
};

export const sendErrorResponse = (
	res: Response,
	status: number,
	message: string,
	error?: unknown,
) => {
	res.status(status).json({
		success: false,
		message,
		error,
	});
};

const parseUrl = (value?: string) => {
	if (!value) {
		return null;
	}

	try {
		return new URL(value);
	} catch {
		return null;
	}
};

const getConfiguredClientOrigin = () => {
	const configured = parseUrl(ENV.CLIENT_URL);

	if (!configured || !["http:", "https:"].includes(configured.protocol)) {
		return null;
	}

	return `${configured.protocol}//${configured.host}`;
};

/**
 * Reset links are always built from the configured CLIENT_URL — never from
 * request input — so an attacker cannot redirect a victim's reset email to a
 * domain they control.
 */
export const getPasswordResetBaseUrl = () => {
	const configuredOrigin = getConfiguredClientOrigin();
	if (configuredOrigin) {
		return configuredOrigin;
	}

	if (ENV.NODE_ENV === "production") {
		throw new Error("CLIENT_URL must be a valid http(s) URL in production");
	}

	return "http://localhost:5173";
};
