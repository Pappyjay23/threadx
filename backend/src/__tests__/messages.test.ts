import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import app from "../app.js";
import Conversation from "../models/conversation.model.js";
import Message from "../models/message.model.js";
import User from "../models/user.model.js";
import { clearTestDb, connectTestDb, disconnectTestDb } from "../test/db.js";
import { createTestUser, type TestUser } from "../test/helpers.js";

const sendMessage = (
	from: TestUser,
	toId: string,
	body: Record<string, unknown>,
) =>
	request(app)
		.post(`/api/messages/${toId}`)
		.set("Authorization", from.auth)
		.send(body);

const getChats = (user: TestUser) =>
	request(app).get("/api/messages/chats").set("Authorization", user.auth);

beforeAll(async () => {
	await connectTestDb();
});

afterAll(async () => {
	await disconnectTestDb();
});

beforeEach(async () => {
	await clearTestDb();
});

describe("direct messaging", () => {
	it("creates a conversation on first message and tracks previews, unread counts and access", async () => {
		const alice = await createTestUser({
			firstName: "Alice",
			lastName: "Anderson",
			email: "alice@example.com",
		});
		const bob = await createTestUser({
			firstName: "Bob",
			lastName: "Baker",
			email: "bob@example.com",
		});
		const carol = await createTestUser({
			firstName: "Carol",
			email: "carol@example.com",
		});

		const sendRes = await sendMessage(alice, bob.user._id.toString(), {
			text: "Hello Bob",
		});

		expect(sendRes.status).toBe(201);
		expect(sendRes.body.data.text).toBe("Hello Bob");
		expect(sendRes.body.data.senderId.firstName).toBe("Alice");
		const conversationId = sendRes.body.data.conversationId as string;
		expect(conversationId).toMatch(/^[a-f0-9]{24}$/);

		const bobChats = await getChats(bob);
		expect(bobChats.status).toBe(200);
		expect(bobChats.body.data).toHaveLength(1);
		expect(bobChats.body.data[0]).toMatchObject({
			id: conversationId,
			partnerId: alice.user._id.toString(),
			type: "direct",
			name: "Alice Anderson",
			unread: 1,
			message: "Hello Bob",
			isPinned: false,
		});

		const aliceChats = await getChats(alice);
		expect(aliceChats.body.data[0].unread).toBe(0);

		const history = await request(app)
			.get(`/api/messages/conversations/${conversationId}`)
			.set("Authorization", bob.auth);
		expect(history.status).toBe(200);
		expect(history.body.data.messages).toHaveLength(1);
		expect(history.body.data.messages[0].text).toBe("Hello Bob");
		expect(history.body.data.hasMore).toBe(false);
		expect(history.body.data.lastReadAt).toBeNull();

		// Legacy lookup by user id resolves the same conversation.
		const byUser = await request(app)
			.get(`/api/messages/${alice.user._id.toString()}`)
			.set("Authorization", bob.auth);
		expect(byUser.status).toBe(200);
		expect(byUser.body.data.messages).toHaveLength(1);

		// Only participants may read a conversation.
		const outsider = await request(app)
			.get(`/api/messages/conversations/${conversationId}`)
			.set("Authorization", carol.auth);
		expect(outsider.status).toBe(403);
	});

	it("rejects invalid targets and non-participant sends", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });
		const carol = await createTestUser({ email: "carol@example.com" });

		const toSelf = await sendMessage(alice, alice.user._id.toString(), {
			text: "hi me",
		});
		expect(toSelf.status).toBe(400);

		const toNobody = await sendMessage(
			alice,
			new mongoose.Types.ObjectId().toString(),
			{ text: "hello?" },
		);
		expect(toNobody.status).toBe(404);

		const empty = await sendMessage(alice, bob.user._id.toString(), {});
		expect(empty.status).toBe(400);

		const created = await sendMessage(alice, bob.user._id.toString(), {
			text: "private",
		});
		const conversationId = created.body.data.conversationId as string;

		const intruder = await sendMessage(carol, alice.user._id.toString(), {
			conversationId,
			text: "let me in",
		});
		expect(intruder.status).toBe(403);
	});

	it("marks a conversation as read for the current user", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });
		const sent = await sendMessage(alice, bob.user._id.toString(), {
			text: "Unread message",
		});
		const conversationId = sent.body.data.conversationId as string;

		expect((await getChats(bob)).body.data[0].unread).toBe(1);

		const read = await request(app)
			.post(`/api/messages/${conversationId}/read`)
			.set("Authorization", bob.auth);
		expect(read.status).toBe(200);

		expect((await getChats(bob)).body.data[0].unread).toBe(0);
		const conversation = await Conversation.findById(conversationId);
		expect(conversation?.lastReadAt.get(bob.user._id.toString())).toBeInstanceOf(
			Date,
		);
	});

	it("pins a chat to the top of the list and unpins it again", async () => {
		const alice = await createTestUser({
			firstName: "Alice",
			lastName: "",
			email: "alice@example.com",
		});
		const bob = await createTestUser({
			firstName: "Bob",
			lastName: "",
			email: "bob@example.com",
		});
		const carol = await createTestUser({
			firstName: "Carol",
			lastName: "",
			email: "carol@example.com",
		});

		// Older conversation between Alice and Bob.
		const older = await sendMessage(alice, bob.user._id.toString(), {
			text: "older",
		});
		const olderConversationId = older.body.data.conversationId as string;

		// Newer conversation involving Bob.
		await sendMessage(carol, bob.user._id.toString(), { text: "newer" });

		const beforePin = await getChats(bob);
		expect(beforePin.body.data[0].name).toBe("Carol");

		const pin = await request(app)
			.patch(`/api/messages/${olderConversationId}/pin`)
			.set("Authorization", bob.auth);
		expect(pin.status).toBe(200);
		expect(pin.body.data.isPinned).toBe(true);

		const afterPin = await getChats(bob);
		expect(afterPin.body.data[0]).toMatchObject({
			id: olderConversationId,
			isPinned: true,
		});

		const persisted = await User.findById(bob.user._id);
		expect(
			persisted?.pinnedChats.map((id) => id.toString()),
		).toContain(olderConversationId);

		const unpin = await request(app)
			.patch(`/api/messages/${olderConversationId}/pin`)
			.set("Authorization", bob.auth);
		expect(unpin.status).toBe(200);
		expect(unpin.body.data.isPinned).toBe(false);
		expect((await getChats(bob)).body.data[0].isPinned).toBe(false);
	});

	it("cursor-paginates message history oldest-to-newest", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });
		const first = await sendMessage(alice, bob.user._id.toString(), {
			text: "initial",
		});
		const conversationId = first.body.data.conversationId as string;

		await Message.insertMany(
			Array.from({ length: 35 }, (_, index) => ({
				senderId: alice.user._id,
				receiverId: bob.user._id,
				conversationId,
				text: `bulk-${index + 1}`,
			})),
		);

		const pageOne = await request(app)
			.get(`/api/messages/conversations/${conversationId}`)
			.set("Authorization", bob.auth);

		expect(pageOne.status).toBe(200);
		expect(pageOne.body.data.messages).toHaveLength(30);
		expect(pageOne.body.data.hasMore).toBe(true);
		expect(pageOne.body.data.messages[0].text).toBe("bulk-6");
		expect(pageOne.body.data.messages[29].text).toBe("bulk-35");

		const cursor = pageOne.body.data.messages[0]._id as string;
		const pageTwo = await request(app)
			.get(`/api/messages/conversations/${conversationId}?cursor=${cursor}`)
			.set("Authorization", bob.auth);

		expect(pageTwo.status).toBe(200);
		expect(pageTwo.body.data.hasMore).toBe(false);
		expect(pageTwo.body.data.messages).toHaveLength(6);
		expect(pageTwo.body.data.messages[0].text).toBe("initial");
		expect(pageTwo.body.data.messages[5].text).toBe("bulk-5");
	});

	it("lets only the sender delete a message and reconciles unread counts", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });

		await sendMessage(alice, bob.user._id.toString(), { text: "one" });
		const second = await sendMessage(alice, bob.user._id.toString(), {
			text: "two",
		});
		const secondId = second.body.data._id as string;

		expect((await getChats(bob)).body.data[0].unread).toBe(2);

		const forbidden = await request(app)
			.delete(`/api/messages/${secondId}`)
			.set("Authorization", bob.auth);
		expect(forbidden.status).toBe(403);

		const deleted = await request(app)
			.delete(`/api/messages/${secondId}`)
			.set("Authorization", alice.auth);
		expect(deleted.status).toBe(200);

		expect(await Message.countDocuments()).toBe(1);
		expect((await getChats(bob)).body.data[0].unread).toBe(1);
		// The sender's own unread count is unaffected by their own messages.
		expect((await getChats(alice)).body.data[0].unread).toBe(0);

		// Bob reads the remaining message; deleting it afterwards leaves both at 0.
		const conversationId = second.body.data.conversationId as string;
		const read = await request(app)
			.post(`/api/messages/${conversationId}/read`)
			.set("Authorization", bob.auth);
		expect(read.status).toBe(200);
		expect((await getChats(bob)).body.data[0].unread).toBe(0);

		const remaining = await Message.findOne();
		const deleteRead = await request(app)
			.delete(`/api/messages/${remaining!._id.toString()}`)
			.set("Authorization", alice.auth);
		expect(deleteRead.status).toBe(200);
		expect((await getChats(bob)).body.data[0].unread).toBe(0);
		expect((await getChats(alice)).body.data[0].unread).toBe(0);

		const unknown = await request(app)
			.delete(`/api/messages/${new mongoose.Types.ObjectId().toString()}`)
			.set("Authorization", alice.auth);
		expect(unknown.status).toBe(404);
	});

	it("soft-deletes a direct chat per user and resurrects it on a new message", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });

		const first = await sendMessage(alice, bob.user._id.toString(), {
			text: "first",
		});
		const conversationId = first.body.data.conversationId as string;

		const hide = await request(app)
			.delete(`/api/messages/chats/${conversationId}`)
			.set("Authorization", bob.auth);
		expect(hide.status).toBe(200);

		expect((await getChats(bob)).body.data).toHaveLength(0);
		expect((await getChats(alice)).body.data).toHaveLength(1);

		const conversation = await Conversation.findById(conversationId);
		expect(conversation?.hidden.get(bob.user._id.toString())).toBe(true);

		await sendMessage(alice, bob.user._id.toString(), { text: "second" });

		const restored = await getChats(bob);
		expect(restored.body.data).toHaveLength(1);
		expect(restored.body.data[0]).toMatchObject({
			id: conversationId,
			message: "second",
			unread: 1,
		});
	});
});

