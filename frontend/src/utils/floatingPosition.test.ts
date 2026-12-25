import { describe, expect, it } from "vitest";
import { computeFloatingPosition, type FloatingRect } from "./floatingPosition";

const rect = (overrides: Partial<FloatingRect> = {}): FloatingRect => ({
	top: 100,
	bottom: 130,
	left: 40,
	right: 100,
	width: 60,
	height: 30,
	...overrides,
});

describe("computeFloatingPosition", () => {
	it("opens below the trigger and aligns to its start edge when it fits", () => {
		const position = computeFloatingPosition({
			trigger: rect(),
			menuHeight: 120,
			menuWidth: 180,
			viewportWidth: 1000,
			viewportHeight: 700,
		});

		expect(position).toMatchObject({
			placement: "bottom",
			left: 40,
			top: 138,
			width: 180,
			maxHeight: 120,
			scrolls: false,
		});
		expect(position.bottom).toBeUndefined();
	});

	it("aligns to the trigger's end edge for right-aligned menus", () => {
		const position = computeFloatingPosition({
			trigger: rect({ left: 700, right: 760, width: 60 }),
			menuHeight: 120,
			menuWidth: 200,
			viewportWidth: 1000,
			viewportHeight: 700,
			align: "end",
		});

		expect(position.left).toBe(560);
		expect(position.placement).toBe("bottom");
	});

	it("flips above the trigger when there is no room below but room above", () => {
		const position = computeFloatingPosition({
			trigger: rect({ top: 500, bottom: 530 }),
			menuHeight: 200,
			menuWidth: 180,
			viewportWidth: 1000,
			viewportHeight: 700,
		});

		expect(position.placement).toBe("top");
		expect(position.bottom).toBe(208);
		expect(position.top).toBeUndefined();
		expect(position.maxHeight).toBe(200);
		expect(position.scrolls).toBe(false);
	});

	it("picks the side with more room and caps height to scroll when neither fits", () => {
		const below = computeFloatingPosition({
			trigger: rect({ top: 150, bottom: 170 }),
			menuHeight: 400,
			menuWidth: 180,
			viewportWidth: 1000,
			viewportHeight: 400,
		});
		expect(below.placement).toBe("bottom");
		expect(below.maxHeight).toBe(214);
		expect(below.scrolls).toBe(true);
		expect(below.top).toBe(178);

		const above = computeFloatingPosition({
			trigger: rect({ top: 300, bottom: 320 }),
			menuHeight: 400,
			menuWidth: 180,
			viewportWidth: 1000,
			viewportHeight: 400,
		});
		expect(above.placement).toBe("top");
		expect(above.maxHeight).toBe(284);
		expect(above.scrolls).toBe(true);
		expect(above.bottom).toBe(108);
	});

	it("clamps horizontally inside the viewport margins", () => {
		const nearRight = computeFloatingPosition({
			trigger: rect({ left: 950, right: 990, width: 40 }),
			menuHeight: 100,
			menuWidth: 200,
			viewportWidth: 1000,
			viewportHeight: 700,
		});
		expect(nearRight.left).toBe(792);

		const endAtRight = computeFloatingPosition({
			trigger: rect({ left: 950, right: 990, width: 40 }),
			menuHeight: 100,
			menuWidth: 200,
			viewportWidth: 1000,
			viewportHeight: 700,
			align: "end",
		});
		expect(endAtRight.left).toBe(790);

		const offLeft = computeFloatingPosition({
			trigger: rect({ left: -40, right: 20, width: 60 }),
			menuHeight: 100,
			menuWidth: 200,
			viewportWidth: 1000,
			viewportHeight: 700,
		});
		expect(offLeft.left).toBe(8);
	});

	it("caps width to the viewport and respects maxHeightCap", () => {
		const position = computeFloatingPosition({
			trigger: rect({ left: 20, right: 80, width: 60 }),
			menuHeight: 300,
			menuWidth: 240,
			viewportWidth: 180,
			viewportHeight: 700,
			maxHeightCap: 100,
		});

		expect(position.width).toBe(164);
		expect(position.maxWidth).toBe(164);
		expect(position.left).toBe(8);
		expect(position.maxHeight).toBe(100);
		expect(position.scrolls).toBe(true);
	});

	it("handles a tiny viewport without producing negative dimensions", () => {
		const position = computeFloatingPosition({
			trigger: rect({ top: 0, bottom: 10, left: 0, right: 10, width: 10 }),
			menuHeight: 120,
			menuWidth: 120,
			viewportWidth: 10,
			viewportHeight: 10,
		});

		expect(position.width).toBe(0);
		expect(position.maxHeight).toBe(0);
		expect(position.left).toBe(8);
		expect(position.scrolls).toBe(true);
	});
});
