import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GOOGLE_OAUTH_STATE_KEY } from "@/config/google";
import { useAuthStore } from "@/store/useAuthStore";
import GoogleAuthCallbackPage from "./GoogleAuthCallbackPage";

vi.mock("sonner", () => ({
	toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

const googleLoginMock = vi.fn(async (code: string) => {
	void code;
});

const renderCallback = (entry: string) =>
	render(
		<StrictMode>
			<MemoryRouter initialEntries={[entry]}>
				<Routes>
					<Route
						path='/auth/google/callback'
						element={<GoogleAuthCallbackPage />}
					/>
					<Route path='/login' element={<div>login page</div>} />
					<Route path='/' element={<div>home page</div>} />
				</Routes>
			</MemoryRouter>
		</StrictMode>,
	);

beforeEach(() => {
	vi.clearAllMocks();
	sessionStorage.clear();
	googleLoginMock.mockReset();
	googleLoginMock.mockResolvedValue(undefined);
	useAuthStore.setState({
		googleLogin: googleLoginMock,
		isAuthenticated: false,
		isLoading: false,
		user: null,
		socket: null,
	});
});

describe("GoogleAuthCallbackPage", () => {
	it("validates state, exchanges the code once and opens the workspace", async () => {
		sessionStorage.setItem(GOOGLE_OAUTH_STATE_KEY, "state-123");
		renderCallback("/auth/google/callback?code=google-code&state=state-123");

		expect(screen.getByText(/completing google sign-in/i)).toBeInTheDocument();
		expect(await screen.findByText("home page")).toBeInTheDocument();
		expect(googleLoginMock).toHaveBeenCalledTimes(1);
		expect(googleLoginMock).toHaveBeenCalledWith("google-code");
		expect(sessionStorage.getItem(GOOGLE_OAUTH_STATE_KEY)).toBeNull();
	});

	it("rejects a mismatched state and returns to login without exchanging", async () => {
		sessionStorage.setItem(GOOGLE_OAUTH_STATE_KEY, "expected-state");
		renderCallback("/auth/google/callback?code=google-code&state=wrong-state");

		expect(await screen.findByText("login page")).toBeInTheDocument();
		expect(googleLoginMock).not.toHaveBeenCalled();
		expect(toast.error).toHaveBeenCalledWith(
			expect.stringMatching(/session expired/i),
		);
	});

	it("explains when the user cancels on Google's consent screen", async () => {
		renderCallback("/auth/google/callback?error=access_denied");

		expect(await screen.findByText("login page")).toBeInTheDocument();
		expect(googleLoginMock).not.toHaveBeenCalled();
		expect(toast.error).toHaveBeenCalledWith(
			"Google sign-in was cancelled.",
		);
	});

	it("returns to login when the API rejects the code", async () => {
		googleLoginMock.mockRejectedValue(new Error("Google login failed"));
		sessionStorage.setItem(GOOGLE_OAUTH_STATE_KEY, "state-123");

		renderCallback("/auth/google/callback?code=bad-code&state=state-123");

		expect(await screen.findByText("login page")).toBeInTheDocument();
		expect(googleLoginMock).toHaveBeenCalledTimes(1);
	});
});
