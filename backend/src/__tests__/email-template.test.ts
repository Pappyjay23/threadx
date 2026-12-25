import { describe, expect, it } from "vitest";
import {
	createPasswordResetConfirmationEmailTemplate,
	createPasswordResetConfirmationEmailText,
	createPasswordResetEmailTemplate,
	createPasswordResetEmailText,
	createWelcomeEmailTemplate,
	createWelcomeEmailText,
	escapeHtml,
} from "../template/email.template.js";

const CLIENT_URL = "https://threadx-vp.vercel.app";
const RESET_LINK = `${CLIENT_URL}/reset-password?token=abc123`;

describe("email templates", () => {
	it("renders a branded, table-based welcome email with accurate copy", () => {
		const html = createWelcomeEmailTemplate("Peace", CLIENT_URL);

		expect(html).toContain("<!DOCTYPE html>");
		expect(html).toContain('<html lang="en">');
		expect(html).toContain('role="presentation"');
		expect(html).toContain("background-color:#f4f2fb");
		expect(html).toContain(
			`<img src="${CLIENT_URL}/logo.png" width="38" height="38" alt="ThreadX"`,
		);
		expect(html).toContain("Plus Jakarta Sans");
		expect(html).toContain("fonts.googleapis.com/css2?family=Plus+Jakarta+Sans");
		// Distinct platform fallbacks: Helvetica Neue (Apple) -> Trebuchet MS
		// (Windows) -> Helvetica -> Roboto (Android).
		expect(html).toContain(
			"'Plus Jakarta Sans', 'Helvetica Neue', 'Trebuchet MS', Helvetica, Roboto, Arial, sans-serif",
		);
		expect(html).toContain("Real-time conversations, without the noise.");
		expect(html).toContain("Open your workspace");
		expect(html).toContain(`href="${CLIENT_URL}"`);
		expect(html).toContain("Send photos straight into any conversation");
		expect(html).toContain("Your real-time workspace is ready");
		// Copy must not promise features the app does not have.
		expect(html.toLowerCase()).not.toContain("video");
		expect(html.toLowerCase()).not.toContain("add your contacts");
		// No dead placeholder links or thin font weights.
		expect(html).not.toContain('href="#"');
		expect(html).not.toContain("font-weight: 300");
	});

	it("renders a password reset email with CTA, expiry note, fallback link and safety copy", () => {
		const html = createPasswordResetEmailTemplate("Peace", RESET_LINK);

		expect(html).toContain("Use this single-use link within the next hour");
		expect(html).toContain("Choose a new password");
		expect(html).toContain(`href="${RESET_LINK}"`);
		expect(html).toContain("Reset password");
		expect(html).toContain("expires in 1 hour");
		expect(html).toContain("Button not working?");
		expect(html).toContain("Didn't request this?");
		expect(html).toContain("your password won't change");
		expect(html).not.toContain('href="#"');
	});

	it("renders a password-updated email with session sign-out note and recovery link", () => {
		const html = createPasswordResetConfirmationEmailTemplate(
			"Peace",
			`${CLIENT_URL}/`,
		);

		expect(html).toContain("Security notice");
		expect(html).toContain("Your password was updated");
		expect(html).toContain("all active sessions have been signed out");
		expect(html).toContain(`href="${CLIENT_URL}/forgot-password"`);
		expect(html).toContain("Reset your password");
		expect(html.toLowerCase()).not.toContain("contact support");
		expect(html).not.toContain('href="#"');
	});

	it("escapes user-supplied names and URLs in HTML output", () => {
		const evilName = '<img src=x onerror="alert(1)">';
		const evilLink = 'https://example.com/reset?token="><script>alert(1)</script>';

		const welcome = createWelcomeEmailTemplate(evilName, CLIENT_URL);
		const reset = createPasswordResetEmailTemplate(evilName, evilLink);
		const updated = createPasswordResetConfirmationEmailTemplate(
			evilName,
			CLIENT_URL,
		);

		for (const html of [welcome, reset, updated]) {
			expect(html).not.toContain("<img src=x");
			expect(html).not.toContain("<script>");
			expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
		}
		expect(reset).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
		expect(escapeHtml(`<&>"'`)).toBe("&lt;&amp;&gt;&quot;&#39;");
	});

	it("provides clean plain-text alternatives with working URLs", () => {
		const welcome = createWelcomeEmailText("Peace", CLIENT_URL);
		const reset = createPasswordResetEmailText("Peace", RESET_LINK);
		const updated = createPasswordResetConfirmationEmailText(
			"Peace",
			CLIENT_URL,
		);

		expect(welcome).toContain("Welcome to ThreadX, Peace!");
		expect(welcome).toContain(`Open your workspace: ${CLIENT_URL}`);
		expect(welcome.toLowerCase()).not.toContain("video");

		expect(reset).toContain(RESET_LINK);
		expect(reset).toContain("expires in 1 hour");
		expect(reset).toContain("Didn't request this?");

		expect(updated).toMatch(/all active sessions have been signed out/i);
		expect(updated).toContain(`${CLIENT_URL}/forgot-password`);

		for (const text of [welcome, reset, updated]) {
			expect(text).not.toMatch(/<[a-z][\s\S]*>/i);
			expect(text).toContain("©");
		}
	});
});
