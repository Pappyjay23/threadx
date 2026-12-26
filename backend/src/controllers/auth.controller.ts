import crypto from "node:crypto";
import type { CookieOptions, Request, Response } from "express";
import jwt from "jsonwebtoken";
import z from "zod";
import { OAuth2Client } from "google-auth-library";
import { ENV } from "../config/env.config.js";
import { logger } from "../config/logger.config.js";
import { isAllowedOrigin } from "../config/socket.config.js";
import type { AuthRequest } from "../middlewares/auth.middleware.js";
import RefreshToken from "../models/refreshToken.model.js";
import User from "../models/user.model.js";
import PasswordResetToken from "../models/passwordResetToken.model.js";
import {
	forgotPasswordSchema,
	googleAuthSchema,
	loginSchema,
	resetPasswordSchema,
	signupSchema,
} from "../schemas/auth.schema.js";
import {
	getPasswordResetBaseUrl,
	sendErrorResponse,
	sendSuccessResponse,
} from "../utils/response.utils.js";
import {
	generateAccessToken,
	generateRefreshToken,
	generatePasswordResetToken,
	getRefreshTokenExpiry,
	getRefreshTokenExpiryMs,
	getPasswordResetTokenExpiry,
	hashToken,
} from "../utils/token.utils.js";
import {
	sendPasswordResetConfirmationEmail,
	sendPasswordResetEmail,
	sendWelcomeEmail,
} from "../utils/email.utils.js";
import {
	CLOUDINARY_FOLDERS,
	createUploadSignature,
	destroyCloudinaryAsset,
	isCloudinaryUrlForFolder,
} from "../utils/cloudinary.utils.js";
import { resetDemoWorkspaceIfAlone } from "../utils/demoReset.utils.js";

const googleClient = new OAuth2Client(
	ENV.GOOGLE_CLIENT_ID,
	ENV.GOOGLE_CLIENT_SECRET,
);

const GOOGLE_CALLBACK_PATH = "/auth/google/callback";

/**
 * Google's redirect UX requires the token exchange to send the exact
 * `redirect_uri` used in the authorization request. Derive it from the
 * browser Origin (validated against our allowed origins) and fall back to
 * CLIENT_URL for non-browser callers/tests.
 */
const getGoogleRedirectUri = (req: Request): string | null => {
	const candidates = [req.headers.origin, ENV.CLIENT_URL];

	for (const candidate of candidates) {
		if (typeof candidate !== "string" || !candidate) continue;
		const origin = candidate.replace(/\/+$/, "");
		if (isAllowedOrigin(origin)) {
			return `${origin}${GOOGLE_CALLBACK_PATH}`;
		}
	}

	return null;
};

/**
 * A rotated refresh token replayed within this window is treated as a benign
 * concurrent refresh (e.g. two tabs). After it, replay revokes the session.
 */
const REFRESH_REUSE_GRACE_MS = 15_000;

const getBaseCookieOptions = (): CookieOptions => {
	const isProduction = ENV.NODE_ENV === "production";

	return {
		httpOnly: true,
		secure: isProduction,
		sameSite: isProduction ? "none" : "strict",
	};
};

const getRefreshCookieOptions = (): CookieOptions => ({
	...getBaseCookieOptions(),
	maxAge: getRefreshTokenExpiryMs(),
});

const clearOptions = (options: CookieOptions) => {
	const { maxAge, ...rest } = options;
	return rest;
};

const createRefreshTokenSession = async (
	res: Response,
	userId: string,
	email: string,
) => {
	const accessToken = generateAccessToken(userId, email);
	const familyId = crypto.randomUUID();
	const refreshToken = generateRefreshToken(userId, familyId);
	const expiresAt = getRefreshTokenExpiry();

	await RefreshToken.create({
		userId,
		tokenHash: hashToken(refreshToken),
		familyId,
		expiresAt,
	});

	res.cookie("refreshToken", refreshToken, getRefreshCookieOptions());

	return accessToken;
};

