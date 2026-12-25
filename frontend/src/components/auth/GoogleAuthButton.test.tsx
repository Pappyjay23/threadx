import { fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GOOGLE_OAUTH_STATE_KEY } from "@/config/google";
import GoogleAuthButton from "./GoogleAuthButton";

const { useGoogleLoginMock, useGoogleOAuthMock, googleLoginMock } = vi.hoisted(
	() => ({
		useGoogleLoginMock: vi.fn(),
		useGoogleOAuthMock: vi.fn(),
		googleLoginMock: vi.fn(),
	}),
);

vi.mock("@react-oauth/google", () => ({
	useGoogleLogin: useGoogleLoginMock,
	useGoogleOAuth: useGoogleOAuthMock,
}));

vi.mock("sonner", () => ({
	toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

beforeEach(() => {
	vi.clearAllMocks();
	sessionStorage.clear();
	useGoogleOAuthMock.mockReturnValue({
		clientId: "test-client-id",
		scriptLoadedSuccessfully: true,
	});
	useGoogleLoginMock.mockReturnValue(googleLoginMock);
});

describe("GoogleAuthButton", () => {
	it("configures redirect mode and stores CSRF state before redirecting", () => {
		render(<GoogleAuthButton />);

		expect(useGoogleLoginMock).toHaveBeenCalledWith(
			expect.objectContaining({
				flow: "auth-code",
				ux_mode: "redirect",
				redirect_uri: `${window.location.origin}/auth/google/callback`,
				state: expect.any(String),
			}),
		);
		const config = useGoogleLoginMock.mock.calls[0]?.[0] as {
			state: string;
		};

		fireEvent.click(
			screen.getByRole("button", { name: /continue with google/i }),
		);

		expect(sessionStorage.getItem(GOOGLE_OAUTH_STATE_KEY)).toBe(config.state);
		expect(googleLoginMock).toHaveBeenCalledTimes(1);
		expect(
			screen.getByRole("button", { name: /redirecting to google/i }),
		).toBeDisabled();
	});

	it("warns instead of redirecting when the Google script is still loading", () => {
		useGoogleOAuthMock.mockReturnValue({
			clientId: "test-client-id",
			scriptLoadedSuccessfully: false,
		});
		render(<GoogleAuthButton />);

		fireEvent.click(
			screen.getByRole("button", { name: /continue with google/i }),
		);

		expect(googleLoginMock).not.toHaveBeenCalled();
		expect(sessionStorage.getItem(GOOGLE_OAUTH_STATE_KEY)).toBeNull();
		expect(toast.error).toHaveBeenCalledWith(
			expect.stringMatching(/still loading/i),
		);
	});
});
