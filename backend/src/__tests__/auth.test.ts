import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import app from "../app.js";
import { ENV } from "../config/env.config.js";
import PasswordResetToken from "../models/passwordResetToken.model.js";
import RefreshToken from "../models/refreshToken.model.js";
import User from "../models/user.model.js";
import { clearTestDb, connectTestDb, disconnectTestDb } from "../test/db.js";
import { getCookie } from "../test/helpers.js";
import {
	generatePasswordResetToken,
	getPasswordResetTokenExpiry,
	hashToken,
} from "../utils/token.utils.js";

const SIGNUP = {
	firstName: "Ada",
	lastName: "Lovelace",
	email: "ada@example.com",
	password: "Password123",
};

const signup = (overrides: Record<string, unknown> = {}) =>
	request(app)
		.post("/api/auth/signup")
		.send({ ...SIGNUP, ...overrides });

beforeAll(async () => {
	await connectTestDb();
});

afterAll(async () => {
	await disconnectTestDb();
});

beforeEach(async () => {
	await clearTestDb();
});

describe("POST /api/auth/signup", () => {
	it("creates a user, returns a sanitized payload and sets the refresh cookie", async () => {
		const res = await signup();

		expect(res.status).toBe(201);
		expect(res.body.success).toBe(true);
		expect(res.body.data.user).toMatchObject({
			email: SIGNUP.email,
			firstName: SIGNUP.firstName,
			lastName: SIGNUP.lastName,
			isDemo: false,
		});
		expect(res.body.data.user.password).toBeUndefined();
		expect(typeof res.body.data.accessToken).toBe("string");

		const cookie = getCookie(res, "refreshToken");
		expect(cookie).toBeTruthy();
		const rawCookie = (res.headers["set-cookie"] as unknown as string[]).find(
			(value) => value.startsWith("refreshToken="),
		);
		expect(rawCookie).toMatch(/HttpOnly/i);

		expect(await User.countDocuments()).toBe(1);
		expect(await RefreshToken.countDocuments()).toBe(1);
	});

	it("rejects a duplicate email with 409", async () => {
		await signup();
		const duplicate = await signup({ firstName: "Someone" });

		expect(duplicate.status).toBe(409);
		expect(duplicate.body.success).toBe(false);
		expect(await User.countDocuments()).toBe(1);
	});

	it("rejects invalid input with 400", async () => {
		const res = await signup({ email: "not-an-email", password: "123" });

		expect(res.status).toBe(400);
		expect(res.body.message).toBe("Validation failed");
		expect(await User.countDocuments()).toBe(0);
	});
});

describe("POST /api/auth/login", () => {
	beforeEach(async () => {
		await signup();
	});

	it("logs in with valid credentials", async () => {
		const res = await request(app).post("/api/auth/login").send({
			email: SIGNUP.email,
			password: SIGNUP.password,
		});

		expect(res.status).toBe(200);
		expect(res.body.data.user.email).toBe(SIGNUP.email);
		expect(typeof res.body.data.accessToken).toBe("string");
		expect(getCookie(res, "refreshToken")).toBeTruthy();
	});

	it("rejects a wrong password and an unknown email with the same 401", async () => {
		const wrongPassword = await request(app)
			.post("/api/auth/login")
			.send({ email: SIGNUP.email, password: "WrongPassword1" });
		const unknownEmail = await request(app)
			.post("/api/auth/login")
			.send({ email: "nobody@example.com", password: "Password123" });

		expect(wrongPassword.status).toBe(401);
		expect(unknownEmail.status).toBe(401);
		expect(wrongPassword.body.message).toBe("Invalid email or password");
		expect(unknownEmail.body.message).toBe("Invalid email or password");
	});
});

