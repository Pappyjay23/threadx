import { z } from "zod";
import { isObjectIdString } from "../utils/validation.utils.js";

const objectIdSchema = z
	.string()
	.refine(isObjectIdString, "Invalid identifier");

export const sendMessageSchema = z
	.object({
		text: z.string().max(2000, "Message is too long").optional(),
		image: z.string().optional(),
		conversationId: objectIdSchema.optional(),
		replyTo: objectIdSchema.optional(),
		// Client-generated optimistic id, echoed back on newMessage so the
		// sending tab and its other tabs can reconcile without duplicates.
		clientId: z.string().max(80).optional(),
	})
	.refine((data) => Boolean(data.text?.trim()) || Boolean(data.image), {
		message: "Text or image is required.",
		path: ["text"],
	});

export const editMessageSchema = z.object({
	text: z
		.string()
		.trim()
		.min(1, "Message text is required")
		.max(2000, "Message is too long"),
});

const groupNameSchema = z
	.string()
	.trim()
	.min(1, "Group name is required")
	.max(100, "Group name must be less than 100 characters");

export const createGroupSchema = z.object({
	name: groupNameSchema,
	participants: z
		.array(objectIdSchema)
		.min(1, "At least one participant is required")
		.max(100, "Too many participants"),
	groupAvatar: z.string().optional(),
});

export const updateGroupSchema = z.object({
	name: groupNameSchema.optional(),
	groupAvatar: z.string().optional(),
});

export const addMembersSchema = z.object({
	participants: z
		.array(objectIdSchema)
		.min(1, "At least one participant is required")
		.max(100, "Too many participants"),
});

export const removeMemberSchema = z.object({
	userId: objectIdSchema,
});
