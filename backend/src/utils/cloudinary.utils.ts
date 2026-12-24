import crypto from "node:crypto";
import cloudinary from "../config/cloudinary.config.js";
import { ENV } from "../config/env.config.js";
import { logger } from "../config/logger.config.js";

export const CLOUDINARY_FOLDERS = {
	messages: "threadx/messages",
	groupAvatars: "threadx/group-avatars",
	profilePictures: "threadx/profile-pictures",
} as const;

const ALLOWED_FORMATS = "jpg,jpeg,png,webp,gif";

export interface UploadSignature {
	timestamp: number;
	signature: string;
	cloudName: string;
	apiKey: string;
	folder: string;
	publicId: string;
	allowedFormats: string;
}

/**
 * Signs a tightly scoped direct upload. The signature binds the target folder,
 * an allowed image-format list (enforced by Cloudinary) and a fresh random
 * `public_id` generated server-side, so a captured signature can only ever
 * write into its own dedicated asset slot under the right folder — never
 * overwrite existing assets or create arbitrary ones. Cloudinary upload
 * signatures also expire after one hour.
 */
export const createUploadSignature = (folder: string): UploadSignature => {
	const timestamp = Math.round(Date.now() / 1000);
	const publicId = crypto.randomUUID();

	const signature = cloudinary.utils.api_sign_request(
		{
			timestamp,
			folder,
			public_id: publicId,
			allowed_formats: ALLOWED_FORMATS,
		},
		ENV.CLOUDINARY_API_SECRET ?? "",
	);

	return {
		timestamp,
		signature,
		cloudName: ENV.CLOUDINARY_CLOUD_NAME ?? "",
		apiKey: ENV.CLOUDINARY_API_KEY ?? "",
		folder,
		publicId,
		allowedFormats: ALLOWED_FORMATS,
	};
};

/**
 * Accepts only HTTPS Cloudinary delivery URLs from this app's cloud that live
 * under the expected folder (e.g. `threadx/messages`). Prevents users from
 * storing arbitrary external URLs that would track or phish message recipients.
 */
export const isCloudinaryUrlForFolder = (
	value: unknown,
	folder: string,
): boolean => {
	if (typeof value !== "string" || !value) return false;
	if (!ENV.CLOUDINARY_CLOUD_NAME) return false;

	try {
		const url = new URL(value);
		if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") {
			return false;
		}

		const segments = url.pathname.split("/").filter(Boolean);
		if (
			segments[0] !== ENV.CLOUDINARY_CLOUD_NAME ||
			segments[1] !== "image" ||
			segments[2] !== "upload"
		) {
			return false;
		}

		const folderSegments = folder.split("/").filter(Boolean);
		// Leave at least one segment (the filename) after the folder.
		for (let i = 3; i <= segments.length - folderSegments.length - 1; i++) {
			if (
				folderSegments.every(
					(segment, offset) => segments[i + offset] === segment,
				)
			) {
				return true;
			}
		}

		return false;
	} catch {
		return false;
	}
};

/**
 * Extracts the Cloudinary public ID from one of our stored delivery URLs,
 * tolerating transformation segments and version prefixes. Returns null for
 * URLs outside this app's assets (e.g. Google profile pictures).
 */
export const getPublicIdFromCloudinaryUrl = (value: unknown): string | null => {
	if (typeof value !== "string" || !value) return null;

	try {
		const url = new URL(value);
		if (url.hostname !== "res.cloudinary.com") return null;

		const segments = url.pathname.split("/").filter(Boolean);
		if (segments[1] !== "image" || segments[2] !== "upload") return null;

		const appRoot = segments.indexOf("threadx");
		if (appRoot === -1 || appRoot >= segments.length - 1) return null;

		const publicIdSegments = segments.slice(appRoot);
		const lastIndex = publicIdSegments.length - 1;
		publicIdSegments[lastIndex] = (publicIdSegments[lastIndex] ?? "").replace(
			/\.[a-z0-9]+$/i,
			"",
		);

		const publicId = publicIdSegments.join("/");
		return publicId || null;
	} catch {
		return null;
	}
};

/** Best-effort asset cleanup; failures are logged and never break the request. */
export const destroyCloudinaryAsset = async (value: unknown): Promise<void> => {
	const publicId = getPublicIdFromCloudinaryUrl(value);
	if (!publicId) return;

	try {
		await cloudinary.uploader.destroy(publicId);
	} catch (error) {
		logger.error({ err: error, publicId }, "Failed to delete Cloudinary asset");
	}
};
