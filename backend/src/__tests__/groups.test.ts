import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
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

	it("does not count historical group messages as unread for newly added members after a delete", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });
		const carol = await createTestUser({ email: "carol@example.com" });

		const created = await createGroup(alice, [bob], "History");
		const groupId = created.body.data._id as string;

		const send = (text: string) =>
			request(app)
				.post(`/api/messages/${groupId}`)
				.set("Authorization", alice.auth)
				.send({ conversationId: groupId, text });

		expect((await send("Old message before Carol joined")).status).toBe(201);
		const add = await request(app)
			.post(`/api/messages/groups/${groupId}/members`)
			.set("Authorization", alice.auth)
			.send({ participants: [carol.user._id.toString()] });
		expect(add.status).toBe(200);

		const newest = await send("Message after Carol joined");
		expect(newest.status).toBe(201);

		const carolBefore = await request(app)
			.get("/api/messages/chats")
			.set("Authorization", carol.auth);
		expect(carolBefore.body.data[0].unread).toBe(1);

		const deleted = await request(app)
			.delete(`/api/messages/${newest.body.data._id as string}`)
			.set("Authorization", alice.auth);
		expect(deleted.status).toBe(200);

		const carolAfter = await request(app)
			.get("/api/messages/chats")
			.set("Authorization", carol.auth);
		expect(carolAfter.body.data[0].unread).toBe(0);
		const conversation = await Conversation.findById(groupId);
		expect(conversation?.lastReadAt?.get(carol.user._id.toString())).toBeTruthy();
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

describe("group validation and demo guardrails", () => {
	it("rejects malformed payloads and unknown participants with 400 instead of 500", async () => {
		const alice = await createTestUser({
			firstName: "Alice",
			email: "alice@example.com",
		});
		const bob = await createTestUser({
			firstName: "Bob",
			email: "bob@example.com",
		});

		const badId = await request(app)
			.post("/api/messages/groups")
			.set("Authorization", alice.auth)
			.send({ name: "Team", participants: ["not-an-id"] });
		expect(badId.status).toBe(400);

		const unknownUser = await request(app)
			.post("/api/messages/groups")
			.set("Authorization", alice.auth)
			.send({
				name: "Team",
				participants: [new mongoose.Types.ObjectId().toString()],
			});
		expect(unknownUser.status).toBe(400);

		const longName = await request(app)
			.post("/api/messages/groups")
			.set("Authorization", alice.auth)
			.send({
				name: "x".repeat(101),
				participants: [bob.user._id.toString()],
			});
		expect(longName.status).toBe(400);

		const badAvatar = await request(app)
			.post("/api/messages/groups")
			.set("Authorization", alice.auth)
			.send({
				name: "Team",
				participants: [bob.user._id.toString()],
				groupAvatar: "https://evil.example/avatar.png",
			});
		expect(badAvatar.status).toBe(400);

		const validAvatar = await request(app)
			.post("/api/messages/groups")
			.set("Authorization", alice.auth)
			.send({
				name: "Team",
				participants: [bob.user._id.toString()],
				groupAvatar:
					"https://res.cloudinary.com/test-cloud/image/upload/v1/threadx/group-avatars/team.png",
			});
		expect(validAvatar.status).toBe(201);
		const groupId = validAvatar.body.data._id as string;

		const badUpdate = await request(app)
			.patch("/api/messages/groups/not-an-id")
			.set("Authorization", alice.auth)
			.send({ name: "X" });
		expect(badUpdate.status).toBe(400);

		const badAdd = await request(app)
			.post(`/api/messages/groups/${groupId}/members`)
			.set("Authorization", alice.auth)
			.send({ participants: ["nope"] });
		expect(badAdd.status).toBe(400);

		const badRemove = await request(app)
			.post(`/api/messages/groups/${groupId}/remove`)
			.set("Authorization", alice.auth)
			.send({ userId: "nope" });
		expect(badRemove.status).toBe(400);
	});

	it("never mixes demo accounts and real accounts inside a group", async () => {
		const demoAdmin = await createTestUser({
			firstName: "Demo",
			email: "demo@threadx.app",
			isDemo: true,
		});
		const demoMember = await createTestUser({
			firstName: "Ada",
			email: "ada@threadx.app",
			isDemo: true,
		});
		const realUser = await createTestUser({
			firstName: "Real",
			email: "real@example.com",
		});

		const demoWithReal = await createGroup(demoAdmin, [realUser], "Mixed");
		expect(demoWithReal.status).toBe(403);

		const realWithDemo = await createGroup(realUser, [demoAdmin], "Mixed");
		expect(realWithDemo.status).toBe(403);

		const demoGroup = await createGroup(demoAdmin, [demoMember], "Demo Team");
		expect(demoGroup.status).toBe(201);
		const groupId = demoGroup.body.data._id as string;

		const addReal = await request(app)
			.post(`/api/messages/groups/${groupId}/members`)
			.set("Authorization", demoAdmin.auth)
			.send({ participants: [realUser.user._id.toString()] });
		expect(addReal.status).toBe(403);
	});
});
