import type { Response } from "express";
import mongoose from "mongoose";
import type { AuthRequest } from "../middlewares/auth.middleware.js";
import Conversation from "../models/conversation.model.js";
import Message from "../models/message.model.js";
import User from "../models/user.model.js";
import type { IUser } from "../models/user.model.js";
import {
	sendErrorResponse,
	sendSuccessResponse,
} from "../utils/response.utils.js";
import { logger } from "../config/logger.config.js";
import { emitToUser, emitToUsers } from "../config/socket.config.js";
import { reconcileUnreadCount } from "../utils/conversation.utils.js";
import {
	CLOUDINARY_FOLDERS,
	createUploadSignature,
	destroyCloudinaryAsset,
	isCloudinaryUrlForFolder,
} from "../utils/cloudinary.utils.js";
import { escapeRegex, isObjectIdString } from "../utils/validation.utils.js";
import {
	addMembersSchema,
	createGroupSchema,
	editMessageSchema,
	removeMemberSchema,
	sendMessageSchema,
	updateGroupSchema,
} from "../schemas/message.schema.js";

const CONTACTS_PAGE_LIMIT = 20;
const MESSAGES_PAGE_LIMIT = 30;

export const getContacts = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");

		const page = Math.max(1, parseInt(req.query.page as string) || 1);
		const limit = CONTACTS_PAGE_LIMIT;
		const search = ((req.query.search as string) ?? "").trim().slice(0, 100);

		const viewer = await User.findById(loggedInUserId)
			.select("isDemo")
			.lean();
		const isDemoViewer = viewer?.isDemo === true;

		// Escape user input so it is matched literally (no regex injection/ReDoS).
		const safeSearch = escapeRegex(search);
		const searchFilter = search
			? {
					$or: [
						{ firstName: { $regex: safeSearch, $options: "i" } },
						{ lastName: { $regex: safeSearch, $options: "i" } },
						{ email: { $regex: safeSearch, $options: "i" } },
					],
				}
			: {};

		const filter = {
			_id: { $ne: loggedInUserId },
			// Demo accounts only ever see other demo accounts, and real accounts
			// never see demo accounts.
			...(isDemoViewer ? { isDemo: true } : { isDemo: { $ne: true } }),
			...searchFilter,
		};

		const [users, total] = await Promise.all([
			User.find(filter)
				.select("-password -__v")
				.skip((page - 1) * limit)
				.limit(limit),
			User.countDocuments(filter),
		]);

		const contacts = users.map((user) => ({
			id: user._id.toString(),
			name: `${user.firstName}${user.lastName ? ` ${user.lastName}` : ""}`,
			email: user.email,
			image: user.picture ?? "",
			username: user.email.split("@")[0],
			dateJoined: new Date(user.createdAt).toLocaleDateString("en-US", {
				month: "long",
				day: "numeric",
				year: "numeric",
			}),
		}));

		sendSuccessResponse(res, 200, "Contacts fetched successfully", {
			contacts,
			pagination: {
				page,
				limit,
				total,
				hasMore: page * limit < total,
			},
		});
	} catch (error) {
		logger.error({ err: error }, "Error in getContacts");
		sendErrorResponse(res, 500, "Error fetching contacts");
	}
};

