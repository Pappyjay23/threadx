import { expect, type Page } from "@playwright/test";

export const DEMO_ACCOUNT = {
	email: "demo@threadx.app",
	password: "ThreadxDemo!2026",
};

export const PERSONA_ACCOUNTS = {
	ada: { email: "ada@threadx.app", password: "ThreadxDemo!2026" },
	tobi: { email: "tobi@threadx.app", password: "ThreadxDemo!2026" },
	maya: { email: "maya@threadx.app", password: "ThreadxDemo!2026" },
};

/** Opens the landing page and enters the seeded workspace with one click. */
export const startDemo = async (page: Page) => {
	await page.goto("/");
	await page.getByRole("button", { name: /try the live demo/i }).click();
	await expect(page).toHaveURL("/");
	await expect(page.getByText(/Live demo/i).first()).toBeVisible();
	await expect(page.getByText("Product Launch").first()).toBeVisible();
};

/** Signs in through the regular email/password form (used for persona accounts). */
export const loginWithEmail = async (
	page: Page,
	account: { email: string; password: string },
) => {
	await page.goto("/login");
	await expect(page.getByText("Sign in to ThreadX")).toBeVisible();
	await page.locator("#email").fill(account.email);
	await page.locator("#password").fill(account.password);
	await page.getByRole("button", { name: "Sign In", exact: true }).click();
	await expect(page).toHaveURL("/");
	await expect(page.getByText(/Live demo/i).first()).toBeVisible();
};

export const composer = (page: Page) =>
	page.getByPlaceholder(/Type your message here/i);

/**
 * Locates a rendered message bubble (the markdown paragraph inside a bubble),
 * avoiding the conversation-list preview which repeats the same text.
 */
export const messageBubble = (page: Page, text: string | RegExp) =>
	page.locator("p.whitespace-pre-wrap").filter({ hasText: text });

export const sendChatMessage = async (page: Page, text: string) => {
	const input = composer(page);
	await expect(input).toBeVisible();
	await input.fill(text);
	await input.press("Enter");
};
