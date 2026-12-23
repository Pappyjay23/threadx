import { describe, expect, it } from "vitest";
import { isAllowedOrigin } from "../config/socket.config.js";
import { getPasswordResetBaseUrl } from "../utils/response.utils.js";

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
	it("uses the configured CLIENT_URL and ignores mismatched request origins", () => {
		expect(getPasswordResetBaseUrl()).toBe("http://localhost:5173");
		expect(getPasswordResetBaseUrl("http://localhost:5173")).toBe(
			"http://localhost:5173",
		);
		expect(getPasswordResetBaseUrl("https://evil.example")).toBe(
			"http://localhost:5173",
		);
		expect(getPasswordResetBaseUrl("not a url")).toBe("http://localhost:5173");
	});
});