export const getChats = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");

		const search = (req.query.search as string)?.trim() ?? "";
		const userObjectId = new mongoose.Types.ObjectId(loggedInUserId);

		const currentUser =
			await User.findById(loggedInUserId).select("pinnedChats");
		const pinnedChatIds = new Set(
			currentUser?.pinnedChats?.map((id) => id.toString()) || [],
		);

		// Find conversations where user is a participant (handle both legacy and new)
		const conversations = await Conversation.find({
			$and: [
				{
					participants: userObjectId,
					$or: [
						{ type: "group" },
						{ type: "direct" },
						{ type: { $exists: false } },
					],
				},
				{
					$or: [
						{ [`hidden.${loggedInUserId}`]: { $exists: false } },
						{ [`hidden.${loggedInUserId}`]: false },
					],
				},
			],
		})
			.sort({ lastMessageAt: -1 })
			.populate("participants", "-password -__v");

		const chats = await Promise.all(
			conversations.map(async (conv) => {
				const isDirectChat = conv.type === "direct" || !conv.type;

				let lastMessage;
				if (isDirectChat) {
					// Direct chat: include both new and legacy messages
					lastMessage = await Message.findOne({
						$or: [
							{ conversationId: conv._id },
							{
								$or: [
									{
										senderId: userObjectId,
										receiverId: { $in: conv.participants },
									},
									{
										senderId: { $in: conv.participants },
										receiverId: userObjectId,
									},
								],
							},
						],
					}).sort({ createdAt: -1 });
				} else {
					// Group chat: ONLY messages with this conversationId
					lastMessage = await Message.findOne({
						conversationId: conv._id,
					}).sort({ createdAt: -1 });
				}

				let partner = null;
				let chatName = conv.name || "Untitled Group";
				let chatImage = conv.groupAvatar || "";
				let email = "";
				let username = "";
				let dateJoined = "";

				if (conv.type === "direct" || !conv.type) {
					// Treat missing type as direct chat (legacy)
					partner = (conv.participants as unknown as IUser[]).find(
						(p) => p._id.toString() !== loggedInUserId,
					);
					if (partner) {
						chatName =
							partner.firstName +
							(partner.lastName ? ` ${partner.lastName}` : "");
						chatImage = partner.picture || "";
						email = partner.email || "";
						username = partner.email?.split("@")[0] || "";
						dateJoined = new Date(partner.createdAt).toLocaleDateString(
							"en-US",
							{
								month: "long",
								day: "numeric",
								year: "numeric",
							},
						);
					} else {
						chatName = "Deleted User";
					}
				}

				if (search && !chatName.toLowerCase().includes(search.toLowerCase())) {
					return null;
				}

				// Build members list for groups
				let members: { id: string; name: string; image: string }[] = [];
				if (conv.type === "group") {
					members = (conv.participants as unknown as IUser[]).map((p) => ({
						id: p._id.toString(),
						name: `${p.firstName}${p.lastName ? ` ${p.lastName}` : ""}`,
						image: p.picture || "",
					}));
				}

				return {
					id: conv._id.toString(),
					partnerId: partner?._id?.toString(),
					type: conv.type || "direct",
					name: chatName,
					image: chatImage,
					email,
					username,
					dateJoined,
					admin: conv.admin?.toString(),
					members,
					message: lastMessage
						? lastMessage.image
							? "📷 Image"
							: lastMessage.text
						: "No messages yet",
					unread: conv.unreadCount?.get(loggedInUserId) || 0,
					typing: false,
					isPinned: pinnedChatIds.has(conv._id.toString()),
					lastUpdated: conv.lastMessageAt
						? new Date(conv.lastMessageAt).toLocaleTimeString([], {
								hour: "2-digit",
								minute: "2-digit",
							})
						: "",
					lastUpdatedTimestamp: conv.lastMessageAt
						? new Date(conv.lastMessageAt).getTime()
						: 0,
				};
			}),
		);

		const filteredChats = chats
			.filter((c): c is NonNullable<typeof c> => c !== null)
			.sort((a, b) => {
				if (a.isPinned && !b.isPinned) return -1;
				if (!a.isPinned && b.isPinned) return 1;
				return b.lastUpdatedTimestamp - a.lastUpdatedTimestamp;
			});

		sendSuccessResponse(res, 200, "Chats fetched successfully", filteredChats);
	} catch (error) {
		logger.error({ err: error }, "Error in getChats");
		sendErrorResponse(res, 500, "Error fetching chats");
	}
};

export const getMessagesByConversationId = async (
	req: AuthRequest,
	res: Response,
) => {
	try {
		const rawConversationId = req.params.id;
		const conversationId =
			typeof rawConversationId === "string"
				? rawConversationId
				: rawConversationId?.[0];
		const loggedInUserId = req.user?.id;

		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");
		if (!conversationId)
			return sendErrorResponse(res, 400, "Conversation id not provided");
		if (!isObjectIdString(conversationId))
			return sendErrorResponse(res, 400, "Invalid conversation id");

		const conversation = await Conversation.findById(conversationId);
		if (!conversation)
			return sendErrorResponse(res, 404, "Conversation not found");
		if (
			!conversation.participants.some((p) => p.toString() === loggedInUserId)
		) {
			return sendErrorResponse(res, 403, "Forbidden — not a participant");
		}

		const cursor = req.query.cursor as string | undefined;
		if (cursor && !isObjectIdString(cursor)) {
			return sendErrorResponse(res, 400, "Invalid cursor");
		}
		const limit = MESSAGES_PAGE_LIMIT;

		const isDirect = conversation.type === "direct" || !conversation.type;

		let filter: Record<string, unknown>;

		if (isDirect) {
			// For direct chats: include both new messages (conversationId) and legacy messages (senderId/receiverId)
			const otherParticipant = conversation.participants.find(
				(p) => p.toString() !== loggedInUserId,
			);

			filter = {
				$or: [
					{ conversationId: new mongoose.Types.ObjectId(conversationId) },
					...(otherParticipant
						? [
								{
									$or: [
										{
											senderId: new mongoose.Types.ObjectId(loggedInUserId),
											receiverId: new mongoose.Types.ObjectId(
												otherParticipant.toString(),
											),
										},
										{
											senderId: new mongoose.Types.ObjectId(
												otherParticipant.toString(),
											),
											receiverId: new mongoose.Types.ObjectId(loggedInUserId),
										},
									],
								},
							]
						: []),
				],
			};
		} else {
			// For groups: ONLY fetch messages with matching conversationId
			filter = { conversationId: new mongoose.Types.ObjectId(conversationId) };
		}

		if (cursor) {
			filter._id = { $lt: new mongoose.Types.ObjectId(cursor) };
		}

		const messages = await Message.find(filter)
			.select("-__v")
			.populate({
				path: "senderId",
				select: "firstName lastName picture",
			})
			.populate({
				path: "replyTo",
				populate: {
					path: "senderId",
					select: "firstName lastName",
				},
			})
			.sort({ _id: -1 })
			.limit(limit + 1);

		const hasMore = messages.length > limit;
		if (hasMore) messages.pop();

		messages.reverse();

		const lastReadAt = conversation.lastReadAt?.get(loggedInUserId) || null;

		sendSuccessResponse(res, 200, "Messages fetched successfully", {
			messages,
			hasMore,
			lastReadAt,
		});
	} catch (error) {
		logger.error({ err: error }, "Error in getMessagesByConversationId");
		sendErrorResponse(res, 500, "Error fetching messages");
	}
};

