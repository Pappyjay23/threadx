import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useServerStatus } from "@/store/useServerStatus";
import ServerStatusNote from "./ServerStatusNote";

beforeEach(() => {
	vi.useFakeTimers();
	useServerStatus.setState({
		status: "unknown",
		startedAt: null,
		attempts: 0,
		error: null,
	});
});

afterEach(() => {
	vi.useRealTimers();
});

describe("ServerStatusNote", () => {
	it("stays hidden during the grace period, then explains the waking server with elapsed time", () => {
		useServerStatus.setState({
			status: "waking",
			startedAt: Date.now(),
			error: null,
		});
		render(<ServerStatusNote />);

		// Warm loads must not flash the cold-start note.
		expect(screen.queryByRole("status")).not.toBeInTheDocument();

		act(() => {
			vi.advanceTimersByTime(1_500);
		});
		expect(screen.getByRole("status")).toHaveTextContent(
			/Waking the demo server/i,
		);

		act(() => {
			vi.advanceTimersByTime(3_000);
		});
		expect(screen.getByRole("status")).toHaveTextContent(/4s/);
	});

	it("renders nothing once the server is ready", () => {
		useServerStatus.setState({ status: "ready" });
		const { container } = render(<ServerStatusNote />);
		expect(container).toBeEmptyDOMElement();
	});

	it("shows the unreachable state with a working retry button", async () => {
		const retry = vi.fn().mockResolvedValue(false);
		useServerStatus.setState({
			status: "unreachable",
			error:
				"The demo API is updating or unavailable right now. Try again shortly.",
			retry,
		});
		render(<ServerStatusNote />);

		const note = screen.getByRole("status");
		expect(note).toHaveTextContent(/updating or unavailable/i);
		// The probe now provides the full, specific message.
		expect(note).not.toHaveTextContent(/check your connection/i);

		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: /retry/i }));
		});
		expect(retry).toHaveBeenCalledTimes(1);
	});
});