export const signup = async (req: AuthRequest, res: Response) => {
	try {
		const validatedData = signupSchema.parse(req.body);
		const existingUser = await User.findOne({ email: validatedData.email });

		if (existingUser) {
			return sendErrorResponse(res, 409, "Email already in use");
		}

		const user = await User.create({
			firstName: validatedData.firstName,
			lastName: validatedData.lastName,
			email: validatedData.email,
			password: validatedData.password,
			authProvider: "email",
		});

		const accessToken = await createRefreshTokenSession(
			res,
			user._id.toString(),
			user.email,
		);

		sendSuccessResponse(res, 201, "User created successfully", {
			user: user.toJSON(),
			accessToken,
		});

		try {
			await sendWelcomeEmail(user.email, user.firstName, ENV.CLIENT_URL || "");
		} catch (error) {
			logger.error({ err: error }, "Error sending welcome email");
		}
	} catch (error: unknown) {
		if (error instanceof z.ZodError) {
			const errors = error.issues.map((issue) => ({
				message: issue.message,
			}));
			return sendErrorResponse(res, 400, "Validation failed", errors);
		}

		// Concurrent signups with the same email hit the unique index.
		if (
			typeof error === "object" &&
			error !== null &&
			"code" in error &&
			(error as { code?: number }).code === 11000
		) {
			return sendErrorResponse(res, 409, "Email already in use");
		}

		logger.error({ err: error }, "Error in signup");
		sendErrorResponse(res, 500, "Error creating account");
	}
};

export const login = async (req: AuthRequest, res: Response) => {
	try {
		const validatedData = loginSchema.parse(req.body);
		const user = await User.findOne({ email: validatedData.email });

		if (!user) {
			return sendErrorResponse(res, 401, "Invalid email or password");
		}

		const isPasswordValid = await User.comparePassword(
			validatedData.password,
			user.password || "",
		);

		if (!isPasswordValid) {
			return sendErrorResponse(res, 401, "Invalid email or password");
		}

		if (user.isDemo) {
			try {
				await resetDemoWorkspaceIfAlone();
			} catch (error) {
				// A reset failure must never block signing into the demo.
				logger.error({ err: error }, "Demo reset check failed");
			}
		}

		const accessToken = await createRefreshTokenSession(
			res,
			user._id.toString(),
			user.email,
		);

		sendSuccessResponse(res, 200, "Login successful", {
			user: user.toJSON(),
			accessToken,
		});
	} catch (error: unknown) {
		if (error instanceof z.ZodError) {
			const errors = error.issues.map((issue) => ({
				message: issue.message,
			}));
			return sendErrorResponse(res, 400, "Validation failed", errors);
		}

		logger.error({ err: error }, "Error in login");
		sendErrorResponse(res, 500, "Error logging in");
	}
};
export const googleAuth = async (req: Request, res: Response) => {
	try {
		const validatedData = googleAuthSchema.parse(req.body);

		if (!ENV.GOOGLE_CLIENT_ID || !ENV.GOOGLE_CLIENT_SECRET) {
			return sendErrorResponse(res, 503, "Google sign-in is not configured");
		}

		const redirectUri = getGoogleRedirectUri(req);
		if (!redirectUri) {
			return sendErrorResponse(res, 503, "Google sign-in is not configured");
		}

		// Exchange the single-use authorization code server-side (the client
		// secret never reaches the browser), then verify the returned ID token
		// against our client ID.
		let payload;
		try {
			const { tokens } = await googleClient.getToken({
				code: validatedData.code,
				redirect_uri: redirectUri,
			});
			if (!tokens.id_token) {
				return sendErrorResponse(res, 401, "Google authentication failed");
			}
			const ticket = await googleClient.verifyIdToken({
				idToken: tokens.id_token,
				audience: ENV.GOOGLE_CLIENT_ID,
			});
			payload = ticket.getPayload();
		} catch {
			return sendErrorResponse(res, 401, "Google authentication failed");
		}

		if (!payload?.email || payload.email_verified !== true) {
			return sendErrorResponse(
				res,
				401,
				"Google account email is not verified",
			);
		}

		const email = payload.email.toLowerCase();
		let user = await User.findOne({ email });

		if (!user) {
			user = await User.create({
				firstName:
					payload.given_name || payload.name?.split(" ")[0] || "User",
				email,
				authProvider: "google",
				...(payload.family_name ? { lastName: payload.family_name } : {}),
				...(payload.picture ? { picture: payload.picture } : {}),
			});

			try {
				await sendWelcomeEmail(
					user.email,
					user.firstName,
					ENV.CLIENT_URL || "",
				);
			} catch (error) {
				logger.error({ err: error }, "Error sending welcome email");
			}
		}

		const accessToken = await createRefreshTokenSession(
			res,
			user._id.toString(),
			user.email,
		);

		sendSuccessResponse(res, 200, "Google login successful", {
			user: user.toJSON(),
			accessToken,
		});
	} catch (error: unknown) {
		if (error instanceof z.ZodError) {
			const errors = error.issues.map((issue) => ({
				message: issue.message,
			}));
			return sendErrorResponse(res, 400, "Validation failed", errors);
		}

		logger.error({ err: error }, "Error in googleAuth");
		sendErrorResponse(res, 500, "Error authenticating with Google");
	}
};