export const getMessagesByUserId = async (req: AuthRequest, res: Response) => {
	try {
		const rawUserToChatId = req.params.id;
		const userToChatId =
			typeof rawUserToChatId === "string"
				? rawUserToChatId
				: rawUserToChatId?.[0];
		const loggedInUserId = req.user?.id;

		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");
		if (!userToChatId)
			return sendErrorResponse(res, 400, "Chat id not provided");
		if (!isObjectIdString(userToChatId))
			return sendErrorResponse(res, 400, "Invalid user id");

		// Find direct conversation (handle both legacy and new)
		const participants = [loggedInUserId as string, userToChatId as string]
			.sort()
			.map((id) => new mongoose.Types.ObjectId(id));

		const conversation = await Conversation.findOne({
			participants,
			$or: [{ type: "direct" }, { type: { $exists: false } }],
		});

		if (!conversation) {
			// Fall back to old message query for legacy messages without a conversation
			const cursor = req.query.cursor as string | undefined;
			if (cursor && !isObjectIdString(cursor)) {
				return sendErrorResponse(res, 400, "Invalid cursor");
			}
			const limit = MESSAGES_PAGE_LIMIT;

			const filter: Record<string, unknown> = {
				$or: [
					{
						senderId: new mongoose.Types.ObjectId(loggedInUserId),
						receiverId: new mongoose.Types.ObjectId(userToChatId),
					},
					{
						senderId: new mongoose.Types.ObjectId(userToChatId),
						receiverId: new mongoose.Types.ObjectId(loggedInUserId),
					},
				],
			};

			if (cursor) {
				filter._id = { $lt: new mongoose.Types.ObjectId(cursor) };
			}

			const messages = await Message.find(filter)
				.select("-__v")
				.sort({ _id: -1 })
				.limit(limit + 1);

			const hasMore = messages.length > limit;
			if (hasMore) messages.pop();
			messages.reverse();

			return sendSuccessResponse(res, 200, "Messages fetched successfully", {
				messages,
				hasMore,
				lastReadAt: null,
			});
		}

		// Delegate to conversation-based fetching
		req.params.id = conversation._id.toString();
		return getMessagesByConversationId(req, res);
	} catch (error) {
		logger.error({ err: error }, "Error in getMessagesByUserId");
		sendErrorResponse(res, 500, "Error fetching messages");
	}
};

export const uploadMessageSignature = (_req: AuthRequest, res: Response) => {
	res.json(createUploadSignature(CLOUDINARY_FOLDERS.messages));
};