describe("POST /api/auth/refresh", () => {
	it("rotates the refresh token and rejects reuse of the old one", async () => {
		const signupRes = await signup();
		const firstCookie = getCookie(signupRes, "refreshToken");
		expect(firstCookie).toBeTruthy();

		const firstRefresh = await request(app)
			.post("/api/auth/refresh")
			.set("Cookie", firstCookie!);

		expect(firstRefresh.status).toBe(200);
		expect(typeof firstRefresh.body.data.accessToken).toBe("string");
		const secondCookie = getCookie(firstRefresh, "refreshToken");
		expect(secondCookie).toBeTruthy();
		expect(secondCookie).not.toBe(firstCookie);

		// Old token was consumed by rotation.
		const replay = await request(app)
			.post("/api/auth/refresh")
			.set("Cookie", firstCookie!);
		expect(replay.status).toBe(401);

		// A near-simultaneous retry (e.g. a second tab) is rejected without
		// revoking the freshly rotated session.
		const secondRefresh = await request(app)
			.post("/api/auth/refresh")
			.set("Cookie", secondCookie!);
		expect(secondRefresh.status).toBe(200);
		expect(
			await RefreshToken.countDocuments({ rotatedAt: { $exists: false } }),
		).toBe(1);
	});

	it("revokes the whole session family when a rotated token is replayed after the grace window", async () => {
		const signupRes = await signup();
		const firstCookie = getCookie(signupRes, "refreshToken")!;

		const rotated = await request(app)
			.post("/api/auth/refresh")
			.set("Cookie", firstCookie);
		expect(rotated.status).toBe(200);
		const secondCookie = getCookie(rotated, "refreshToken")!;

		// Pretend the rotation happened a minute ago (outside the grace window).
		const firstToken = firstCookie.replace("refreshToken=", "");
		await RefreshToken.updateOne(
			{ tokenHash: hashToken(firstToken) },
			{ $set: { rotatedAt: new Date(Date.now() - 60_000) } },
		);

		const replay = await request(app)
			.post("/api/auth/refresh")
			.set("Cookie", firstCookie);
		expect(replay.status).toBe(401);
		expect(replay.body.message).toBe("Refresh token reuse detected");

		// The entire family — including the newest token — is revoked.
		expect(await RefreshToken.countDocuments()).toBe(0);
		const afterRevoke = await request(app)
			.post("/api/auth/refresh")
			.set("Cookie", secondCookie);
		expect(afterRevoke.status).toBe(401);
	});

	it("lets exactly one of two concurrent refreshes win without revoking the session", async () => {
		const signupRes = await signup();
		const cookie = getCookie(signupRes, "refreshToken")!;

		const [first, second] = await Promise.all([
			request(app).post("/api/auth/refresh").set("Cookie", cookie),
			request(app).post("/api/auth/refresh").set("Cookie", cookie),
		]);

		const statuses = [first.status, second.status].sort();
		expect(statuses).toEqual([200, 401]);
		expect(
			await RefreshToken.countDocuments({ rotatedAt: { $exists: false } }),
		).toBe(1);

		const winner = first.status === 200 ? first : second;
		const winnerCookie = getCookie(winner, "refreshToken")!;
		const next = await request(app)
			.post("/api/auth/refresh")
			.set("Cookie", winnerCookie);
		expect(next.status).toBe(200);
	});

	it("rejects missing or malformed refresh cookies", async () => {
		const missing = await request(app).post("/api/auth/refresh");
		const malformed = await request(app)
			.post("/api/auth/refresh")
			.set("Cookie", "refreshToken=not-a-jwt");

		expect(missing.status).toBe(401);
		expect(malformed.status).toBe(401);
	});
});

describe("POST /api/auth/logout", () => {
	it("revokes the stored refresh token", async () => {
		const signupRes = await signup();
		const cookie = getCookie(signupRes, "refreshToken")!;
		const accessToken = signupRes.body.data.accessToken as string;

		const logoutRes = await request(app)
			.post("/api/auth/logout")
			.set("Authorization", `Bearer ${accessToken}`)
			.set("Cookie", cookie);

		expect(logoutRes.status).toBe(200);
		expect(await RefreshToken.countDocuments()).toBe(0);

		const refreshAfterLogout = await request(app)
			.post("/api/auth/refresh")
			.set("Cookie", cookie);
		expect(refreshAfterLogout.status).toBe(401);
	});

	it("logs out with the refresh cookie alone, even without a valid access token", async () => {
		const signupRes = await signup();
		const cookie = getCookie(signupRes, "refreshToken")!;

		const logoutRes = await request(app)
			.post("/api/auth/logout")
			.set("Cookie", cookie);

		expect(logoutRes.status).toBe(200);
		expect(await RefreshToken.countDocuments()).toBe(0);
	});
});