// Works from the refresh cookie alone — an expired access token must not
// prevent a user from logging out.
export const logout = async (req: Request, res: Response) => {
	try {
		const refreshToken = req.cookies.refreshToken;

		if (refreshToken) {
			await RefreshToken.deleteOne({ tokenHash: hashToken(refreshToken) });
		}

		res.clearCookie("refreshToken", clearOptions(getRefreshCookieOptions()));

		sendSuccessResponse(res, 200, "Logged out successfully");
	} catch {
		sendErrorResponse(res, 500, "Error logging out");
	}
};

export const refresh = async (req: Request, res: Response) => {
	const clearRefreshCookie = () => {
		res.clearCookie("refreshToken", clearOptions(getRefreshCookieOptions()));
	};

	try {
		const refreshToken = req.cookies.refreshToken;

		if (!refreshToken) {
			return sendErrorResponse(res, 401, "Refresh token not provided");
		}

		let decoded: { id: string; family?: string };
		try {
			decoded = jwt.verify(
				refreshToken,
				ENV.JWT_REFRESH_SECRET as string,
			) as { id: string; family?: string };
		} catch (error) {
			clearRefreshCookie();
			const message =
				error instanceof jwt.TokenExpiredError
					? "Refresh token expired"
					: "Invalid refresh token";
			return sendErrorResponse(res, 401, message);
		}

		const user = await User.findById(decoded.id);
		if (!user) {
			clearRefreshCookie();
			return sendErrorResponse(res, 401, "User not found");
		}

		const tokenHash = hashToken(refreshToken);
		const now = new Date();
		const familyId = decoded.family ?? crypto.randomUUID();

		// Atomically claim an unused, unexpired token. Concurrent refreshes race
		// here; exactly one caller wins.
		const claimed = await RefreshToken.findOneAndUpdate(
			{
				tokenHash,
				userId: user._id,
				expiresAt: { $gt: now },
				rotatedAt: { $exists: false },
			},
			{ $set: { rotatedAt: now } },
			{ returnDocument: "before" },
		);

		if (!claimed) {
			const existing = await RefreshToken.findOne({
				tokenHash,
				userId: user._id,
			});

			if (existing?.rotatedAt) {
				const rotatedMsAgo = now.getTime() - existing.rotatedAt.getTime();

				if (rotatedMsAgo > REFRESH_REUSE_GRACE_MS) {
					// A consumed token was replayed after the grace window: treat the
					// whole session family as compromised and revoke it.
					await RefreshToken.deleteMany({
						userId: user._id,
						familyId: existing.familyId,
					});
					clearRefreshCookie();
					return sendErrorResponse(res, 401, "Refresh token reuse detected");
				}
			} else if (existing && existing.expiresAt.getTime() <= now.getTime()) {
				await RefreshToken.deleteOne({ _id: existing._id });
				clearRefreshCookie();
				return sendErrorResponse(res, 401, "Refresh token expired");
			}

			clearRefreshCookie();
			return sendErrorResponse(res, 401, "Unauthorized");
		}

		const newAccessToken = generateAccessToken(user._id.toString(), user.email);
		const newRefreshToken = generateRefreshToken(
			user._id.toString(),
			familyId,
		);

		await RefreshToken.create({
			userId: user._id,
			tokenHash: hashToken(newRefreshToken),
			familyId,
			expiresAt: getRefreshTokenExpiry(),
		});

		res.cookie("refreshToken", newRefreshToken, getRefreshCookieOptions());

		sendSuccessResponse(res, 200, "Token refreshed successfully", {
			accessToken: newAccessToken,
		});
	} catch (error) {
		logger.error({ err: error }, "Error in refresh");
		clearRefreshCookie();
		sendErrorResponse(res, 500, "Error refreshing token");
	}
};

const FORGOT_PASSWORD_MESSAGE =
	"If an account exists for that email, a password reset link has been sent.";