export const sendMessage = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");

		const rawPartnerId = req.params.id;
		const partnerId =
			typeof rawPartnerId === "string" ? rawPartnerId : rawPartnerId?.[0];

		const parsed = sendMessageSchema.safeParse(req.body ?? {});
		if (!parsed.success) {
			return sendErrorResponse(
				res,
				400,
				parsed.error.issues[0]?.message ?? "Invalid message payload",
			);
		}
		const { text, image, conversationId, replyTo, clientId } = parsed.data;

		if (image && !isCloudinaryUrlForFolder(image, CLOUDINARY_FOLDERS.messages)) {
			return sendErrorResponse(
				res,
				400,
				"Image must be uploaded through ThreadX before sending",
			);
		}

		let conversation;

		if (conversationId) {
			// Try to find existing conversation
			conversation = await Conversation.findById(conversationId);

			if (conversation) {
				// Existing conversation found — verify participation
				if (
					!conversation.participants.some(
						(p) => p.toString() === loggedInUserId,
					)
				) {
					return sendErrorResponse(res, 403, "Forbidden — not a participant");
				}
			}
		}

		// No conversation yet (first message to a contact, or a legacy id) — use partnerId
		if (!conversation && partnerId) {
			if (!isObjectIdString(partnerId)) {
				return sendErrorResponse(res, 400, "Invalid recipient id");
			}
			if (loggedInUserId === partnerId) {
				return sendErrorResponse(res, 400, "You cannot send a message to yourself.");
			}

			const [sender, receiver] = await Promise.all([
				User.findById(loggedInUserId).select("isDemo").lean(),
				User.findById(partnerId).select("isDemo").lean(),
			]);
			if (!receiver) return sendErrorResponse(res, 404, "Receiver not found.");
			if (Boolean(sender?.isDemo) !== Boolean(receiver.isDemo)) {
				return sendErrorResponse(
					res,
					403,
					"Demo accounts can only message demo accounts.",
				);
			}

			const participants = [loggedInUserId, partnerId]
				.sort()
				.map((id) => new mongoose.Types.ObjectId(id));

			conversation = await Conversation.findOneAndUpdate(
				{ participants, type: "direct" },
				{ $set: { lastMessageAt: new Date() } },
				{ upsert: true, returnDocument: "after" },
			);
		}

		if (!conversation) {
			return sendErrorResponse(
				res,
				400,
				"Conversation ID or Partner ID is required",
			);
		}

		if (replyTo) {
			const replyTarget = await Message.findById(replyTo).select(
				"conversationId",
			);
			if (
				!replyTarget ||
				replyTarget.conversationId.toString() !== conversation._id.toString()
			) {
				return sendErrorResponse(res, 400, "Invalid reply target");
			}
		}

		const message = await Message.create({
			senderId: loggedInUserId,
			receiverId:
				conversation.type === "direct"
					? conversation.participants.find(
							(p) => p.toString() !== loggedInUserId,
						) || null
					: null,
			conversationId: conversation._id,
			replyTo: replyTo || null,
			text: text || "",
			image: image || "",
		});

		const unreadUpdates: Record<string, number> = {};
		conversation.participants.forEach((p) => {
			const pId = p.toString();
			if (pId !== loggedInUserId) {
				unreadUpdates[`unreadCount.${pId}`] = 1;
			}
		});

		const updatedConversation = await Conversation.findByIdAndUpdate(
			conversation._id,
			{
				$set: { lastMessageAt: new Date() },
				$inc: unreadUpdates,
				$unset: Object.fromEntries(
					conversation.participants.map((p) => [`hidden.${p.toString()}`, ""]),
				),
			},
			{ returnDocument: "after" },
		);

		const populatedMessage = await Message.findById((message as any)._id)
			.populate("senderId", "firstName lastName picture")
			.populate({
				path: "replyTo",
				populate: { path: "senderId", select: "firstName lastName" },
			});

		if (!populatedMessage) throw new Error("Failed to fetch populated message");

		const participantIds = conversation.participants.map((p) => p.toString());
		const conversationIdStr = conversation._id.toString();

		// Broadcast to every participant's sockets (including the sender's other
		// tabs); `tempId` lets the originating tab reconcile its optimistic entry.
		emitToUsers(participantIds, "newMessage", {
			...populatedMessage.toObject(),
			tempId: clientId ?? null,
		});

		for (const participantId of participantIds) {
			if (participantId === loggedInUserId) continue;
			emitToUser(participantId, "unreadUpdate", {
				conversationId: conversationIdStr,
				count: updatedConversation?.unreadCount?.get(participantId) ?? 0,
			});
		}

		sendSuccessResponse(
			res,
			201,
			"Message sent successfully",
			populatedMessage,
		);
	} catch (error) {
		logger.error({ err: error }, "Error in sendMessage");
		sendErrorResponse(res, 500, "Error sending message");
	}
};

