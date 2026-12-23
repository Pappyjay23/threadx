import type { Response } from "supertest";
import User from "../models/user.model.js";
import { generateAccessToken } from "../utils/token.utils.js";

let userCounter = 0;

export interface TestUser {
	user: {
		_id: { toString(): string };
		firstName: string;
		lastName?: string;
		email: string;
	};
	password: string;
	token: string;
	auth: string;
}

/** Creates a user directly in the DB and mints a valid access token. */
export const createTestUser = async (
	overrides: {
		firstName?: string;
		lastName?: string;
		email?: string;
		password?: string;
		isDemo?: boolean;
	} = {},
): Promise<TestUser> => {
	userCounter += 1;
	const firstName = overrides.firstName ?? "Test";
	const lastName = overrides.lastName ?? `User${userCounter}`;
	const email =
		overrides.email ?? `user-${userCounter}-${Date.now()}@example.com`;
	const password = overrides.password ?? "Password123";

	const user = await User.create({
		firstName,
		lastName,
		email,
		password,
		authProvider: "email",
		isDemo: overrides.isDemo ?? false,
	});

	const token = generateAccessToken(user._id.toString(), user.email);

	return { user, password, token, auth: `Bearer ${token}` };
};

/** Returns a `name=value` cookie string from a response, if present. */
export const getCookie = (res: Response, name: string): string | undefined => {
	const header = res.headers["set-cookie"];
	const cookies = Array.isArray(header) ? header : header ? [header] : [];
	return cookies.find((cookie) => cookie.startsWith(`${name}=`))?.split(";")[0];
};
