/**
 * Boots the API for Playwright E2E runs:
 * forces a fresh demo workspace in the E2E database, then starts the normal
 * server. Environment variables must be set before importing app modules
 * because env.config reads process.env at module load time.
 */
import mongoose from "mongoose";

const mongoUri =
	process.env.E2E_MONGODB_URI ?? "mongodb://127.0.0.1:27017/threadx-e2e";

process.env.MONGODB_URI = mongoUri;
process.env.NODE_ENV ??= "development";
process.env.SEED_DEMO = "false";

// Defaults so E2E also boots on CI runners without a backend/.env file.
process.env.JWT_ACCESS_SECRET ||= "e2e-access-secret";
process.env.JWT_REFRESH_SECRET ||= "e2e-refresh-secret";
process.env.RESEND_API_KEY ||= "re_e2e_placeholder";
process.env.RESEND_EMAIL_FROM ||= "e2e@example.com";
process.env.RESEND_EMAIL_FROM_NAME ||= "ThreadX E2E";
process.env.NODEMAILER_EMAIL_FROM ||= "e2e@example.com";
process.env.NODEMAILER_EMAIL_PASS ||= "e2e";
process.env.NODEMAILER_EMAIL_FROM_NAME ||= "ThreadX E2E";

const { seedDemoData } = await import("./seed.js");

await mongoose.connect(mongoUri);
try {
	await seedDemoData();
} finally {
	await mongoose.disconnect();
}

await import("../server.js");
