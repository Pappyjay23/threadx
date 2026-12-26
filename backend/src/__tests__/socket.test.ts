import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";
import mongoose from "mongoose";
import request from "supertest";
import {
	io as createClient,
	type Socket as ClientSocket,
} from "socket.io-client";
import type { AddressInfo } from "node:net";
import app from "../app.js";
import {
	getOnlineUserIds,
	io,
	server,
} from "../config/socket.config.js";
import Conversation from "../models/conversation.model.js";
import { clearTestDb, connectTestDb, disconnectTestDb } from "../test/db.js";
import { createTestUser } from "../test/helpers.js";

let url = "";
const openSockets: ClientSocket[] = [];

const waitFor = async (predicate: () => boolean, timeoutMs = 4_000) => {
	const start = Date.now();
	while (!predicate()) {
		if (Date.now() - start > timeoutMs) {
			throw new Error("waitFor timed out");
		}
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
};

const connectSocket = (auth: Record<string, unknown>) =>
	new Promise<ClientSocket>((resolve, reject) => {
		const socket = createClient(url, {
			auth,
			transports: ["websocket"],
			reconnection: false,
			forceNew: true,
		});
		openSockets.push(socket);
		socket.once("connect", () => resolve(socket));
		socket.once("connect_error", (error) => reject(error));
	});

const waitForEvent = <T = unknown>(
	socket: ClientSocket,
	event: string,
	timeoutMs = 5_000,
) =>
	new Promise<T>((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new Error(`Timed out waiting for "${event}"`)),
			timeoutMs,
		);
		socket.once(event, (payload: T) => {
			clearTimeout(timer);
			resolve(payload);
		});
	});

const sleep = (ms: number) =>
	new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
	await connectTestDb();
	await new Promise<void>((resolve) => server.listen(0, resolve));
	const address = server.address() as AddressInfo;
	url = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
	for (const socket of openSockets.splice(0)) {
		socket.disconnect();
	}
	await waitFor(() => getOnlineUserIds().length === 0, 4_000);
});

afterAll(async () => {
	await new Promise<void>((resolve) => io.close(() => resolve()));
	await disconnectTestDb();
});

beforeEach(async () => {
	await clearTestDb();
});

