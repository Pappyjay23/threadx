import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

/**
 * Generates the 1200×630 Open Graph / Twitter card JPEG from the brand logo
 * and the seeded Product Launch chat screenshot. JPEG keeps the card well
 * under WhatsApp/social file-size limits (the legacy og-image.png stays in
 * public/ for any previously cached HTML that still references it).
 *
 * Run with: cd frontend && npm run og:image
 */
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(frontendDir, "..");

const logoBuffer = fs.readFileSync(path.join(frontendDir, "public", "logo.png"));
const screenshotBuffer = fs.readFileSync(
	path.join(repoRoot, "docs", "screenshots", "group-chat.png"),
);
const logoUri = `data:image/png;base64,${logoBuffer.toString("base64")}`;
const screenshotUri = `data:image/png;base64,${screenshotBuffer.toString("base64")}`;

const outputPath = path.join(frontendDir, "public", "og-image.jpg");

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,wght@6..144,1..1000&family=Google+Sans:wght@400;500;700&display=swap" rel="stylesheet" />
<style>
	* { box-sizing: border-box; margin: 0; padding: 0; }
	html, body { width: 1200px; height: 630px; overflow: hidden; }
	body {
		font-family: "Google Sans Flex", "Google Sans", "Plus Jakarta Sans", "Segoe UI", system-ui, -apple-system, sans-serif;
		background: #060415;
		color: #ffffff;
		position: relative;
	}
	.bg {
		position: absolute; inset: 0;
		background:
			radial-gradient(ellipse 640px 520px at 84% 18%, rgba(117, 86, 211, 0.48), transparent 68%),
			radial-gradient(ellipse 520px 420px at 100% 95%, rgba(158, 127, 251, 0.22), transparent 65%),
			radial-gradient(ellipse 460px 360px at 0% 100%, rgba(117, 86, 211, 0.16), transparent 65%),
			linear-gradient(135deg, #060415 0%, #0a0720 55%, #0d0826 100%);
	}
	.grid {
		position: absolute; inset: 0;
		background-image:
			linear-gradient(rgba(255, 255, 255, 0.04) 1px, transparent 1px),
			linear-gradient(90deg, rgba(255, 255, 255, 0.04) 1px, transparent 1px);
		background-size: 46px 46px;
		-webkit-mask-image: radial-gradient(ellipse 75% 85% at 45% 45%, black 20%, transparent 78%);
		mask-image: radial-gradient(ellipse 75% 85% at 45% 45%, black 20%, transparent 78%);
	}
	.topline {
		position: absolute; top: 0; left: 0; right: 0; height: 1px;
		background: linear-gradient(90deg, transparent, rgba(158, 127, 251, 0.55), transparent);
	}
	.content {
		position: relative;
		z-index: 2;
		width: 590px;
		height: 100%;
		padding: 62px 0 56px 64px;
		display: flex;
		flex-direction: column;
	}
	.brand { display: flex; align-items: center; gap: 13px; }
	.logo-box {
		width: 44px; height: 44px; border-radius: 12px;
		background: rgba(255, 255, 255, 0.07);
		border: 1px solid rgba(255, 255, 255, 0.13);
		display: flex; align-items: center; justify-content: center;
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
	}
	.logo-box img { width: 34px; height: 34px; object-fit: contain; display: block; }
	.brand-name { font-size: 26px; font-weight: 700; letter-spacing: -0.5px; }
	.brand-badge {
		margin-left: 4px;
		font-size: 10px; font-weight: 700; letter-spacing: 1.4px; text-transform: uppercase;
		color: #cdbfff;
		background: rgba(117, 86, 211, 0.16);
		border: 1px solid rgba(158, 127, 251, 0.32);
		border-radius: 999px;
		padding: 6px 10px;
	}
	.eyebrow {
		margin-top: 62px;
		font-size: 12px; font-weight: 700; letter-spacing: 2.3px; text-transform: uppercase;
		color: #b9a5ff;
	}
	h1 {
		margin-top: 15px;
		font-size: 57px;
		line-height: 1.07;
		letter-spacing: -1.8px;
		font-weight: 700;
		color: #ffffff;
	}
	h1 .accent {
		background: linear-gradient(90deg, #d8ccff 0%, #a98fff 45%, #8a68f0 100%);
		-webkit-background-clip: text;
		background-clip: text;
		color: transparent;
	}
	.sub {
		margin-top: 22px;
		max-width: 455px;
		font-size: 17.5px;
		line-height: 1.55;
		font-weight: 400;
		color: #b6aed3;
		letter-spacing: -0.1px;
	}
	.cta-row {
		margin-top: auto;
		display: flex; align-items: center; gap: 12px;
	}
	.cta {
		display: inline-flex; align-items: center; gap: 10px;
		background: rgba(15, 11, 38, 0.82);
		border: 1px solid rgba(255, 255, 255, 0.14);
		border-radius: 999px;
		padding: 12px 19px 12px 13px;
		box-shadow: 0 12px 34px rgba(0, 0, 0, 0.38);
	}
	.play {
		width: 26px; height: 26px; border-radius: 50%;
		background: linear-gradient(135deg, #8d6cf2, #6f4bd8);
		display: flex; align-items: center; justify-content: center;
		box-shadow: 0 4px 14px rgba(117, 86, 211, 0.5);
	}
	.play svg { width: 10px; height: 10px; margin-left: 1px; }
	.cta-label { font-size: 14px; font-weight: 600; color: #ffffff; }
	.cta-sep { width: 3px; height: 3px; border-radius: 50%; background: rgba(255, 255, 255, 0.3); }
	.cta-url { font-size: 13px; font-weight: 500; color: #b9a5ff; letter-spacing: 0.1px; }

	.visual {
		position: absolute;
		z-index: 1;
		top: 78px;
		right: -22px;
		width: 660px;
		height: 474px;
		transform: rotate(1.6deg);
	}
	.visual .halo {
		position: absolute;
		inset: -55px -35px;
		background: radial-gradient(ellipse at 55% 45%, rgba(117, 86, 211, 0.42), transparent 68%);
		filter: blur(18px);
	}
	.window {
		position: relative;
		width: 100%;
		height: 100%;
		border-radius: 20px;
		overflow: hidden;
		background: #0c0920;
		border: 1px solid rgba(255, 255, 255, 0.14);
		box-shadow:
			0 34px 90px rgba(0, 0, 0, 0.62),
			0 0 0 1px rgba(117, 86, 211, 0.22) inset,
			0 0 70px rgba(117, 86, 211, 0.24);
	}
	.window-bar {
		height: 38px;
		background: #100c24;
		border-bottom: 1px solid rgba(255, 255, 255, 0.08);
		display: flex; align-items: center; gap: 7px;
		padding: 0 15px;
		position: relative;
	}
	.dot { width: 10px; height: 10px; border-radius: 50%; }
	.dot.red { background: #ff5f57; }
	.dot.yellow { background: #febc2e; }
	.dot.green { background: #28c840; }
	.window-url {
		position: absolute; left: 50%; transform: translateX(-50%);
		font-size: 10.5px; color: #9188ae; letter-spacing: 0.2px;
		background: rgba(255, 255, 255, 0.05);
		border: 1px solid rgba(255, 255, 255, 0.07);
		border-radius: 999px;
		padding: 4px 13px;
	}
	.shot {
		width: 640px;
		height: 436px;
		background-image: url("${screenshotUri}");
		background-repeat: no-repeat;
		/* group-chat.png is 1440×900; this crops in on the Product Launch chat. */
		background-size: 1037px 648px;
		background-position: -384px -34px;
	}
	.shot-shade {
		position: absolute; left: 0; right: 0; bottom: 0; height: 82px;
		background: linear-gradient(180deg, transparent, rgba(8, 5, 24, 0.55));
		pointer-events: none;
	}
	.floating {
		position: absolute;
		left: 14px;
		bottom: -6px;
		z-index: 3;
		display: inline-flex; align-items: center; gap: 8px;
		background: rgba(13, 10, 32, 0.94);
		border: 1px solid rgba(255, 255, 255, 0.14);
		border-radius: 999px;
		padding: 9px 15px;
		font-size: 11.5px; font-weight: 600; color: #e7e1fb;
		box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
	}
	.online-dot {
		width: 8px; height: 8px; border-radius: 50%;
		background: #10b981;
		box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.16);
	}
</style>
</head>
<body>
	<div class="bg"></div>
	<div class="grid"></div>
	<div class="topline"></div>

	<div class="content">
		<div class="brand">
			<div class="logo-box"><img src="${logoUri}" alt="ThreadX" /></div>
			<span class="brand-name">ThreadX</span>
			<span class="brand-badge">Live demo</span>
		</div>

		<p class="eyebrow">Real-time messaging</p>
		<h1>Real-time conversations, <span class="accent">without the noise.</span></h1>
		<p class="sub">Direct chats, group rooms, live presence, typing indicators and image sharing — all in one focused workspace.</p>

		<div class="cta-row">
			<div class="cta">
				<span class="play">
					<svg viewBox="0 0 24 24" fill="#ffffff" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
				</span>
				<span class="cta-label">Try the live demo</span>
				<span class="cta-sep"></span>
				<span class="cta-url">threadx-vp.vercel.app</span>
			</div>
		</div>
	</div>

	<div class="visual">
		<div class="halo"></div>
		<div class="window">
			<div class="window-bar">
				<span class="dot red"></span>
				<span class="dot yellow"></span>
				<span class="dot green"></span>
				<span class="window-url">threadx-vp.vercel.app</span>
			</div>
			<div class="shot"></div>
			<div class="shot-shade"></div>
		</div>
		<div class="floating">
			<span class="online-dot"></span>
			Product Launch · group chat
		</div>
	</div>
</body>
</html>`;

const browser = await chromium.launch();
try {
	const page = await browser.newPage({
		viewport: { width: 1200, height: 630 },
		deviceScaleFactor: 1,
	});
	await page.setContent(html, { waitUntil: "load" });
	await Promise.race([
		page.evaluate(() => document.fonts.ready),
		page.waitForTimeout(5_000),
	]);
	await page.waitForTimeout(300);
	await page.screenshot({ path: outputPath, type: "jpeg", quality: 90 });
} finally {
	await browser.close();
}

const { size } = fs.statSync(outputPath);
console.log(
	`Wrote ${outputPath} (1200×630 JPEG, ${Math.round(size / 1024)} KiB)`,
);
