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
			await expect(
				demoPage.locator('button[aria-label="Profile"] span.bg-green-500'),
			).toHaveCount(1, { timeout: 20_000 });
			await demoPage.getByText("Ada Mensah", { exact: true }).click();
			await expect(composer(demoPage)).toBeVisible();

			// A change made before Ada joins must survive her login: demo reset
			// only runs when no demo user is online.
			const beforeAda = `Demo before Ada ${Date.now()}`;
			await sendChatMessage(demoPage, beforeAda);
			await expect(messageBubble(demoPage, beforeAda)).toBeVisible();
			const beforeAdaRow = demoPage
				.locator("[id^='msg-']")
				.filter({ hasText: beforeAda })
				.last();
			await expect(beforeAdaRow).toHaveAttribute("id", /^msg-[0-9a-f]{24}$/);

			await loginWithEmail(adaPage, PERSONA_ACCOUNTS.ada);
			await adaPage.getByText("Demo User", { exact: true }).click();
			await expect(composer(adaPage)).toBeVisible();
			await expect(messageBubble(adaPage, beforeAda)).toBeVisible({
				timeout: 20_000,
			});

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

	test("incoming messages raise the recipient's unread badge until they open the chat", async ({
		browser,
	}) => {
		test.slow();
		const demoContext = await browser.newContext();
		const adaContext = await browser.newContext();

		try {
			const demoPage = await demoContext.newPage();
			const adaPage = await adaContext.newPage();
			await startDemo(demoPage);

			const adaLiveRow = demoPage.getByRole("button", {
				name: "Open chat with Ada Mensah",
			});
			await expect(adaLiveRow).toBeVisible();
			const badge = adaLiveRow.locator('[aria-label*="unread message"]');
			const initialLabel =
				(await badge.count()) > 0
					? await badge.first().getAttribute("aria-label")
					: null;
			const initialCount = Number(initialLabel?.match(/\d+/)?.[0] ?? "0");

			await loginWithEmail(adaPage, PERSONA_ACCOUNTS.ada);
			await adaPage.getByText("Demo User", { exact: true }).click();
			await expect(composer(adaPage)).toBeVisible();

			const unreadMessage = `Unread ping ${Date.now()}`;
			await sendChatMessage(adaPage, unreadMessage);

			await expect(adaLiveRow).toContainText(unreadMessage);
			const nextCount = initialCount + 1;
			await expect(badge).toHaveAttribute(
				"aria-label",
				`${nextCount} unread ${nextCount === 1 ? "message" : "messages"}`,
				{ timeout: 20_000 },
			);

			// Opening the conversation while visible marks it read and clears the badge.
			await adaLiveRow.click();
			await expect(messageBubble(demoPage, unreadMessage)).toBeVisible();
			await expect(adaLiveRow.locator('[aria-label*="unread message"]')).toHaveCount(0, {
				timeout: 20_000,
			});
		} finally {
			await Promise.allSettled([demoContext.close(), adaContext.close()]);
		}
	});

	test("mobile viewport uses a bottom action sheet to edit a sent message", async ({
		browser,
	}) => {
		const context = await browser.newContext({
			viewport: { width: 390, height: 844 },
			hasTouch: true,
			isMobile: true,
		});
		const page = await context.newPage();

		try {
			await startDemo(page);
			await page.getByText("Ada Mensah", { exact: true }).first().click();
			await expect(composer(page)).toBeVisible();

			const original = `Mobile edit ${Date.now()}`;
			await composer(page).fill(original);
			await page.getByRole("button", { name: "Send message" }).click();
			await expect(messageBubble(page, original)).toBeVisible();

			const bubbleRow = page
				.locator("[id^='msg-']")
				.filter({ hasText: original });
			// Wait for the temp optimistic id to be replaced by the server document
			// so the bubble is not remounted while its action sheet is opening.
			await expect(bubbleRow).toHaveAttribute("id", /^msg-[0-9a-f]{24}$/);
			await bubbleRow
				.getByRole("button", { name: "Message options" })
				.click();

			const sheet = page.getByRole("dialog", { name: "Message actions" });
			await expect(sheet).toBeVisible();
			await sheet.getByRole("button", { name: "Edit" }).click();

			const editor = page.getByLabel("Edit message");
			await expect(editor).toHaveValue(original);
			const updated = `${original} edited`;
			await editor.fill(updated);
			await page.getByRole("button", { name: "Save" }).click();

			await expect(messageBubble(page, updated)).toBeVisible();
			await expect(page.getByText("(edited)").last()).toBeVisible();
		} finally {
			await context.close();
		}
	});

	test("long reply targets keep chat and cancel controls inside a mobile viewport", async ({
		browser,
	}) => {
		const context = await browser.newContext({
			viewport: { width: 390, height: 844 },
			hasTouch: true,
			isMobile: true,
		});
		const page = await context.newPage();

		try {
			await startDemo(page);
			await page.getByText("Ada Mensah", { exact: true }).first().click();
			await expect(composer(page)).toBeVisible();

			const longMessage = `Reply target ${"very long words ".repeat(40)}`.trim();
			await composer(page).fill(longMessage);
			await page.getByRole("button", { name: "Send message" }).click();

			const bubbleRow = page
				.locator("[id^='msg-']")
				.filter({ hasText: "Reply target" })
				.last();
			await expect(bubbleRow).toHaveAttribute("id", /^msg-[0-9a-f]{24}$/);
			await bubbleRow
				.getByRole("button", { name: "Message options" })
				.click();
			const sheet = page.getByRole("dialog", { name: "Message actions" });
			await expect(sheet).toBeVisible();
			await sheet.getByRole("button", { name: "Reply", exact: true }).click();

			const cancelReply = page.getByRole("button", { name: "Cancel reply" });
			const closeChat = page.getByRole("button", {
				name: "Close conversation",
			});
			await expect(cancelReply).toBeVisible();
			await expect(cancelReply).toBeInViewport();
			await expect(closeChat).toBeInViewport();

			const viewport = page.viewportSize();
			expect(viewport).not.toBeNull();
			const viewportWidth = viewport!.width;
			const [rootBox, bannerBox, cancelBox, closeBox] = await Promise.all([
				page.locator("form").locator("xpath=..").boundingBox(),
				cancelReply.locator("xpath=..").boundingBox(),
				cancelReply.boundingBox(),
				closeChat.boundingBox(),
			]);

			for (const box of [rootBox, bannerBox, cancelBox, closeBox]) {
				expect(box).not.toBeNull();
			}
			expect(rootBox!.x).toBeGreaterThanOrEqual(0);
			expect(rootBox!.x + rootBox!.width).toBeLessThanOrEqual(viewportWidth);
			expect(closeBox!.x).toBeGreaterThanOrEqual(0);
			expect(closeBox!.x + closeBox!.width).toBeLessThanOrEqual(viewportWidth);
			expect(cancelBox!.x).toBeGreaterThanOrEqual(0);
			expect(cancelBox!.x + cancelBox!.width).toBeLessThanOrEqual(viewportWidth);
			expect(bannerBox!.x).toBeGreaterThanOrEqual(0);
			expect(bannerBox!.x + bannerBox!.width).toBeLessThanOrEqual(viewportWidth);
		} finally {
			await context.close();
		}
	});

	test("demo login stays consistent when an older session check resolves late", async ({
		browser,
	}) => {
		test.slow();
		const context = await browser.newContext();
		try {
			// Establish a valid persona refresh cookie, then close that tab.
			const firstPage = await context.newPage();
			await loginWithEmail(firstPage, PERSONA_ACCOUNTS.ada);
			await firstPage.getByText("Product Launch").first().waitFor();
			await firstPage.close();

			// Returning visit: delay the old session's /api/user response so it
			// resolves after the one-click demo login would normally finish.
			const page = await context.newPage();
			await page.route("**/api/user", async (route) => {
				await new Promise((resolve) => setTimeout(resolve, 2500));
				await route.continue();
			});
			await page.goto("/", { waitUntil: "domcontentloaded" });
			const demoButton = page.getByRole("button", {
				name: /try the live demo/i,
			});
			await expect(demoButton).toBeVisible();
			await page.waitForRequest((request) =>
				request.url().endsWith("/api/user"),
			);
			await demoButton.click();

			const profileButton = page.locator('button[aria-label="Profile"]');
			await expect(profileButton).toContainText("DU", { timeout: 20_000 });
			await expect(profileButton.locator("span.bg-green-500")).toHaveCount(
				1,
				{ timeout: 20_000 },
			);

			await page.getByText("Ada Mensah", { exact: true }).first().click();
			await expect(composer(page)).toBeVisible();

			const message = `Race regression ${Date.now()}`;
			await composer(page).fill(message);
			await composer(page).press("Enter");

			const row = page
				.locator("[id^='msg-']")
				.filter({ hasText: message })
				.last();
			await expect(row).toHaveAttribute("id", /^msg-[0-9a-f]{24}$/);
			await expect(row).toHaveClass(/justify-end/);
			await expect(messageBubble(page, message)).toBeVisible();
		} finally {
			await context.close();
		}
	});

	test("demo workspace resets between visits once everyone leaves", async ({
		browser,
	}) => {
		test.slow();
		const context = await browser.newContext();
		try {
			const page = await context.newPage();
			await startDemo(page);
			await page.getByText("Ada Mensah", { exact: true }).click();
			await expect(composer(page)).toBeVisible();

			const leftover = `Leftover from previous demo ${Date.now()}`;
			await sendChatMessage(page, leftover);
			const row = page
				.locator("[id^='msg-']")
				.filter({ hasText: leftover })
				.last();
			await expect(row).toHaveAttribute("id", /^msg-[0-9a-f]{24}$/);

			await page.getByRole("button", { name: /exit demo/i }).click();
			await expect(page).toHaveURL("/landing");
			await page.close();

			// A new visitor enters while no demo user is online: the workspace
			// should be back to the seeded initial state.
			const nextPage = await context.newPage();
			await nextPage.goto("/");
			await nextPage.getByRole("button", { name: /try the live demo/i }).click();
			await nextPage.getByText("Ada Mensah", { exact: true }).first().waitFor();
			await nextPage.getByText("Ada Mensah", { exact: true }).first().click();
			await expect(composer(nextPage)).toBeVisible();
			await expect(
				messageBubble(nextPage, /Morning! Did you get a chance/i).first(),
			).toBeVisible({ timeout: 20_000 });
			await expect(messageBubble(nextPage, leftover)).toHaveCount(0);
		} finally {
			await context.close();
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