export const markAsRead = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		const rawConversationId = req.params.id;
		const requestedId =
			typeof rawConversationId === "string"
				? rawConversationId
				: rawConversationId?.[0];

		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");
		if (!requestedId)
			return sendErrorResponse(res, 400, "Conversation id not provided");
		if (!isObjectIdString(requestedId))
			return sendErrorResponse(res, 400, "Invalid conversation id");

		let conversation = await Conversation.findById(requestedId).select(
			"participants",
		);

		// Contact-start chats are keyed by the partner's user id before a real
		// conversation is resolved; accept that id and map it to the direct chat.
		if (!conversation && requestedId !== loggedInUserId) {
			const participants = [loggedInUserId, requestedId]
				.sort()
				.map((id) => new mongoose.Types.ObjectId(id));
			conversation = await Conversation.findOne({
				participants,
				$or: [{ type: "direct" }, { type: { $exists: false } }],
			}).select("participants");
		}

		if (!conversation)
			return sendErrorResponse(res, 404, "Conversation not found");
		if (
			!conversation.participants.some((p) => p.toString() === loggedInUserId)
		) {
			return sendErrorResponse(res, 403, "Forbidden - not a participant");
		}
		const conversationId = conversation._id.toString();

		const readAt = new Date();
		const updatedConversation = await Conversation.findByIdAndUpdate(
			conversationId,
			{
				$set: {
					[`lastReadAt.${loggedInUserId}`]: readAt,
					[`unreadCount.${loggedInUserId}`]: 0,
				},
			},
			{ returnDocument: "after" },
		);

		const participantIds = conversation.participants.map((p) => p.toString());
		// Sync the reader's other tabs and let everyone else clear receipts.
		emitToUser(loggedInUserId, "unreadUpdate", {
			conversationId,
			count: 0,
		});
		emitToUsers(
			participantIds.filter((participantId) => participantId !== loggedInUserId),
			"messagesRead",
			{
				conversationId,
				userId: loggedInUserId,
				lastReadAt:
					updatedConversation?.lastReadAt?.get(loggedInUserId) ?? readAt,
			},
		);

		sendSuccessResponse(res, 200, "Messages marked as read");
	} catch (error) {
		logger.error({ err: error }, "Error in markAsRead");
		sendErrorResponse(res, 500, "Error marking messages as read");
	}
};

export const createGroup = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");

		const parsed = createGroupSchema.safeParse(req.body ?? {});
		if (!parsed.success) {
			return sendErrorResponse(
				res,
				400,
				parsed.error.issues[0]?.message ?? "Invalid group payload",
			);
		}
		const { name, participants, groupAvatar } = parsed.data;

		if (
			groupAvatar &&
			!isCloudinaryUrlForFolder(groupAvatar, CLOUDINARY_FOLDERS.groupAvatars)
		) {
			return sendErrorResponse(res, 400, "Invalid group avatar URL");
		}

		const allParticipants = [...new Set([loggedInUserId, ...participants])];

		const [creator, participantUsers] = await Promise.all([
			User.findById(loggedInUserId).select("isDemo").lean(),
			User.find({ _id: { $in: allParticipants } }).select("isDemo").lean(),
		]);
		if (!creator) return sendErrorResponse(res, 401, "Unauthorized");
		if (participantUsers.length !== allParticipants.length) {
			return sendErrorResponse(
				res,
				400,
				"One or more participants do not exist",
			);
		}
		if (
			participantUsers.some(
				(user) => Boolean(user.isDemo) !== Boolean(creator.isDemo),
			)
		) {
			return sendErrorResponse(
				res,
				403,
				"Demo accounts can only share groups with other demo accounts",
			);
		}

		const conversation = await Conversation.create({
			type: "group",
			name,
			groupAvatar: groupAvatar || "",
			participants: allParticipants,
			admin: loggedInUserId,
			lastMessageAt: new Date(),
		});

		emitToUsers(allParticipants, "chatsChanged", {});

		sendSuccessResponse(res, 201, "Group created successfully", conversation);
	} catch (error) {
		logger.error({ err: error }, "Error in createGroup");
		sendErrorResponse(res, 500, "Error creating group");
	}
};

export const updateGroup = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");
		const rawId = req.params.id;
		const id = typeof rawId === "string" ? rawId : rawId?.[0];
		if (!id) return sendErrorResponse(res, 400, "Group id not provided");
		if (!isObjectIdString(id)) {
			return sendErrorResponse(res, 400, "Invalid group id");
		}

		const parsed = updateGroupSchema.safeParse(req.body ?? {});
		if (!parsed.success) {
			return sendErrorResponse(
				res,
				400,
				parsed.error.issues[0]?.message ?? "Invalid group payload",
			);
		}
		const { name, groupAvatar } = parsed.data;

		if (
			groupAvatar &&
			!isCloudinaryUrlForFolder(groupAvatar, CLOUDINARY_FOLDERS.groupAvatars)
		) {
			return sendErrorResponse(res, 400, "Invalid group avatar URL");
		}

		const group = await Conversation.findById(id);
		if (!group || group.type !== "group")
			return sendErrorResponse(res, 404, "Group not found");
		if (group.admin?.toString() !== loggedInUserId)
			return sendErrorResponse(res, 403, "Only admin can update group");

		if (name) group.name = name;
		if (groupAvatar) group.groupAvatar = groupAvatar;
		await group.save();

		emitToUsers(
			group.participants.map((participant) => participant.toString()),
			"chatsChanged",
			{},
		);

		sendSuccessResponse(res, 200, "Group updated successfully", group);
	} catch (error) {
		logger.error({ err: error }, "Error in updateGroup");
		sendErrorResponse(res, 500, "Error updating group");
	}
};

