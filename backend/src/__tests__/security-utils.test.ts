import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "../app.js";
import { parseEnv } from "../config/env.config.js";
import { isAllowedOrigin } from "../config/socket.config.js";
import { getPasswordResetBaseUrl } from "../utils/response.utils.js";

describe("app-level error handling", () => {
	it("returns JSON 404 for unknown routes", async () => {
		const res = await request(app).get("/api/does-not-exist");

		expect(res.status).toBe(404);
		expect(res.body).toEqual({
			success: false,
			message: "Route not found",
		});
	});

	it("returns JSON 400 for malformed JSON bodies", async () => {
		const res = await request(app)
			.post("/api/auth/login")
			.set("Content-Type", "application/json")
			.send("{not-valid-json");

		expect(res.status).toBe(400);
		expect(res.body.message).toBe("Malformed JSON body");
	});
});

describe("health probes & request ids", () => {
	it("answers /health and echoes x-request-id", async () => {
		const generated = await request(app).get("/health");
		expect(generated.status).toBe(200);
		expect(generated.body.status).toBe("ok");
		expect(generated.headers["x-request-id"]).toBeTruthy();

		const supplied = await request(app)
			.get("/health")
			.set("x-request-id", "req-123");
		expect(supplied.headers["x-request-id"]).toBe("req-123");
	});

	it("reports /ready unavailable without a database connection", async () => {
		const res = await request(app).get("/ready");
		expect(res.status).toBe(503);
		expect(res.body).toEqual({
			status: "unavailable",
			database: "disconnected",
		});
	});
});

describe("isAllowedOrigin (development/test mode)", () => {
	it("allows loopback origins on any port and non-browser requests", () => {
		expect(isAllowedOrigin(undefined)).toBe(true);
		expect(isAllowedOrigin("http://localhost:5173")).toBe(true);
		expect(isAllowedOrigin("http://localhost:5174")).toBe(true);
		expect(isAllowedOrigin("http://127.0.0.1:5180")).toBe(true);
		expect(isAllowedOrigin("http://[::1]:3000")).toBe(true);
		expect(isAllowedOrigin("https://localhost:4000")).toBe(true);
	});

	it("rejects non-loopback and look-alike origins", () => {
		expect(isAllowedOrigin("https://evil.example")).toBe(false);
		expect(isAllowedOrigin("http://localhost.evil.com:5173")).toBe(false);
		expect(isAllowedOrigin("https://localhost:5173.evil.com")).toBe(false);
		expect(isAllowedOrigin("http://localhost:5173/path")).toBe(false);
	});
});

describe("getPasswordResetBaseUrl", () => {
	it("uses only the configured CLIENT_URL, never request input", () => {
		expect(getPasswordResetBaseUrl()).toBe("http://localhost:5173");
	});
});

describe("parseEnv", () => {
	const base = {
		MONGODB_URI: "mongodb://127.0.0.1:27017/threadx",
		JWT_ACCESS_SECRET: "a".repeat(32),
		JWT_REFRESH_SECRET: "b".repeat(32),
	};

	it("applies defaults and treats empty optional values as unset", () => {
		const env = parseEnv({ ...base, ARCJET_KEY: "", PORT: "6000" });

		expect(env.NODE_ENV).toBe("development");
		expect(env.PORT).toBe(6000);
		expect(env.ARCJET_KEY).toBeUndefined();
	});

	it("fails with a readable error listing missing or weak keys", () => {
		expect(() => parseEnv({})).toThrow(/MONGODB_URI/);
		expect(() =>
			parseEnv({ ...base, JWT_ACCESS_SECRET: "too-short" }),
		).toThrow(/JWT_ACCESS_SECRET/);
	});

	it("requires CLIENT_URL and ARCJET_KEY in production", () => {
		expect(() =>
			parseEnv({ ...base, NODE_ENV: "production" }),
		).toThrow(/CLIENT_URL/);

		const env = parseEnv({
			...base,
			NODE_ENV: "production",
			CLIENT_URL: "https://threadx.example",
			ARCJET_KEY: "ajkey_test",
		});
		expect(env.NODE_ENV).toBe("production");
	});
});
