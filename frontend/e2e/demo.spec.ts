import { expect, test } from "@playwright/test";
import {
	PERSONA_ACCOUNTS,
	composer,
	loginWithEmail,
	messageBubble,
	sendChatMessage,
	startDemo,
} from "./helpers";

test.describe("live demo workspace", () => {
	test("one click opens the seeded workspace with conversations and groups", async ({
		page,
	}) => {
		await startDemo(page);

		// Seeded conversations are listed with the demo banner visible.
		await expect(page.getByText("Ada Mensah").first()).toBeVisible();
		await expect(page.getByText("Tobi Adeyemi").first()).toBeVisible();
		await expect(page.getByText("Design Crit").first()).toBeVisible();

		// Group history renders with the seeded reply chain and messages.
		await page.getByText("Product Launch", { exact: true }).click();
		await expect(messageBubble(page, /launch week/i)).toBeVisible();
		await expect(
			messageBubble(page, /Landing page copy is final/i).first(),
		).toBeVisible();
	});

	test("sending a message shows it immediately in the conversation", async ({
		page,
	}) => {
		await startDemo(page);
		await page.getByText("Ada Mensah", { exact: true }).click();

		const message = `E2E optimistic message ${Date.now()}`;
		await sendChatMessage(page, message);

		await expect(messageBubble(page, message)).toBeVisible();
		await expect(composer(page)).toHaveValue("");
	});

	test("messages are delivered live between two signed-in accounts", async ({
		browser,
	}) => {
		// Two browser contexts + two sign-in flows is the heaviest spec.
		test.slow();
		const demoContext = await browser.newContext();
		const adaContext = await browser.newContext();

		try {
			const demoPage = await demoContext.newPage();
			const adaPage = await adaContext.newPage();

			await startDemo(demoPage);
			await demoPage.getByText("Ada Mensah", { exact: true }).click();
			await expect(composer(demoPage)).toBeVisible();

			await loginWithEmail(adaPage, PERSONA_ACCOUNTS.ada);
			await adaPage.getByText("Demo User", { exact: true }).click();
			await expect(composer(adaPage)).toBeVisible();

			// Ada -> Demo arrives in Demo's already-open chat without a reload.
			const toDemo = `Live ping from Ada ${Date.now()}`;
			await sendChatMessage(adaPage, toDemo);
			await expect(messageBubble(adaPage, toDemo)).toBeVisible();
			await expect(messageBubble(demoPage, toDemo)).toBeVisible({
				timeout: 20_000,
			});

			// Demo -> Ada arrives back in Ada's open chat.
			const toAda = `Live pong from Demo ${Date.now()}`;
			await sendChatMessage(demoPage, toAda);
			await expect(messageBubble(demoPage, toAda)).toBeVisible();
			await expect(messageBubble(adaPage, toAda)).toBeVisible({
				timeout: 20_000,
			});
		} finally {
			await Promise.allSettled([demoContext.close(), adaContext.close()]);
		}
	});

	test("exiting the demo signs out and returns to the landing page", async ({
		page,
	}) => {
		await startDemo(page);

		await page.getByRole("button", { name: /exit demo/i }).click();

		await expect(page).toHaveURL("/landing");
		await expect(
			page.getByRole("button", { name: /try the live demo/i }),
		).toBeVisible();
	});
});