export const addMembers = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");
		const rawId = req.params.id;
		const id = typeof rawId === "string" ? rawId : rawId?.[0];
		if (!id) return sendErrorResponse(res, 400, "Group id not provided");
		if (!isObjectIdString(id)) {
			return sendErrorResponse(res, 400, "Invalid group id");
		}

		const parsed = addMembersSchema.safeParse(req.body ?? {});
		if (!parsed.success) {
			return sendErrorResponse(
				res,
				400,
				parsed.error.issues[0]?.message ?? "Invalid member payload",
			);
		}
		const { participants } = parsed.data;

		const group = await Conversation.findById(id);
		if (!group || group.type !== "group")
			return sendErrorResponse(res, 404, "Group not found");
		if (group.admin?.toString() !== loggedInUserId)
			return sendErrorResponse(res, 403, "Only admin can add members");

		const newIds = [...new Set(participants)].filter(
			(participantId) =>
				!group.participants.some((p) => p.toString() === participantId),
		);

		if (newIds.length > 0) {
			const [admin, newUsers] = await Promise.all([
				User.findById(loggedInUserId).select("isDemo").lean(),
				User.find({ _id: { $in: newIds } }).select("isDemo").lean(),
			]);
			if (newUsers.length !== newIds.length) {
				return sendErrorResponse(
					res,
					400,
					"One or more participants do not exist",
				);
			}
			if (
				newUsers.some(
					(user) => Boolean(user.isDemo) !== Boolean(admin?.isDemo),
				)
			) {
				return sendErrorResponse(
					res,
					403,
					"Demo accounts can only share groups with other demo accounts",
				);
			}
		}

		group.participants = [
			...group.participants,
			...newIds.map((participantId) => new mongoose.Types.ObjectId(participantId)),
		];
		// New members shouldn't inherit historical messages as unread if a
		// later deletion triggers unread reconciliation.
		const joinedAt = new Date();
		for (const participantId of newIds) {
			group.lastReadAt.set(participantId, joinedAt);
			group.unreadCount.set(participantId, 0);
		}
		await group.save();

		emitToUsers(
			group.participants.map((participant) => participant.toString()),
			"chatsChanged",
			{},
		);

		sendSuccessResponse(res, 200, "Members added successfully", group);
	} catch (error) {
		logger.error({ err: error }, "Error in addMembers");
		sendErrorResponse(res, 500, "Error adding members");
	}
};

export const removeMember = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");
		const rawId = req.params.id;
		const id = typeof rawId === "string" ? rawId : rawId?.[0];
		if (!id) return sendErrorResponse(res, 400, "Group id not provided");
		if (!isObjectIdString(id)) {
			return sendErrorResponse(res, 400, "Invalid group id");
		}

		const parsed = removeMemberSchema.safeParse(req.body ?? {});
		if (!parsed.success) {
			return sendErrorResponse(
				res,
				400,
				parsed.error.issues[0]?.message ?? "Invalid member payload",
			);
		}
		const { userId } = parsed.data;

		const group = await Conversation.findById(id);
		if (!group || group.type !== "group")
			return sendErrorResponse(res, 404, "Group not found");
		if (group.admin?.toString() !== loggedInUserId)
			return sendErrorResponse(res, 403, "Only admin can remove members");
		if (userId === group.admin?.toString())
			return sendErrorResponse(res, 400, "Cannot remove admin");

		group.participants = group.participants.filter(
			(p) => p.toString() !== userId,
		);
		await group.save();

		emitToUsers(
			[...group.participants.map((p) => p.toString()), userId],
			"chatsChanged",
			{},
		);

		sendSuccessResponse(res, 200, "Member removed successfully", group);
	} catch (error) {
		logger.error({ err: error }, "Error in removeMember");
		sendErrorResponse(res, 500, "Error removing member");
	}
};

export const leaveGroup = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");
		const rawId = req.params.id;
		const id = typeof rawId === "string" ? rawId : rawId?.[0];
		if (!id) return sendErrorResponse(res, 400, "Group id not provided");
		if (!isObjectIdString(id)) {
			return sendErrorResponse(res, 400, "Invalid group id");
		}

		const group = await Conversation.findById(id);
		if (!group || group.type !== "group")
			return sendErrorResponse(res, 404, "Group not found");
		if (group.admin?.toString() === loggedInUserId)
			return sendErrorResponse(
				res,
				400,
				"Admin cannot leave. Delete the group instead.",
			);

		group.participants = group.participants.filter(
			(p) => p.toString() !== loggedInUserId,
		);
		await group.save();

		emitToUsers(
			[
				...group.participants.map((p) => p.toString()),
				loggedInUserId,
			],
			"chatsChanged",
			{},
		);

		sendSuccessResponse(res, 200, "Left group successfully");
	} catch (error) {
		logger.error({ err: error }, "Error in leaveGroup");
		sendErrorResponse(res, 500, "Error leaving group");
	}
};