describe("Socket.IO gateway", () => {
	it("rejects handshakes without a valid access token", async () => {
		const noToken = await connectSocket({}).catch((error: Error) => error);
		const badToken = await connectSocket({ token: "not-a-jwt" }).catch(
			(error: Error) => error,
		);

		expect(noToken).toBeInstanceOf(Error);
		expect((noToken as Error).message).toContain("No Token Provided");
		expect(badToken).toBeInstanceOf(Error);
		expect((badToken as Error).message).toContain("Authentication failed");
	});

	it("sends the current presence list to a socket joining while the user is already online", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const aliceId = alice.user._id.toString();

		// First socket brings Alice online and receives the broadcast list.
		await connectSocket({ token: alice.token });

		// A second tab connects before the online list is attached so it cannot
		// miss the direct getOnlineUsers emit from the server.
		const secondTab = createClient(url, {
			auth: { token: alice.token },
			transports: ["websocket"],
			reconnection: false,
			forceNew: true,
		});
		openSockets.push(secondTab);
		const initialPresence = waitForEvent<string[]>(
			secondTab,
			"getOnlineUsers",
		);
		await new Promise<void>((resolve, reject) => {
			secondTab.once("connect", () => resolve());
			secondTab.once("connect_error", (error) => reject(error));
		});

		const online = await initialPresence;
		expect(online).toContain(aliceId);
	});

	it("tracks presence, typing indicators and live message delivery", async () => {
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
		const aliceId = alice.user._id.toString();
		const bobId = bob.user._id.toString();

		// Alice connects first, then Bob — Alice receives the updated presence list.
		const aliceSocket = await connectSocket({ token: alice.token });
		const presenceAfterBob = waitForEvent<string[]>(
			aliceSocket,
			"getOnlineUsers",
		);
		const bobSocket = await connectSocket({ token: bob.token });

		const online = await presenceAfterBob;
		expect(online).toContain(aliceId);
		expect(online).toContain(bobId);

		// Create a direct conversation between them over HTTP.
		const sent = await request(app)
			.post(`/api/messages/${bobId}`)
			.set("Authorization", alice.auth)
			.send({ text: "Opening message" });
		const conversationId = sent.body.data.conversationId as string;

		// Typing start/stop broadcasts to the other participant only.
		const typingStart = waitForEvent<{
			conversationId: string;
			isTyping: boolean;
			senderId: string;
			senderName: string;
		}>(bobSocket, "typing:update");
		aliceSocket.emit("typing:start", { conversationId });
		expect(await typingStart).toMatchObject({
			conversationId,
			isTyping: true,
			senderId: aliceId,
			senderName: "Alice Anderson",
		});

		const typingStop = waitForEvent<{ isTyping: boolean }>(
			bobSocket,
			"typing:update",
		);
		aliceSocket.emit("typing:stop", { conversationId });
		expect((await typingStop).isTyping).toBe(false);

		// Sending a message over HTTP pushes newMessage to Bob's socket.
		const incoming = waitForEvent<{
			_id: string;
			text: string;
			conversationId: string;
			senderId: { firstName: string };
		}>(bobSocket, "newMessage");
		const second = await request(app)
			.post(`/api/messages/${bobId}`)
			.set("Authorization", alice.auth)
			.send({ conversationId, text: "Live hello" });
		expect(second.status).toBe(201);

		const message = await incoming;
		expect(message).toMatchObject({
			text: "Live hello",
			conversationId,
			senderId: { firstName: "Alice" },
		});

		// Editing a message broadcasts messageEdited to participants.
		const editedEvent = waitForEvent<{
			messageId: string;
			conversationId: string;
			text: string;
			editedAt: string;
		}>(bobSocket, "messageEdited");
		const edited = await request(app)
			.patch(`/api/messages/${message._id}`)
			.set("Authorization", alice.auth)
			.send({ text: "Live hello (edited)" });
		expect(edited.status).toBe(200);
		expect(await editedEvent).toMatchObject({
			messageId: message._id,
			conversationId,
			text: "Live hello (edited)",
		});

		// Disconnecting Alice updates Bob's presence list.
		const presenceAfterDisconnect = waitForEvent<string[]>(
			bobSocket,
			"getOnlineUsers",
		);
		aliceSocket.disconnect();
		const remaining = await presenceAfterDisconnect;
		expect(remaining).not.toContain(aliceId);
		expect(remaining).toContain(bobId);
	});

	it("does not reset the demo workspace when a demo user logs in while another demo socket is online", async () => {
		const demo = await createTestUser({
			email: "demo@threadx.app",
			password: "Password123",
			isDemo: true,
		});
		const ada = await createTestUser({
			email: "ada@threadx.app",
			isDemo: true,
		});

		// Ada keeps a demo socket online while Demo logs in.
		await connectSocket({ token: ada.token });
		const leftover = await Conversation.create({
			type: "direct",
			participants: [
				new mongoose.Types.ObjectId(demo.user._id.toString()),
				new mongoose.Types.ObjectId(ada.user._id.toString()),
			],
			hidden: {},
			lastReadAt: {},
			unreadCount: {},
		});

		const login = await request(app).post("/api/auth/login").send({
			email: "demo@threadx.app",
			password: "Password123",
		});
		expect(login.status).toBe(200);
		expect(await Conversation.findById(leftover._id)).not.toBeNull();
	});

	it("delivers to every socket of a multi-tab user and keeps presence until the last socket closes", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });
		const aliceId = alice.user._id.toString();
		const bobId = bob.user._id.toString();

		// Bob has two tabs; Alice has two tabs as well (for sender echo).
		const aliceTab1 = await connectSocket({ token: alice.token });
		const aliceTab2 = await connectSocket({ token: alice.token });
		const bobTab1 = await connectSocket({ token: bob.token });
		const bobTab2 = await connectSocket({ token: bob.token });

		expect(getOnlineUserIds()).toEqual(
			expect.arrayContaining([aliceId, bobId]),
		);

		const bobTab1Message = waitForEvent<{ text: string; tempId: string }>(
			bobTab1,
			"newMessage",
		);
		const bobTab2Message = waitForEvent<{ text: string; tempId: string }>(
			bobTab2,
			"newMessage",
		);
		const aliceTab2Echo = waitForEvent<{ text: string; tempId: string }>(
			aliceTab2,
			"newMessage",
		);
		const bobUnread = waitForEvent<{ count: number }>(
			bobTab2,
			"unreadUpdate",
		);

		const sent = await request(app)
			.post(`/api/messages/${bobId}`)
			.set("Authorization", alice.auth)
			.send({ text: "Hello from tab 1", clientId: "temp-42" });

		expect(sent.status).toBe(201);
		expect((await bobTab1Message).tempId).toBe("temp-42");
		expect((await bobTab2Message).text).toBe("Hello from tab 1");
		// The sender's other tab receives its own message echo to stay in sync.
		expect((await aliceTab2Echo).tempId).toBe("temp-42");
		expect((await bobUnread).count).toBe(1);

		// Closing one of Bob's tabs keeps him online.
		bobTab1.disconnect();
		await sleep(100);
		expect(getOnlineUserIds()).toContain(bobId);

		// Closing the second tab finally marks him offline.
		bobTab2.disconnect();
		await waitFor(() => !getOnlineUserIds().includes(bobId));
		expect(getOnlineUserIds()).toContain(aliceId);
		void aliceTab1;
	});

	it("ignores typing events from non-participants and throttles floods", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });
		const carol = await createTestUser({ email: "carol@example.com" });

		const sent = await request(app)
			.post(`/api/messages/${bob.user._id.toString()}`)
			.set("Authorization", alice.auth)
			.send({ text: "Private" });
		const conversationId = sent.body.data.conversationId as string;

		const bobSocket = await connectSocket({ token: bob.token });
		const carolSocket = await connectSocket({ token: carol.token });
		const aliceSocket = await connectSocket({ token: alice.token });

		const received: { isTyping: boolean; senderId: string }[] = [];
		bobSocket.on("typing:update", (payload) => received.push(payload));

		// Carol is not a participant: her typing events must be dropped.
		carolSocket.emit("typing:start", { conversationId });
		await sleep(200);
		expect(received).toHaveLength(0);

		// Rapid-fire events from Alice collapse to a single broadcast.
		aliceSocket.emit("typing:start", { conversationId });
		aliceSocket.emit("typing:start", { conversationId });
		aliceSocket.emit("typing:start", { conversationId });
		await sleep(200);
		expect(received).toHaveLength(1);
		expect(received[0]).toMatchObject({ isTyping: true });
	});

	it("emits unreadUpdate, messagesRead and messageDeleted around read/delete flows", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });

		const aliceSocket = await connectSocket({ token: alice.token });
		const bobSocket = await connectSocket({ token: bob.token });

		const sent = await request(app)
			.post(`/api/messages/${bob.user._id.toString()}`)
			.set("Authorization", alice.auth)
			.send({ text: "Track me" });
		const messageId = sent.body.data._id as string;
		const conversationId = sent.body.data.conversationId as string;

		// Bob marks the conversation read -> his own unread resets, Alice sees messagesRead.
		const bobUnreadUpdate = waitForEvent<{ count: number }>(
			bobSocket,
			"unreadUpdate",
		);
		const aliceReadReceipt = waitForEvent<{
			conversationId: string;
			userId: string;
		}>(aliceSocket, "messagesRead");
		await request(app)
			.post(`/api/messages/${conversationId}/read`)
			.set("Authorization", bob.auth);
		expect((await bobUnreadUpdate).count).toBe(0);
		expect(await aliceReadReceipt).toMatchObject({
			conversationId,
			userId: bob.user._id.toString(),
		});

		// Alice deletes the message -> both sides are told.
		const bobDeleted = waitForEvent<{ messageId: string }>(
			bobSocket,
			"messageDeleted",
		);
		const aliceDeleted = waitForEvent<{ messageId: string }>(
			aliceSocket,
			"messageDeleted",
		);
		await request(app)
			.delete(`/api/messages/${messageId}`)
			.set("Authorization", alice.auth);
		expect((await bobDeleted).messageId).toBe(messageId);
		expect((await aliceDeleted).messageId).toBe(messageId);
	});

	it("notifies group participants when the chat list changes", async () => {
		const alice = await createTestUser({ email: "alice@example.com" });
		const bob = await createTestUser({ email: "bob@example.com" });

		const aliceSocket = await connectSocket({ token: alice.token });
		const bobSocket = await connectSocket({ token: bob.token });

		const bobChanged = waitForEvent<Record<string, never>>(
			bobSocket,
			"chatsChanged",
		);
		const created = await request(app)
			.post("/api/messages/groups")
			.set("Authorization", alice.auth)
			.send({
				name: "Launch",
				participants: [bob.user._id.toString()],
			});
		expect(created.status).toBe(201);
		await expect(bobChanged).resolves.toEqual({});
		void aliceSocket;
	});
});
