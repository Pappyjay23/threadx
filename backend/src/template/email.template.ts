// Helvetica Neue is available on Apple devices; Trebuchet MS covers Windows
// (which lacks Helvetica Neue and aliases Helvetica to Arial); Roboto is
// Android's system sans. Keep Helvetica after Trebuchet so Windows does not
// stop at the Helvetica -> Arial substitution.
const FONT_STACK =
	"'Plus Jakarta Sans', 'Helvetica Neue', 'Trebuchet MS', Helvetica, Roboto, Arial, sans-serif";

const BRAND = {
	canvas: "#f4f2fb",
	card: "#ffffff",
	cardBorder: "#e7e1f7",
	hero: "#140f2c",
	accent: "#6f4bd8",
	heading: "#1f1a33",
	text: "#4b4664",
	muted: "#6b6484",
	soft: "#f6f3ff",
	softBorder: "#e3dbff",
} as const;

export const escapeHtml = (value: string): string =>
	value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");

const trimTrailingSlash = (value: string) => value.replace(/\/+$/, "");

const buildUrl = (baseUrl: string, path = ""): string => {
	const base = trimTrailingSlash(baseUrl ?? "");
	if (!path) return base;
	if (!base) return path;
	return `${base}${path.startsWith("/") ? path : `/${path}`}`;
};

const originFromUrl = (url: string): string => {
	try {
		return new URL(url).origin;
	} catch {
		return "";
	}
};

const renderPreheader = (text: string) => `
	<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:${BRAND.canvas};">
		${escapeHtml(text)}${"&#847;&zwnj;&nbsp;".repeat(8)}
	</div>`;

const renderButton = (url: string, label: string) => {
	if (!url) return "";

	return `
	<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:26px 0 8px 0;">
		<tr>
			<td align="center" bgcolor="${BRAND.accent}" style="border-radius:999px;background-color:${BRAND.accent};mso-padding-alt:14px 28px;">
				<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"
					style="display:inline-block;padding:14px 28px;font-family:${FONT_STACK};font-size:14px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:999px;">
					${escapeHtml(label)} &rarr;
				</a>
			</td>
		</tr>
	</table>`;
};

const renderCallout = (html: string) => `
	<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:22px 0 0 0;">
		<tr>
			<td style="padding:14px 16px;background-color:${BRAND.soft};border-left:4px solid ${BRAND.accent};border-radius:0 10px 10px 0;font-family:${FONT_STACK};font-size:13px;line-height:1.65;color:#423b61;">
				${html}
			</td>
		</tr>
	</table>`;

const renderFeature = (title: string, description: string) => `
	<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:0 0 14px 0;">
		<tr>
			<td width="18" valign="top" style="padding-top:1px;font-family:${FONT_STACK};font-size:17px;line-height:1.5;font-weight:700;color:${BRAND.accent};">&#8226;</td>
			<td style="font-family:${FONT_STACK};font-size:14px;line-height:1.65;color:${BRAND.text};">
				<strong style="color:${BRAND.heading};font-weight:600;">${escapeHtml(title)}</strong> — ${escapeHtml(description)}
			</td>
		</tr>
	</table>`;

interface EmailLayoutOptions {
	title: string;
	preheader: string;
	eyebrow: string;
	heading: string;
	lead: string;
	bodyHtml: string;
	footerNote: string;
	footerUrl?: string;
	footerLabel?: string;
	logoBaseUrl?: string;
}

