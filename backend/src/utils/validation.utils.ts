const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

/** True for a 24-character hex MongoDB ObjectId string. */
export const isObjectIdString = (value: unknown): value is string =>
	typeof value === "string" && OBJECT_ID_PATTERN.test(value);

/** Escapes user input before it is used inside a MongoDB `$regex`. */
export const escapeRegex = (value: string): string =>
	value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
