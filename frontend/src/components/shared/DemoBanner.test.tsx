import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import DemoBanner from "./DemoBanner";

const { navigateMock } = vi.hoisted(() => ({ navigateMock: vi.fn() }));

vi.mock("react-router-dom", async (importOriginal) => {
	const actual = await importOriginal<typeof import("react-router-dom")>();
	return { ...actual, useNavigate: () => navigateMock };
});

const baseUser = {
	_id: "user-1",
	firstName: "Demo",
	lastName: "User",
	email: "demo@threadx.app",
	picture: "",
	authProvider: "email" as const,
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
	navigateMock.mockReset();
});

describe("DemoBanner", () => {
	it("renders nothing for real accounts", () => {
		useAuthStore.setState({
			user: { ...baseUser, email: "real@example.com", isDemo: false },
			logout: vi.fn(),
		});
		const { container } = render(<DemoBanner />);
		expect(container).toBeEmptyDOMElement();
	});

	it("explains the shared sandbox for demo accounts and exits on click", async () => {
		const logout = vi.fn().mockResolvedValue(undefined);
		useAuthStore.setState({
			user: { ...baseUser, isDemo: true },
			logout,
		});
		render(<DemoBanner />);

		expect(screen.getByText(/Live demo/i)).toBeInTheDocument();
		expect(
			screen.getAllByText(/resets between visits/i).length,
		).toBeGreaterThan(0);

		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: /exit demo/i }));
		});

		expect(logout).toHaveBeenCalledTimes(1);
		expect(navigateMock).toHaveBeenCalledWith("/landing");
	});
});