describe("protectAuth middleware", () => {
	it("rejects missing, invalid, and expired access tokens", async () => {
		const signupRes = await signup();
		const userId = signupRes.body.data.user._id as string;

		const missing = await request(app).get("/api/user/");
		const invalid = await request(app)
			.get("/api/user/")
			.set("Authorization", "Bearer not-a-token");

		const expiredToken = jwt.sign(
			{ id: userId, email: SIGNUP.email },
			ENV.JWT_ACCESS_SECRET as string,
			{ expiresIn: -10 },
		);
		const expired = await request(app)
			.get("/api/user/")
			.set("Authorization", `Bearer ${expiredToken}`);

		expect(missing.status).toBe(401);
		expect(invalid.status).toBe(401);
		expect(expired.status).toBe(401);
		expect(expired.body.message).toBe("Token expired");
	});

	it("returns the current user for a valid token", async () => {
		const signupRes = await signup();
		const token = signupRes.body.data.accessToken as string;

		const res = await request(app)
			.get("/api/user/")
			.set("Authorization", `Bearer ${token}`);

		expect(res.status).toBe(200);
		expect(res.body.data.email).toBe(SIGNUP.email);
		expect(res.body.data.password).toBeUndefined();
	});
});

describe("password reset flow", () => {
	it("answers identically for unknown emails and creates no reset token", async () => {
		const unknown = await request(app)
			.post("/api/auth/forgot-password")
			.send({ email: "nobody@example.com" });

		expect(unknown.status).toBe(200);
		expect(unknown.body.message).toBe(
			"If an account exists for that email, a password reset link has been sent.",
		);
		expect(await PasswordResetToken.countDocuments()).toBe(0);
	});

	it("stores a hashed reset token on request and resets the password with a valid token", async () => {
		const signupRes = await signup();
		const originalRefreshCookie = getCookie(signupRes, "refreshToken")!;
		const user = await User.findOne({ email: SIGNUP.email });
		expect(user).toBeTruthy();

		// 1) The request endpoint stores only the hash of the emailed token.
		const forgot = await request(app)
			.post("/api/auth/forgot-password")
			.send({ email: SIGNUP.email });

		expect(forgot.status).toBe(200);
		expect(
			await PasswordResetToken.countDocuments({ userId: user!._id }),
		).toBe(1);

		// 2) A known raw token (hashed at rest) can be exchanged for a new password.
		const rawToken = generatePasswordResetToken();
		await PasswordResetToken.deleteMany({ userId: user!._id });
		await PasswordResetToken.create({
			userId: user!._id,
			tokenHash: hashToken(rawToken),
			expiresAt: getPasswordResetTokenExpiry(),
		});

		const reset = await request(app).post("/api/auth/reset-password").send({
			token: rawToken,
			newPassword: "NewPassword123",
			confirmPassword: "NewPassword123",
		});
		expect(reset.status).toBe(200);
		expect(
			await PasswordResetToken.countDocuments({ userId: user!._id }),
		).toBe(0);
		// Every existing session is revoked by a password reset.
		expect(await RefreshToken.countDocuments({ userId: user!._id })).toBe(0);
		const staleSession = await request(app)
			.post("/api/auth/refresh")
			.set("Cookie", originalRefreshCookie);
		expect(staleSession.status).toBe(401);

		const oldPasswordLogin = await request(app)
			.post("/api/auth/login")
			.send({ email: SIGNUP.email, password: SIGNUP.password });
		const newPasswordLogin = await request(app)
			.post("/api/auth/login")
			.send({ email: SIGNUP.email, password: "NewPassword123" });

		expect(oldPasswordLogin.status).toBe(401);
		expect(newPasswordLogin.status).toBe(200);
	});

	it("rejects an unknown or reused reset token", async () => {
		const res = await request(app).post("/api/auth/reset-password").send({
			token: "not-a-real-token",
			newPassword: "NewPassword123",
			confirmPassword: "NewPassword123",
		});

		expect(res.status).toBe(401);
		expect(res.body.message).toBe("Invalid or expired token");
	});
});