export const deleteGroup = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		const rawId = req.params.id;
		const id = typeof rawId === "string" ? rawId : rawId?.[0];

		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");
		if (!id) return sendErrorResponse(res, 400, "Group id not provided");
		if (!isObjectIdString(id)) {
			return sendErrorResponse(res, 400, "Invalid group id");
		}

		const group = await Conversation.findById(id);
		if (!group || group.type !== "group")
			return sendErrorResponse(res, 404, "Group not found");
		if (group.admin?.toString() !== loggedInUserId)
			return sendErrorResponse(res, 403, "Only admin can delete the group");

		// Remove the group avatar and all message images from Cloudinary (best effort).
		const messagesWithImages = await Message.find({
			conversationId: id,
			image: { $exists: true, $ne: "" },
		}).select("image");

		await Promise.all([
			destroyCloudinaryAsset(group.groupAvatar),
			...messagesWithImages.map((message) =>
				destroyCloudinaryAsset(message.image),
			),
		]);

		const conversationObjectId = new mongoose.Types.ObjectId(id);

		// Delete all messages in this conversation
		await Message.deleteMany({ conversationId: conversationObjectId });

		// Delete the conversation itself
		await Conversation.findByIdAndDelete(id);

		emitToUsers(
			group.participants.map((participant) => participant.toString()),
			"chatsChanged",
			{},
		);

		sendSuccessResponse(res, 200, "Group deleted successfully");
	} catch (error) {
		logger.error({ err: error }, "Error in deleteGroup");
		sendErrorResponse(res, 500, "Error deleting group");
	}
};

export const deleteDirectChat = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		const rawConversationId = req.params.id;
		const conversationId =
			typeof rawConversationId === "string"
				? rawConversationId
				: rawConversationId?.[0];

		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");
		if (!conversationId)
			return sendErrorResponse(res, 400, "Conversation id not provided");
		if (!isObjectIdString(conversationId)) {
			return sendErrorResponse(res, 400, "Invalid conversation id");
		}

		const conversation = await Conversation.findById(conversationId);
		if (!conversation)
			return sendErrorResponse(res, 404, "Conversation not found");
		if (conversation.type === "group") {
			return sendErrorResponse(
				res,
				400,
				"Use delete group endpoint for group chats",
			);
		}
		if (
			!conversation.participants.some((p) => p.toString() === loggedInUserId)
		) {
			return sendErrorResponse(res, 403, "Forbidden — not a participant");
		}

		// Soft delete: mark as hidden for this user
		conversation.hidden.set(loggedInUserId, true);
		conversation.unreadCount.set(loggedInUserId, 0);
		await conversation.save();

		// Remove from pinned chats
		await User.findByIdAndUpdate(loggedInUserId, {
			$pull: { pinnedChats: new mongoose.Types.ObjectId(conversationId) },
		});

		// Keep the user's other tabs in sync (hide is per-user).
		emitToUser(loggedInUserId, "chatsChanged", {});

		sendSuccessResponse(res, 200, "Chat deleted successfully");
	} catch (error) {
		logger.error({ err: error }, "Error in deleteDirectChat");
		sendErrorResponse(res, 500, "Error deleting chat");
	}
};

export const uploadGroupAvatarSignature = (_req: AuthRequest, res: Response) => {
	res.json(createUploadSignature(CLOUDINARY_FOLDERS.groupAvatars));
};

export const editMessage = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");

		const rawMessageId = req.params.messageId;
		const messageId =
			typeof rawMessageId === "string" ? rawMessageId : rawMessageId?.[0];
		if (!messageId)
			return sendErrorResponse(res, 400, "Message id not provided");
		if (!isObjectIdString(messageId)) {
			return sendErrorResponse(res, 400, "Invalid message id");
		}

		const parsed = editMessageSchema.safeParse(req.body ?? {});
		if (!parsed.success) {
			return sendErrorResponse(
				res,
				400,
				parsed.error.issues[0]?.message ?? "Invalid message payload",
			);
		}

		const message = await Message.findById(messageId);
		if (!message) return sendErrorResponse(res, 404, "Message not found");
		if (message.senderId.toString() !== loggedInUserId) {
			return sendErrorResponse(
				res,
				403,
				"Forbidden - you can only edit your own messages",
			);
		}
		// v1 scope: only messages that already contain text/captions are editable.
		if (!message.text?.trim()) {
			return sendErrorResponse(
				res,
				400,
				"Only messages with text can be edited",
			);
		}

		message.text = parsed.data.text;
		message.editedAt = new Date();
		await message.save();

		const populatedMessage = await Message.findById(message._id)
			.populate("senderId", "firstName lastName picture")
			.populate({
				path: "replyTo",
				populate: { path: "senderId", select: "firstName lastName" },
			});
		if (!populatedMessage) throw new Error("Failed to fetch updated message");

		const conversationId = message.conversationId.toString();
		const conversation = await Conversation.findById(conversationId).select(
			"participants",
		);
		const participantIds = conversation
			? conversation.participants.map((p) => p.toString())
			: [
					loggedInUserId,
					...(message.receiverId ? [message.receiverId.toString()] : []),
				];

		emitToUsers(participantIds, "messageEdited", {
			messageId: message._id.toString(),
			conversationId,
			text: message.text,
			editedAt: message.editedAt.toISOString(),
		});
		emitToUsers(participantIds, "chatsChanged", {});

		sendSuccessResponse(
			res,
			200,
			"Message updated successfully",
			populatedMessage,
		);
	} catch (error) {
		logger.error({ err: error }, "Error in editMessage");
		sendErrorResponse(res, 500, "Error editing message");
	}
};

