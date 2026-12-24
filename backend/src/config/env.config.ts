import "dotenv/config";
import { z } from "zod";

/** Treats empty strings from .env files as "not set". */
const optionalString = z
	.string()
	.optional()
	.transform((value) => (value === "" ? undefined : value));

const envSchema = z
	.object({
		NODE_ENV: z
			.enum(["development", "production", "test"])
			.default("development"),
		PORT: z.coerce.number().int().positive().default(5001),
		MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
		JWT_ACCESS_SECRET: z
			.string()
			.min(16, "JWT_ACCESS_SECRET must be at least 16 characters"),
		JWT_REFRESH_SECRET: z
			.string()
			.min(16, "JWT_REFRESH_SECRET must be at least 16 characters"),
		JWT_ACCESS_TOKEN_EXPIRES_IN: optionalString,
		JWT_REFRESH_TOKEN_EXPIRES_IN: optionalString,
		CLIENT_URL: optionalString,
		SERVER_URL: optionalString,
		GOOGLE_CLIENT_ID: optionalString,
		GOOGLE_CLIENT_SECRET: optionalString,
		CLOUDINARY_CLOUD_NAME: optionalString,
		CLOUDINARY_API_KEY: optionalString,
		CLOUDINARY_API_SECRET: optionalString,
		ARCJET_KEY: optionalString,
		ARCJET_ENV: optionalString,
		RESEND_API_KEY: optionalString,
		RESEND_EMAIL_FROM_NAME: optionalString,
		RESEND_EMAIL_FROM: optionalString,
		NODEMAILER_EMAIL_FROM_NAME: optionalString,
		NODEMAILER_EMAIL_FROM: optionalString,
		NODEMAILER_EMAIL_PASS: optionalString,
		SEED_DEMO: optionalString,
		DEMO_RESET_HOURS: optionalString,
	})
	.superRefine((env, ctx) => {
		if (env.NODE_ENV !== "production") return;

		for (const key of ["CLIENT_URL", "ARCJET_KEY"] as const) {
			if (!env[key]) {
				ctx.addIssue({
					code: "custom",
					path: [key],
					message: `${key} is required in production`,
				});
			}
		}

		// Google sign-in needs both halves of the OAuth client when enabled.
		if (env.GOOGLE_CLIENT_ID && !env.GOOGLE_CLIENT_SECRET) {
			ctx.addIssue({
				code: "custom",
				path: ["GOOGLE_CLIENT_SECRET"],
				message: "GOOGLE_CLIENT_SECRET is required when GOOGLE_CLIENT_ID is set",
			});
		}
	});

export type Env = z.infer<typeof envSchema>;

/**
 * Pure parser (exported for tests). Throws a single readable error listing
 * every invalid/missing variable so misconfiguration fails fast at boot.
 */
export const parseEnv = (raw: NodeJS.ProcessEnv): Env => {
	const result = envSchema.safeParse(raw);
	if (!result.success) {
		const details = result.error.issues
			.map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
			.join("; ");
		throw new Error(`Invalid environment configuration — ${details}`);
	}
	return result.data;
};

export const ENV = parseEnv(process.env);