export const forgotPassword = async (req: Request, res: Response) => {
	try {
		const validatedData = forgotPasswordSchema.parse(req.body);
		const { email } = validatedData;

		// Always answer with the same 200 + message whether or not the account
		// exists, so the endpoint cannot be used to enumerate users.
		const user = await User.findOne({ email });

		if (user) {
			const resetToken = generatePasswordResetToken();
			const tokenHash = hashToken(resetToken);
			const expiresAt = getPasswordResetTokenExpiry();
			let createdTokenHash: string | null = null;

			try {
				const clientUrl = getPasswordResetBaseUrl();
				await PasswordResetToken.deleteMany({ userId: user._id });
				await PasswordResetToken.create({
					userId: user._id,
					tokenHash,
					expiresAt,
				});
				createdTokenHash = tokenHash;

				const resetLink = `${clientUrl}/reset-password?token=${encodeURIComponent(resetToken)}`;
				await sendPasswordResetEmail(user.email, user.firstName, resetLink);
			} catch (error) {
				if (createdTokenHash) {
					await PasswordResetToken.deleteOne({ tokenHash: createdTokenHash });
				}
				logger.error({ err: error }, "Error processing password reset email");
			}
		}

		return sendSuccessResponse(res, 200, FORGOT_PASSWORD_MESSAGE);
	} catch (error: unknown) {
		if (error instanceof z.ZodError) {
			const errors = error.issues.map((issue) => ({
				message: issue.message,
			}));
			return sendErrorResponse(res, 400, "Validation failed", errors);
		}

		logger.error({ err: error }, "Error in forgotPassword");
		return sendErrorResponse(
			res,
			500,
			"Something went wrong. Please try again later.",
		);
	}
};

export const resetPassword = async (req: Request, res: Response) => {
	try {
		const validatedData = resetPasswordSchema.parse(req.body);
		const { token, newPassword } = validatedData;

		const passwordResetToken = await PasswordResetToken.findOne({
			tokenHash: hashToken(token),
		});

		if (!passwordResetToken) {
			return sendErrorResponse(res, 401, "Invalid or expired token");
		}

		if (passwordResetToken.expiresAt.getTime() <= Date.now()) {
			await PasswordResetToken.deleteOne({ _id: passwordResetToken._id });
			return sendErrorResponse(res, 401, "Invalid or expired token");
		}

		const user = await User.findById(passwordResetToken.userId);
		if (!user) {
			await PasswordResetToken.deleteOne({ _id: passwordResetToken._id });
			return sendErrorResponse(res, 404, "User not found");
		}

		user.password = newPassword;
		await user.save();
		await PasswordResetToken.deleteMany({ userId: user._id });
		// Revoke every active session so a stolen refresh token cannot survive a reset.
		await RefreshToken.deleteMany({ userId: user._id });
		res.clearCookie("refreshToken", clearOptions(getRefreshCookieOptions()));

		try {
			await sendPasswordResetConfirmationEmail(
				user.email,
				user.firstName,
				ENV.CLIENT_URL || "",
			);
		} catch (error) {
			logger.error({ err: error }, "Error sending password reset confirmation email");
		}

		sendSuccessResponse(res, 200, "Password reset successful");
	} catch (error: unknown) {
		if (error instanceof z.ZodError) {
			const errors = error.issues.map((issue) => ({
				message: issue.message,
			}));
			return sendErrorResponse(res, 400, "Validation failed", errors);
		}

		logger.error({ err: error }, "Error in resetPassword");
		sendErrorResponse(res, 500, "Error resetting password");
	}
};

export const uploadProfileSignature = (_req: Request, res: Response) => {
	res.json(createUploadSignature(CLOUDINARY_FOLDERS.profilePictures));
};

export const updateProfile = async (req: AuthRequest, res: Response) => {
	try {
		const { profilePic } = (req.body ?? {}) as { profilePic?: unknown };

		if (!profilePic || typeof profilePic !== "string") {
			return res.status(400).json({ message: "Profile picture is required" });
		}

		if (
			!isCloudinaryUrlForFolder(profilePic, CLOUDINARY_FOLDERS.profilePictures)
		) {
			return res
				.status(400)
				.json({ message: "Profile picture must be a valid ThreadX upload" });
		}

		const userId = req.user?.id;
		const user = await User.findById(userId);
		if (!user) {
			return res.status(404).json({ message: "User not found" });
		}

		// Delete the previous Cloudinary asset if it was one of ours (best effort;
		// Google profile pictures are left untouched).
		if (user.picture) {
			await destroyCloudinaryAsset(user.picture);
		}

		const updatedUser = await User.findByIdAndUpdate(
			userId,
			{ picture: profilePic },
			{ returnDocument: "after" },
		).select("-password -__v");

		return res.status(200).json({
			message: "Profile picture updated successfully",
			user: updatedUser,
		});
	} catch (error) {
		logger.error({ err: error }, "Error in updateProfile");
		res.status(500).json({ message: "Internal server error" });
	}
};
