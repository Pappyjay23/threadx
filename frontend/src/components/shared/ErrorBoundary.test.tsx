import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ErrorBoundary from "./ErrorBoundary";

const Boom = () => {
	throw new Error("boom");
};

describe("ErrorBoundary", () => {
	it("renders children when nothing is wrong", () => {
		render(
			<ErrorBoundary>
				<p>All good</p>
			</ErrorBoundary>,
		);

		expect(screen.getByText("All good")).toBeInTheDocument();
	});

	it("shows a recoverable fallback instead of a blank screen", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});

		render(
			<ErrorBoundary>
				<Boom />
			</ErrorBoundary>,
		);

		expect(screen.getByRole("alert")).toBeInTheDocument();
		expect(
			screen.getByRole("heading", { name: /something went wrong/i }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /reload threadx/i }),
		).toBeInTheDocument();
	});
});
