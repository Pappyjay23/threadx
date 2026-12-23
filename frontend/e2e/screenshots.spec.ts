import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { composer, startDemo } from "./helpers";

/**
 * Regenerates the README screenshots from the seeded demo workspace.
 * Run with: npm run screenshots (requires MongoDB + Playwright chromium).
 */
test.skip(
	!process.env.CAPTURE_SCREENSHOTS,
	"Set CAPTURE_SCREENSHOTS=1 (npm run screenshots) to regenerate README screenshots",
);

const outputDir = path.resolve(
	import.meta.dirname,
	"..",
	"..",
	"docs",
	"screenshots",
);

test("captures README screenshots from the demo workspace", async ({ page }) => {
	fs.mkdirSync(outputDir, { recursive: true });
	await page.setViewportSize({ width: 1440, height: 900 });

	await page.goto("/landing");
	await expect(
		page.getByRole("button", { name: /try the live demo/i }),
	).toBeVisible();
	await page.screenshot({ path: path.join(outputDir, "landing.png") });

	await page.goto("/login");
	await expect(page.getByText("Sign in to ThreadX")).toBeVisible();
	await page.screenshot({ path: path.join(outputDir, "login.png") });

	await startDemo(page);
	await page.waitForTimeout(1_500);
	await page.screenshot({ path: path.join(outputDir, "dashboard.png") });

	await page.getByText("Product Launch", { exact: true }).click();
	await expect(composer(page)).toBeVisible();
	await page.waitForTimeout(2_000);
	await page.screenshot({ path: path.join(outputDir, "group-chat.png") });
});