describe("contacts and demo guardrails", () => {
	it("lists other users with search and pagination metadata", async () => {
		const alice = await createTestUser({
			firstName: "Alice",
			email: "alice@example.com",
		});
		await createTestUser({ firstName: "Bob", email: "bob@example.com" });
		await createTestUser({ firstName: "Carol", email: "carol@example.com" });

		const all = await request(app)
			.get("/api/messages/contacts")
			.set("Authorization", alice.auth);
		expect(all.status).toBe(200);
		expect(all.body.data.contacts).toHaveLength(2);
		expect(
			all.body.data.contacts.some(
				(contact: { email: string }) => contact.email === "alice@example.com",
			),
		).toBe(false);
		expect(all.body.data.pagination).toMatchObject({
			page: 1,
			total: 2,
			hasMore: false,
		});

		const search = await request(app)
			.get("/api/messages/contacts?search=bob")
			.set("Authorization", alice.auth);
		expect(search.body.data.contacts).toHaveLength(1);
		expect(search.body.data.contacts[0].firstName ?? search.body.data.contacts[0].name).toContain(
			"Bob",
		);
	});

	it("keeps demo accounts and real accounts isolated from each other", async () => {
		const demoOne = await createTestUser({
			firstName: "Demo",
			email: "demo-one@threadx.app",
			isDemo: true,
		});
		const demoTwo = await createTestUser({
			firstName: "Ada",
			email: "ada@threadx.app",
			isDemo: true,
		});
		const real = await createTestUser({
			firstName: "Real",
			email: "real@example.com",
		});

		const demoContacts = await request(app)
			.get("/api/messages/contacts")
			.set("Authorization", demoOne.auth);
		expect(demoContacts.body.data.contacts).toHaveLength(1);
		expect(demoContacts.body.data.contacts[0].email).toBe("ada@threadx.app");

		const realContacts = await request(app)
			.get("/api/messages/contacts")
			.set("Authorization", real.auth);
		expect(realContacts.body.data.contacts).toHaveLength(0);

		const demoToReal = await sendMessage(demoOne, real.user._id.toString(), {
			text: "hi real",
		});
		const realToDemo = await sendMessage(real, demoOne.user._id.toString(), {
			text: "hi demo",
		});
		expect(demoToReal.status).toBe(403);
		expect(realToDemo.status).toBe(403);

		const demoToDemo = await sendMessage(
			demoOne,
			demoTwo.user._id.toString(),
			{ text: "hi ada" },
		);
		expect(demoToDemo.status).toBe(201);
	});
});

