import { axiosInstance } from "@/config/axios";

export interface UploadSignatureResponse {
	timestamp: number;
	signature: string;
	cloudName: string;
	apiKey: string;
	folder: string;
	publicId: string;
	allowedFormats: string;
}

/**
 * Requests a signed upload payload from the API and uploads the file straight
 * to Cloudinary with every signed parameter attached (folder, server-issued
 * public_id, allowed formats) so the signature validates.
 */
export const uploadImageToCloudinary = async (
	signatureEndpoint: string,
	file: File,
): Promise<string> => {
	const response = await axiosInstance.get<UploadSignatureResponse>(
		signatureEndpoint,
	);
	const {
		timestamp,
		signature,
		cloudName,
		apiKey,
		folder,
		publicId,
		allowedFormats,
	} = response.data;

	const formData = new FormData();
	formData.append("file", file);
	formData.append("timestamp", String(timestamp));
	formData.append("signature", signature);
	formData.append("api_key", apiKey);
	formData.append("folder", folder);
	formData.append("public_id", publicId);
	formData.append("allowed_formats", allowedFormats);

	const cloudinaryRes = await fetch(
		`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
		{ method: "POST", body: formData },
	);

	if (!cloudinaryRes.ok) throw new Error("Failed to upload image");

	const cloudinaryData = (await cloudinaryRes.json()) as {
		secure_url?: string;
	};
	if (!cloudinaryData.secure_url) throw new Error("Failed to upload image");

	return cloudinaryData.secure_url;
};