describe("upload signatures", () => {
	it("returns short-lived, folder-scoped Cloudinary signatures", async () => {
		const signupRes = await signup();
		const token = signupRes.body.data.accessToken as string;

		const profile = await request(app)
			.get("/api/auth/upload-profile-signature")
			.set("Authorization", `Bearer ${token}`);
		const message = await request(app)
			.get("/api/messages/upload-message-signature")
			.set("Authorization", `Bearer ${token}`);
		const group = await request(app)
			.get("/api/messages/upload-group-avatar-signature")
			.set("Authorization", `Bearer ${token}`);

		for (const res of [profile, message, group]) {
			expect(res.status).toBe(200);
			expect(res.body.allowedFormats).toBe("jpg,jpeg,png,webp,gif");
			expect(typeof res.body.publicId).toBe("string");
			expect(res.body.publicId.length).toBeGreaterThan(10);
			expect(typeof res.body.signature).toBe("string");
			expect(res.body.signature.length).toBeGreaterThan(20);
		}

		expect(profile.body.folder).toBe("threadx/profile-pictures");
		expect(message.body.folder).toBe("threadx/messages");
		expect(group.body.folder).toBe("threadx/group-avatars");
	});
});

describe("POST /api/auth/google", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("requires an authorization code instead of a raw access token", async () => {
		const res = await request(app)
			.post("/api/auth/google")
			.send({ accessToken: "legacy-access-token" });

		expect(res.status).toBe(400);
		expect(res.body.message).toBe("Validation failed");
	});

	it("rejects a code that Google refuses to exchange", async () => {
		vi.spyOn(OAuth2Client.prototype, "getToken").mockRejectedValue(
			new Error("invalid_grant"),
		);

		const res = await request(app)
			.post("/api/auth/google")
			.send({ code: "bad-code" });

		expect(res.status).toBe(401);
		expect(res.body.message).toBe("Google authentication failed");
		expect(await User.countDocuments()).toBe(0);
	});

	it("exchanges a valid code, verifies the ID token and creates a session", async () => {
		const getTokenSpy = vi
			.spyOn(OAuth2Client.prototype, "getToken")
			.mockResolvedValue({
				tokens: { id_token: "google-id-token" },
			} as never);
		vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValue({
			getPayload: () => ({
				email: "New.Person@example.com",
				email_verified: true,
				given_name: "New",
				family_name: "Person",
				picture: "https://lh3.googleusercontent.com/a/pic.png",
			}),
		} as never);

		const res = await request(app)
			.post("/api/auth/google")
			.send({ code: "valid-one-time-code" });

		expect(res.status).toBe(200);
		expect(res.body.data.user).toMatchObject({
			email: "new.person@example.com",
			firstName: "New",
			lastName: "Person",
			authProvider: "google",
		});
		expect(typeof res.body.data.accessToken).toBe("string");
		expect(getTokenSpy).toHaveBeenCalledWith({
			code: "valid-one-time-code",
			redirect_uri: "http://localhost:5173/auth/google/callback",
		});
		expect(await User.countDocuments({ email: "new.person@example.com" })).toBe(
			1,
		);
		expect(
			await RefreshToken.countDocuments({ rotatedAt: { $exists: false } }),
		).toBe(1);
	});

	it("uses an allowed browser Origin for the token-exchange redirect_uri", async () => {
		const getTokenSpy = vi
			.spyOn(OAuth2Client.prototype, "getToken")
			.mockRejectedValue(new Error("invalid_grant"));

		await request(app)
			.post("/api/auth/google")
			.set("Origin", "http://localhost:5174")
			.send({ code: "local-dev-code" });

		expect(getTokenSpy).toHaveBeenLastCalledWith({
			code: "local-dev-code",
			redirect_uri: "http://localhost:5174/auth/google/callback",
		});

		const blocked = await request(app)
			.post("/api/auth/google")
			.set("Origin", "https://evil.example")
			.send({ code: "disallowed-origin-code" });

		expect(blocked.status).toBe(403);
		expect(getTokenSpy).toHaveBeenCalledTimes(1);
	});

	it("rejects Google accounts whose email is not verified", async () => {
		vi.spyOn(OAuth2Client.prototype, "getToken").mockResolvedValue({
			tokens: { id_token: "google-id-token" },
		} as never);
		vi.spyOn(OAuth2Client.prototype, "verifyIdToken").mockResolvedValue({
			getPayload: () => ({
				email: "unverified@example.com",
				email_verified: false,
			}),
		} as never);

		const res = await request(app)
			.post("/api/auth/google")
			.send({ code: "some-code" });

		expect(res.status).toBe(401);
		expect(res.body.message).toBe("Google account email is not verified");
		expect(await User.countDocuments()).toBe(0);
	});
});
