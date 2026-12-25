import { ENV } from "../config/env.config.js";
import { logger } from "../config/logger.config.js";
import { sender, transporter } from "../config/nodemailer.config.js";
import { resendClient, resendSender } from "../config/resend.config.js";
import {
	createPasswordResetConfirmationEmailTemplate,
	createPasswordResetConfirmationEmailText,
	createPasswordResetEmailTemplate,
	createPasswordResetEmailText,
	createWelcomeEmailTemplate,
	createWelcomeEmailText,
} from "../template/email.template.js";

const sendMail = async (
	templateSubject: string,
	targetEmail: string,
	html: string,
	text: string,
) => {
	// Never send real email from automated tests.
	if (ENV.NODE_ENV === "test") return;

	if (ENV.NODE_ENV === "development") {
		const info = await transporter.sendMail({
			from: `${sender.name} <${sender.email}>`,
			to: targetEmail,
			subject: templateSubject,
			html,
			text,
		});

		logger.info({ messageId: info.messageId }, "Email sent via Nodemailer");
		return;
	}

	if (!resendClient) {
		throw new Error("RESEND_API_KEY is not configured");
	}

	const { data, error } = await resendClient.emails.send({
		from: `${resendSender.name} <${resendSender.email}>`,
		to: targetEmail,
		subject: templateSubject,
		html,
		text,
	});

	if (error) {
		throw new Error(error.message || "Failed to send email");
	}

	logger.info({ messageId: data?.id }, "Email sent via Resend");
};

export const sendWelcomeEmail = async (
	userEmail: string,
	userName: string,
	clientURL: string,
) => {
	try {
		await sendMail(
			`Welcome to ThreadX, ${userName}!`,
			userEmail,
			createWelcomeEmailTemplate(userName, clientURL),
			createWelcomeEmailText(userName, clientURL),
		);
	} catch (error) {
		logger.error({ err: error }, "Error while sending welcome email");
	}
};

export const sendPasswordResetEmail = async (
	userEmail: string,
	userName: string,
	resetLink: string,
) => {
	await sendMail(
		"Reset your ThreadX password",
		userEmail,
		createPasswordResetEmailTemplate(userName, resetLink),
		createPasswordResetEmailText(userName, resetLink),
	);
};

export const sendPasswordResetConfirmationEmail = async (
	userEmail: string,
	userName: string,
	clientURL = ENV.CLIENT_URL || "",
) => {
	await sendMail(
		"Your ThreadX password was updated",
		userEmail,
		createPasswordResetConfirmationEmailTemplate(userName, clientURL),
		createPasswordResetConfirmationEmailText(userName, clientURL),
	);
};
