import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../app.js";
import Conversation from "../models/conversation.model.js";
import Message from "../models/message.model.js";
import { clearTestDb, connectTestDb, disconnectTestDb } from "../test/db.js";
import { createTestUser, type TestUser } from "../test/helpers.js";

const createGroup = (
	admin: TestUser,
	participants: TestUser[],
	name = "Engineering",
) =>
	request(app)
		.post("/api/messages/groups")
		.set("Authorization", admin.auth)
		.send({ name, participants: participants.map((p) => p.user._id.toString()) });

beforeAll(async () => {
	await connectTestDb();
});

afterAll(async () => {
	await disconnectTestDb();
});

beforeEach(async () => {
	await clearTestDb();
});

describe("group chats", () => {
	it("creates a group with the creator as admin and lists it with members", async () => {
		const alice = await createTestUser({ firstName: "Alice", email: "alice@example.com" });
		const bob = await createTestUser({ firstName: "Bob", email: "bob@example.com" });
		const carol = await createTestUser({ firstName: "Carol", email: "carol@example.com" });

		const created = await createGroup(alice, [bob, carol]);
		expect(created.status).toBe(201);
		expect(created.body.data).toMatchObject({
			type: "group",
			name: "Engineering",
			admin: alice.user._id.toString(),
		});
		expect(created.body.data.participants).toHaveLength(3);

		const groupId = created.body.data._id as string;
		const chats = await request(app)
			.get("/api/messages/chats")
			.set("Authorization", alice.auth);
		const groupChat = chats.body.data.find((chat: { id: string }) => chat.id === groupId);
		expect(groupChat).toMatchObject({ type: "group", name: "Engineering", admin: alice.user._id.toString() });
		expect(groupChat.members).toHaveLength(3);

		const invalid = await request(app)
			.post("/api/messages/groups")
			.set("Authorization", alice.auth)
			.send({ name: "", participants: [] });
		expect(invalid.status).toBe(400);
	});

	it("restricts update members, removal, leaving and deletion to the right roles", async () => {
		const alice = await createTestUser({ firstName: "Alice", email: "alice@example.com" });
		const bob = await createTestUser({ firstName: "Bob", email: "bob@example.com" });
		const carol = await createTestUser({ firstName: "Carol", email: "carol@example.com" });
		const dave = await createTestUser({ firstName: "Dave", email: "dave@example.com" });

		const created = await createGroup(alice, [bob, carol]);
		const groupId = created.body.data._id as string;

		// Only the admin can update the group.
		const forbiddenUpdate = await request(app)
			.patch(`/api/messages/groups/${groupId}`)
			.set("Authorization", bob.auth)
			.send({ name: "Hijacked" });
		expect(forbiddenUpdate.status).toBe(403);

		const update = await request(app)
			.patch(`/api/messages/groups/${groupId}`)
			.set("Authorization", alice.auth)
			.send({ name: "Platform" });
		expect(update.status).toBe(200);
		expect(update.body.data.name).toBe("Platform");

		// Only the admin can add members.
		const forbiddenAdd = await request(app)
			.post(`/api/messages/groups/${groupId}/members`)
			.set("Authorization", bob.auth)
			.send({ participants: [dave.user._id.toString()] });
		expect(forbiddenAdd.status).toBe(403);

		const add = await request(app)
			.post(`/api/messages/groups/${groupId}/members`)
			.set("Authorization", alice.auth)
			.send({ participants: [dave.user._id.toString()] });
		expect(add.status).toBe(200);
		expect(add.body.data.participants).toHaveLength(4);

		// Admin cannot remove themselves; can remove others.
		const removeAdmin = await request(app)
			.post(`/api/messages/groups/${groupId}/remove`)
			.set("Authorization", alice.auth)
			.send({ userId: alice.user._id.toString() });
		expect(removeAdmin.status).toBe(400);

		const removeCarol = await request(app)
			.post(`/api/messages/groups/${groupId}/remove`)
			.set("Authorization", alice.auth)
			.send({ userId: carol.user._id.toString() });
		expect(removeCarol.status).toBe(200);
		expect(removeCarol.body.data.participants).toHaveLength(3);

		// Admin cannot leave; a member can.
		const adminLeave = await request(app)
			.post(`/api/messages/groups/${groupId}/leave`)
			.set("Authorization", alice.auth);
		expect(adminLeave.status).toBe(400);

		const bobLeave = await request(app)
			.post(`/api/messages/groups/${groupId}/leave`)
			.set("Authorization", bob.auth);
		expect(bobLeave.status).toBe(200);

		// Only the admin can delete the group.
		const forbiddenDelete = await request(app)
			.delete(`/api/messages/groups/${groupId}`)
			.set("Authorization", dave.auth);
		expect(forbiddenDelete.status).toBe(403);

		const deleteRes = await request(app)
			.delete(`/api/messages/groups/${groupId}`)
			.set("Authorization", alice.auth);
		expect(deleteRes.status).toBe(200);

		expect(await Conversation.findById(groupId)).toBeNull();
	});

	it("broadcasts group messages to all other participants' unread counts and purges them on delete", async () => {
		const alice = await createTestUser({ firstName: "Alice", email: "alice@example.com" });
		const bob = await createTestUser({ firstName: "Bob", email: "bob@example.com" });
		const carol = await createTestUser({ firstName: "Carol", email: "carol@example.com" });

		const created = await createGroup(alice, [bob, carol], "Launch");
		const groupId = created.body.data._id as string;

		const sent = await request(app)
			.post(`/api/messages/${groupId}`)
			.set("Authorization", alice.auth)
			.send({ conversationId: groupId, text: "Hello team" });

		expect(sent.status).toBe(201);
		expect(sent.body.data.conversationId).toBe(groupId);
		expect(sent.body.data.receiverId ?? null).toBeNull();

		const bobChats = await request(app)
			.get("/api/messages/chats")
			.set("Authorization", bob.auth);
		expect(bobChats.body.data[0].unread).toBe(1);

		const carolHistory = await request(app)
			.get(`/api/messages/conversations/${groupId}`)
			.set("Authorization", carol.auth);
		expect(carolHistory.status).toBe(200);
		expect(carolHistory.body.data.messages).toHaveLength(1);

		const deleteRes = await request(app)
			.delete(`/api/messages/groups/${groupId}`)
			.set("Authorization", alice.auth);
		expect(deleteRes.status).toBe(200);
		expect(await Message.countDocuments({ conversationId: groupId })).toBe(0);
		expect(await Conversation.findById(groupId)).toBeNull();
	});
});
