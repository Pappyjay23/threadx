import { describe, expect, it } from "vitest";
import {
	CLOUDINARY_FOLDERS,
	createUploadSignature,
	getPublicIdFromCloudinaryUrl,
	isCloudinaryUrlForFolder,
} from "../utils/cloudinary.utils.js";

describe("Cloudinary upload security helpers", () => {
	const base = "https://res.cloudinary.com/test-cloud/image/upload";

	it("accepts only https delivery URLs from our cloud and folder", () => {
		expect(
			isCloudinaryUrlForFolder(
				`${base}/v1700000000/threadx/messages/pic.png`,
				CLOUDINARY_FOLDERS.messages,
			),
		).toBe(true);
		expect(
			isCloudinaryUrlForFolder(
				`${base}/w_800,c_limit/q_auto/f_auto/v1700000000/threadx/messages/pic.png`,
				CLOUDINARY_FOLDERS.messages,
			),
		).toBe(true);

		// Wrong folder, wrong cloud, insecure scheme, look-alike host.
		expect(
			isCloudinaryUrlForFolder(
				`${base}/v1/threadx/group-avatars/team.png`,
				CLOUDINARY_FOLDERS.messages,
			),
		).toBe(false);
		expect(
			isCloudinaryUrlForFolder(
				"https://res.cloudinary.com/other-cloud/image/upload/v1/threadx/messages/pic.png",
				CLOUDINARY_FOLDERS.messages,
			),
		).toBe(false);
		expect(
			isCloudinaryUrlForFolder(
				"http://res.cloudinary.com/test-cloud/image/upload/v1/threadx/messages/pic.png",
				CLOUDINARY_FOLDERS.messages,
			),
		).toBe(false);
		expect(
			isCloudinaryUrlForFolder(
				"https://evil.example/threadx/messages/pic.png",
				CLOUDINARY_FOLDERS.messages,
			),
		).toBe(false);
		expect(isCloudinaryUrlForFolder(null, CLOUDINARY_FOLDERS.messages)).toBe(
			false,
		);
	});

	it("extracts public ids from transformed and plain URLs, ignoring non-app assets", () => {
		expect(
			getPublicIdFromCloudinaryUrl(
				`${base}/v1700000000/threadx/messages/pic.png`,
			),
		).toBe("threadx/messages/pic");
		expect(
			getPublicIdFromCloudinaryUrl(
				`${base}/w_800,c_limit/q_auto,f_auto/v123/threadx/demo/demo-preview.png`,
			),
		).toBe("threadx/demo/demo-preview");
		expect(
			getPublicIdFromCloudinaryUrl(
				"https://lh3.googleusercontent.com/a/avatar.png",
			),
		).toBeNull();
		expect(getPublicIdFromCloudinaryUrl("not a url")).toBeNull();
	});

	it("signs uploads with folder, format list and a fresh public id", () => {
		const first = createUploadSignature(CLOUDINARY_FOLDERS.messages);
		const second = createUploadSignature(CLOUDINARY_FOLDERS.messages);

		expect(first.folder).toBe("threadx/messages");
		expect(first.allowedFormats).toBe("jpg,jpeg,png,webp,gif");
		expect(first.signature.length).toBeGreaterThan(20);
		expect(first.cloudName).toBe("test-cloud");
		// Each signature targets its own random public_id, so it cannot be
		// pointed at existing assets or arbitrary paths.
		expect(first.publicId).not.toBe(second.publicId);
		expect(first.signature).not.toBe(second.signature);
	});
});
