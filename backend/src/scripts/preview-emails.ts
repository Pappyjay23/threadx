import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	createPasswordResetConfirmationEmailTemplate,
	createPasswordResetConfirmationEmailText,
	createPasswordResetEmailTemplate,
	createPasswordResetEmailText,
	createWelcomeEmailTemplate,
	createWelcomeEmailText,
} from "../template/email.template.js";

/**
 * Renders the transactional email templates with sample data into local
 * HTML/text files for visual review before deploying. Output directory is
 * gitignored and never served by the API.
 */
const clientURL =
	process.env.PREVIEW_CLIENT_URL ?? "https://threadx-vp.vercel.app";
const userName = "Peace";
const resetLink = `${clientURL}/reset-password?token=preview-token-8f3c2a`;

const outputDir = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../../email-previews",
);

fs.mkdirSync(outputDir, { recursive: true });

const previews: Array<[string, string]> = [
	["welcome.html", createWelcomeEmailTemplate(userName, clientURL)],
	["welcome.txt", createWelcomeEmailText(userName, clientURL)],
	[
		"reset-password.html",
		createPasswordResetEmailTemplate(userName, resetLink),
	],
	["reset-password.txt", createPasswordResetEmailText(userName, resetLink)],
	[
		"password-updated.html",
		createPasswordResetConfirmationEmailTemplate(userName, clientURL),
	],
	[
		"password-updated.txt",
		createPasswordResetConfirmationEmailText(userName, clientURL),
	],
];

for (const [name, content] of previews) {
	fs.writeFileSync(path.join(outputDir, name), content, "utf8");
}

console.log(
	`Email previews written to ${outputDir} (client URL: ${clientURL}):`,
);
for (const [name] of previews) {
	console.log(`  - ${name}`);
}