describe("authorization and input validation hardening", () => {
	it("forbids non-participants from marking a conversation read or pinning it", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });
		const carol = await createTestUser({ email: "carol@example.com" });

		const sent = await sendMessage(alice, bob.user._id.toString(), {
			text: "Private message",
		});
		const conversationId = sent.body.data.conversationId as string;

		const readByOutsider = await request(app)
			.post(`/api/messages/${conversationId}/read`)
			.set("Authorization", carol.auth);
		expect(readByOutsider.status).toBe(403);

		const pinByOutsider = await request(app)
			.patch(`/api/messages/${conversationId}/pin`)
			.set("Authorization", carol.auth);
		expect(pinByOutsider.status).toBe(403);

		// Nothing changed for the real participants.
		const conversation = await Conversation.findById(conversationId);
		expect(
			conversation?.unreadCount.get(bob.user._id.toString()),
		).toBe(1);
		const carolDoc = await User.findById(carol.user._id);
		expect(carolDoc?.pinnedChats).toHaveLength(0);
	});

	it("returns 400 for malformed ids and 404 for unknown conversations", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });

		const badRead = await request(app)
			.post("/api/messages/not-an-object-id/read")
			.set("Authorization", alice.auth);
		const badPin = await request(app)
			.patch("/api/messages/not-an-object-id/pin")
			.set("Authorization", alice.auth);
		const badHistory = await request(app)
			.get("/api/messages/conversations/not-an-object-id")
			.set("Authorization", alice.auth);
		const badByUser = await request(app)
			.get("/api/messages/not-an-object-id")
			.set("Authorization", alice.auth);
		const badDelete = await request(app)
			.delete("/api/messages/not-an-object-id")
			.set("Authorization", alice.auth);

		expect(badRead.status).toBe(400);
		expect(badPin.status).toBe(400);
		expect(badHistory.status).toBe(400);
		expect(badByUser.status).toBe(400);
		expect(badDelete.status).toBe(400);

		const unknownId = new mongoose.Types.ObjectId().toString();
		const unknownRead = await request(app)
			.post(`/api/messages/${unknownId}/read`)
			.set("Authorization", alice.auth);
		const unknownPin = await request(app)
			.patch(`/api/messages/${unknownId}/pin`)
			.set("Authorization", alice.auth);

		expect(unknownRead.status).toBe(404);
		expect(unknownPin.status).toBe(404);
	});

	it("rejects oversized text, foreign image URLs and cross-conversation replies", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });
		const carol = await createTestUser({ email: "carol@example.com" });

		const tooLong = await sendMessage(alice, bob.user._id.toString(), {
			text: "x".repeat(2001),
		});
		expect(tooLong.status).toBe(400);

		const foreignImage = await sendMessage(alice, bob.user._id.toString(), {
			text: "look at this",
			image: "https://evil.example/tracking-pixel.png",
		});
		expect(foreignImage.status).toBe(400);
		expect(await Message.countDocuments({ image: { $ne: "" } })).toBe(0);

		// A genuinely hosted Cloudinary asset from the right folder is accepted.
		const validImage = await sendMessage(alice, bob.user._id.toString(), {
			text: "our upload",
			image:
				"https://res.cloudinary.com/test-cloud/image/upload/v1700000000/threadx/messages/pic.png",
		});
		expect(validImage.status).toBe(201);

		// Replies must point at a message in the same conversation.
		const aliceBobMessageId = validImage.body.data._id as string;
		const carolToBob = await sendMessage(carol, bob.user._id.toString(), {
			text: "Another thread",
		});
		const carolConversationId = carolToBob.body.data.conversationId as string;

		const crossReply = await sendMessage(carol, bob.user._id.toString(), {
			conversationId: carolConversationId,
			text: "wrong reply",
			replyTo: aliceBobMessageId,
		});
		expect(crossReply.status).toBe(400);
		expect(crossReply.body.message).toBe("Invalid reply target");

		const validReply = await sendMessage(carol, bob.user._id.toString(), {
			conversationId: carolConversationId,
			text: "Replying properly",
			replyTo: carolToBob.body.data._id as string,
		});
		expect(validReply.status).toBe(201);
		expect(validReply.body.data.replyTo.text).toBe("Another thread");
	});

	it("lets the sender edit text/captions and rejects invalid edits", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });
		const bobId = bob.user._id.toString();

		const sent = await sendMessage(alice, bobId, { text: "Original text" });
		const messageId = sent.body.data._id as string;

		const edit = await request(app)
			.patch(`/api/messages/${messageId}`)
			.set("Authorization", alice.auth)
			.send({ text: "  Updated text  " });
		expect(edit.status).toBe(200);
		expect(edit.body.data.text).toBe("Updated text");
		expect(edit.body.data.editedAt).toBeTruthy();

		const stored = await Message.findById(messageId);
		expect(stored?.text).toBe("Updated text");
		expect(stored?.editedAt).toBeInstanceOf(Date);

		const forbidden = await request(app)
			.patch(`/api/messages/${messageId}`)
			.set("Authorization", bob.auth)
			.send({ text: "Hijacked" });
		expect(forbidden.status).toBe(403);

		const empty = await request(app)
			.patch(`/api/messages/${messageId}`)
			.set("Authorization", alice.auth)
			.send({ text: "   " });
		expect(empty.status).toBe(400);

		const tooLong = await request(app)
			.patch(`/api/messages/${messageId}`)
			.set("Authorization", alice.auth)
			.send({ text: "x".repeat(2001) });
		expect(tooLong.status).toBe(400);

		const imageOnly = await sendMessage(alice, bobId, {
			image:
				"https://res.cloudinary.com/test-cloud/image/upload/v1700000000/threadx/messages/pic.png",
		});
		const imageEdit = await request(app)
			.patch(`/api/messages/${imageOnly.body.data._id as string}`)
			.set("Authorization", alice.auth)
			.send({ text: "Adding a caption is not supported yet" });
		expect(imageEdit.status).toBe(400);

		const invalidId = await request(app)
			.patch("/api/messages/not-an-object-id")
			.set("Authorization", alice.auth)
			.send({ text: "Nope" });
		expect(invalidId.status).toBe(400);

		const unknownId = new mongoose.Types.ObjectId().toString();
		const unknown = await request(app)
			.patch(`/api/messages/${unknownId}`)
			.set("Authorization", alice.auth)
			.send({ text: "Nope" });
		expect(unknown.status).toBe(404);
	});

	it("lets a contact-start read call use the partner user id", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });
		const aliceId = alice.user._id.toString();

		await sendMessage(alice, bob.user._id.toString(), { text: "Unread hello" });
		const before = await getChats(bob);
		expect(before.body.data[0].unread).toBe(1);

		const readByPartnerId = await request(app)
			.post(`/api/messages/${aliceId}/read`)
			.set("Authorization", bob.auth);
		expect(readByPartnerId.status).toBe(200);

		const after = await getChats(bob);
		expect(after.body.data[0].unread).toBe(0);
	});

	it("treats regex metacharacters in contact search literally", async () => {
		const alice = await createTestUser({
			firstName: "Alice",
			email: "alice@example.com",
		});
		await createTestUser({ firstName: "Bob", email: "bob@example.com" });

		const injection = await request(app)
			.get("/api/messages/contacts?search=.*")
			.set("Authorization", alice.auth);

		expect(injection.status).toBe(200);
		expect(injection.body.data.contacts).toHaveLength(0);
	});
});