export const deleteMessage = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");

		const rawMessageId = req.params.messageId;
		const messageId =
			typeof rawMessageId === "string" ? rawMessageId : rawMessageId?.[0];
		if (!messageId) {
			return sendErrorResponse(res, 400, "Message id not provided");
		}
		if (!isObjectIdString(messageId)) {
			return sendErrorResponse(res, 400, "Invalid message id");
		}

		const message = await Message.findById(messageId);
		if (!message) return sendErrorResponse(res, 404, "Message not found");

		if (message.senderId.toString() !== loggedInUserId) {
			return sendErrorResponse(
				res,
				403,
				"Forbidden — you can only delete your own messages",
			);
		}

		// If the message has an image, delete it from Cloudinary first (best effort).
		if (message.image) {
			await destroyCloudinaryAsset(message.image);
		}

		const conversationId = message.conversationId.toString();
		const participants =
			(await Conversation.findById(conversationId))?.participants.map((p) =>
				p.toString(),
			) || [];

		await Message.findByIdAndDelete(messageId);

		// Reconcile unread counts for ALL participants in the conversation
		if (participants.length > 0) {
			const counts = await Promise.all(
				participants.map(async (pId) => ({
					pId,
					count: await reconcileUnreadCount(conversationId, pId),
				})),
			);
			for (const { pId, count } of counts) {
				emitToUser(pId, "unreadUpdate", { conversationId, count });
			}
		}

		emitToUsers(participants, "messageDeleted", {
			messageId,
			conversationId,
		});

		sendSuccessResponse(res, 200, "Message deleted successfully", null);
	} catch (error) {
		logger.error({ err: error }, "Error in deleteMessage");
		sendErrorResponse(res, 500, "Error deleting message");
	}
};

export const pinChat = async (req: AuthRequest, res: Response) => {
	try {
		const loggedInUserId = req.user?.id;
		const rawConversationId = req.params.id;
		const conversationId =
			typeof rawConversationId === "string"
				? rawConversationId
				: rawConversationId?.[0];

		if (!loggedInUserId) return sendErrorResponse(res, 401, "Unauthorized");
		if (!conversationId)
			return sendErrorResponse(res, 400, "Conversation id not provided");
		if (!isObjectIdString(conversationId)) {
			return sendErrorResponse(res, 400, "Invalid conversation id");
		}

		// A user may only pin conversations they participate in.
		const conversation = await Conversation.findById(conversationId).select(
			"participants",
		);
		if (!conversation)
			return sendErrorResponse(res, 404, "Conversation not found");
		if (
			!conversation.participants.some((p) => p.toString() === loggedInUserId)
		) {
			return sendErrorResponse(res, 403, "Forbidden — not a participant");
		}

		const user = await User.findById(loggedInUserId);
		if (!user) return sendErrorResponse(res, 404, "User not found");

		const conversationObjectId = new mongoose.Types.ObjectId(conversationId);
		const isPinned = user.pinnedChats.some(
			(id) => id.toString() === conversationId,
		);

		let updatedUser;
		if (isPinned) {
			updatedUser = await User.findByIdAndUpdate(
				loggedInUserId,
				{ $pull: { pinnedChats: conversationObjectId } },
				{ returnDocument: "after" },
			);
		} else {
			updatedUser = await User.findByIdAndUpdate(
				loggedInUserId,
				{ $addToSet: { pinnedChats: conversationObjectId } },
				{ returnDocument: "after" },
			);
		}

		emitToUser(loggedInUserId, "chatsChanged", {});

		sendSuccessResponse(res, 200, isPinned ? "Chat unpinned" : "Chat pinned", {
			pinnedChats: updatedUser?.pinnedChats || [],
			isPinned: !isPinned,
		});
	} catch (error) {
		logger.error({ err: error }, "Error in pinChat");
		sendErrorResponse(res, 500, "Error pinning chat");
	}
};
