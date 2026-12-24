import { Resend } from "resend";
import { ENV } from "./env.config.js";

// Optional at boot: Resend is only used for production email. Keeping the
// client nullable lets the API start locally/Docker without email credentials.
export const resendClient = ENV.RESEND_API_KEY
	? new Resend(ENV.RESEND_API_KEY)
	: null;

export const resendSender = {
	name: ENV.RESEND_EMAIL_FROM_NAME,
	email: ENV.RESEND_EMAIL_FROM,
};