const renderEmailLayout = ({
	title,
	preheader,
	eyebrow,
	heading,
	lead,
	bodyHtml,
	footerNote,
	footerUrl,
	footerLabel,
	logoBaseUrl,
}: EmailLayoutOptions): string => {
	const logoUrl = logoBaseUrl
		? `${trimTrailingSlash(logoBaseUrl)}/logo.png`
		: "";
	const footerLink =
		footerUrl && footerLabel
			? `<p style="margin:0 0 10px 0;font-size:12px;line-height:1.6;">
					<a href="${escapeHtml(footerUrl)}" target="_blank" rel="noopener noreferrer" style="color:${BRAND.accent};font-weight:600;text-decoration:none;">${escapeHtml(footerLabel)} &rarr;</a>
				</p>`
			: "";

	return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<meta name="x-apple-disable-message-reformatting">
	<meta name="color-scheme" content="light only">
	<meta name="supported-color-schemes" content="light only">
	<title>${escapeHtml(title)}</title>
	<!-- Progressive enhancement: clients that allow web fonts render Plus Jakarta Sans; others use the system fallback. -->
	<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&amp;display=swap">
	<style>
		@media only screen and (max-width: 620px) {
			.email-container { width: 100% !important; border-radius: 14px !important; }
			.email-px { padding-left: 22px !important; padding-right: 22px !important; }
			.email-hero { padding: 26px 22px 28px 22px !important; }
			.email-heading { font-size: 24px !important; line-height: 1.25 !important; }
		}
	</style>
</head>
<body style="margin:0;padding:0;width:100%;background-color:${BRAND.canvas};font-family:${FONT_STACK};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
	${renderPreheader(preheader)}
	<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="${BRAND.canvas}" style="background-color:${BRAND.canvas};margin:0;padding:0;">
		<tr>
			<td align="center" style="padding:28px 12px;">
				<table role="presentation" class="email-container" width="600" border="0" cellpadding="0" cellspacing="0"
					style="width:600px;max-width:600px;background-color:${BRAND.card};border:1px solid ${BRAND.cardBorder};border-radius:18px;overflow:hidden;border-collapse:separate;">
					<tr>
						<td class="email-hero" style="background-color:${BRAND.hero};background-image:linear-gradient(135deg,#120e28 0%,#2d1f5e 55%,#6b4bd1 100%);padding:30px 36px 34px 36px;">
							<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">
								<tr>
									<td valign="middle" style="font-family:${FONT_STACK};font-size:19px;line-height:1.2;font-weight:700;letter-spacing:-0.2px;color:#ffffff;">
										${
											logoUrl
												? `<img src="${escapeHtml(logoUrl)}" width="38" height="38" alt="ThreadX" style="display:inline-block;vertical-align:middle;width:38px;height:38px;margin-right:10px;border:0;border-radius:10px;">`
												: ""
										}<span style="vertical-align:middle;">ThreadX</span>
									</td>
								</tr>
							</table>
							<div style="height:28px;line-height:28px;font-size:0;">&nbsp;</div>
							<p style="margin:0 0 10px 0;font-family:${FONT_STACK};font-size:11px;line-height:1.4;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:#c9b8ff;">${escapeHtml(eyebrow)}</p>
							<h1 class="email-heading" style="margin:0 0 12px 0;font-family:${FONT_STACK};font-size:28px;line-height:1.22;font-weight:700;letter-spacing:-0.4px;color:#ffffff;">${escapeHtml(heading)}</h1>
							<p style="margin:0;font-family:${FONT_STACK};font-size:14px;line-height:1.65;color:#ddd5f8;">${escapeHtml(lead)}</p>
						</td>
					</tr>
					<tr>
						<td class="email-px" style="padding:32px 36px 14px 36px;font-family:${FONT_STACK};font-size:15px;line-height:1.65;color:${BRAND.text};">
							${bodyHtml}
						</td>
					</tr>
					<tr>
						<td class="email-px" style="padding:20px 36px 26px 36px;background-color:#fbfaff;border-top:1px solid #eee9fb;border-radius:0 0 18px 18px;font-family:${FONT_STACK};">
							${footerLink}
							<p style="margin:0 0 8px 0;font-size:12px;line-height:1.6;color:${BRAND.muted};">${escapeHtml(footerNote)}</p>
							<p style="margin:0;font-size:11px;line-height:1.6;color:#8b84a3;">&copy; ${new Date().getFullYear()} ThreadX. All rights reserved.</p>
						</td>
					</tr>
				</table>
			</td>
		</tr>
	</table>
</body>
</html>`;
};

const greeting = (userName: string) =>
	`<p style="margin:0 0 14px 0;font-size:16px;line-height:1.6;font-weight:600;color:${BRAND.heading};">Hi ${escapeHtml(userName)},</p>`;

const signOff = `
	<p style="margin:24px 0 0 0;font-size:14px;line-height:1.65;color:${BRAND.text};">
		Best regards,<br>
		<span style="font-weight:600;color:${BRAND.heading};">The ThreadX Team</span>
	</p>`;

export function createWelcomeEmailTemplate(userName: string, clientURL: string) {
	const bodyHtml = `
		${greeting(userName)}
		<p style="margin:0 0 18px 0;font-size:15px;line-height:1.65;color:${BRAND.text};">
			Your account is ready. ThreadX brings direct messages, group conversations, and live presence together in one focused workspace.
		</p>
		<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:4px 0 10px 0;background-color:${BRAND.soft};border:1px solid ${BRAND.softBorder};border-radius:12px;">
			<tr>
				<td style="padding:18px 18px 6px 18px;">
					${renderFeature(
						"Real-time conversations",
						"Message one-on-one or in groups with instant delivery, typing indicators and online presence.",
					)}
					${renderFeature(
						"Stay in context",
						"Reply to specific messages, pin important chats and keep unread counts in sync across your devices.",
					)}
					${renderFeature(
						"Share images",
						"Send photos straight into any conversation with secure, signed uploads.",
					)}
				</td>
			</tr>
		</table>
		${renderButton(clientURL, "Open your workspace")}
		${signOff}`;

	return renderEmailLayout({
		title: "Welcome to ThreadX",
		preheader:
			"Your real-time workspace is ready — here's how to get started.",
		eyebrow: "Welcome",
		heading: "Welcome to ThreadX",
		lead: "Real-time conversations, without the noise.",
		bodyHtml,
		footerNote:
			"You're receiving this email because you created a ThreadX account.",
		footerUrl: clientURL,
		footerLabel: "Open ThreadX",
		logoBaseUrl: clientURL,
	});
}

export function createPasswordResetEmailTemplate(
	userName: string,
	resetLink: string,
) {
	const clientBase = originFromUrl(resetLink);
	const bodyHtml = `
		${greeting(userName)}
		<p style="margin:0 0 18px 0;font-size:15px;line-height:1.65;color:${BRAND.text};">
			We received a request to reset the password for your ThreadX account. Click the button below to choose a new password. This link expires in 1 hour and can only be used once.
		</p>
		${renderButton(resetLink, "Reset password")}
		${renderCallout(
			"<strong style=\"color:#1f1a33;font-weight:600;\">Didn't request this?</strong> You can safely ignore this email — your password won't change.",
		)}
		<p style="margin:20px 0 0 0;font-size:12px;line-height:1.65;color:${BRAND.muted};">
			Button not working? Copy and paste this link into your browser:<br>
			<a href="${escapeHtml(resetLink)}" target="_blank" rel="noopener noreferrer" style="color:${BRAND.accent};word-break:break-all;text-decoration:underline;">${escapeHtml(resetLink)}</a>
		</p>
		${signOff}`;

	return renderEmailLayout({
		title: "Reset your ThreadX password",
		preheader:
			"Use this single-use link within the next hour to choose a new password.",
		eyebrow: "Password reset",
		heading: "Choose a new password",
		lead: "We received a request to reset the password for your ThreadX account.",
		bodyHtml,
		footerNote:
			"You're receiving this email because a password reset was requested for your ThreadX account.",
		footerUrl: clientBase,
		footerLabel: "Open ThreadX",
		logoBaseUrl: clientBase,
	});
}

export function createPasswordResetConfirmationEmailTemplate(
	userName: string,
	clientURL = "",
) {
	const forgotPasswordUrl = buildUrl(clientURL, "/forgot-password");
	const bodyHtml = `
		${greeting(userName)}
		<p style="margin:0 0 18px 0;font-size:15px;line-height:1.65;color:${BRAND.text};">
			Your ThreadX password has been updated successfully. To keep your account secure, <strong style="color:${BRAND.heading};font-weight:600;">all active sessions have been signed out</strong> — you can sign in again with your new password.
		</p>
		${renderCallout(
			"<strong style=\"color:#1f1a33;font-weight:600;\">Wasn't you?</strong> Reset your password immediately so nobody else can access your account.",
		)}
		${renderButton(forgotPasswordUrl, "Reset your password")}
		${signOff}`;

	return renderEmailLayout({
		title: "Your ThreadX password was updated",
		preheader:
			"Your password was changed and all active sessions were signed out.",
		eyebrow: "Security notice",
		heading: "Your password was updated",
		lead: "This confirms the password for your ThreadX account was changed.",
		bodyHtml,
		footerNote:
			"You're receiving this email because your ThreadX password was changed.",
		footerUrl: clientURL,
		footerLabel: "Open ThreadX",
		logoBaseUrl: clientURL,
	});
}

/* ── Plain-text alternatives ───────────────────────────────────────────── */

const textFooter = (note: string) =>
	`${note}\n© ${new Date().getFullYear()} ThreadX. All rights reserved.`;

export function createWelcomeEmailText(userName: string, clientURL: string) {
	return [
		`Welcome to ThreadX, ${userName}!`,
		"",
		`Hi ${userName},`,
		"",
		"Your ThreadX account is ready. Direct messages, group conversations and live presence are all in one focused workspace.",
		"",
		"What you can do:",
		"- Real-time conversations: message one-on-one or in groups with instant delivery, typing indicators and online presence.",
		"- Stay in context: reply to specific messages, pin important chats and keep unread counts in sync across devices.",
		"- Share images: send photos straight into any conversation with secure, signed uploads.",
		"",
		`Open your workspace: ${clientURL}`,
		"",
		"Best regards,",
		"The ThreadX Team",
		"",
		textFooter(
			"You're receiving this email because you created a ThreadX account.",
		),
	].join("\n");
}

export function createPasswordResetEmailText(
	userName: string,
	resetLink: string,
) {
	return [
		"Reset your ThreadX password",
		"",
		`Hi ${userName},`,
		"",
		"We received a request to reset the password for your ThreadX account.",
		"Choose a new password here:",
		resetLink,
		"",
		"This link expires in 1 hour and can only be used once.",
		"",
		"Didn't request this? You can safely ignore this email — your password won't change.",
		"",
		"Best regards,",
		"The ThreadX Team",
		"",
		textFooter(
			"You're receiving this email because a password reset was requested for your ThreadX account.",
		),
	].join("\n");
}

export function createPasswordResetConfirmationEmailText(
	userName: string,
	clientURL = "",
) {
	const forgotPasswordUrl = buildUrl(clientURL, "/forgot-password");

	return [
		"Your ThreadX password was updated",
		"",
		`Hi ${userName},`,
		"",
		"Your ThreadX password has been updated successfully. All active sessions have been signed out — you can sign in again with your new password.",
		"",
		"Wasn't you? Reset your password immediately so nobody else can access your account.",
		...(forgotPasswordUrl ? [`Reset your password: ${forgotPasswordUrl}`] : []),
		"",
		"Best regards,",
		"The ThreadX Team",
		"",
		textFooter(
			"You're receiving this email because your ThreadX password was changed.",
		),
	].join("\n");
}
