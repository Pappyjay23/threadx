import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { io as createClient, type Socket as ClientSocket } from "socket.io-client";
import type { AddressInfo } from "node:net";
import app from "../app.js";
import { io, server } from "../config/socket.config.js";
import { clearTestDb, connectTestDb, disconnectTestDb } from "../test/db.js";
import { createTestUser } from "../test/helpers.js";

let url = "";
const openSockets: ClientSocket[] = [];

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

beforeAll(async () => {
	await connectTestDb();
	await new Promise<void>((resolve) => server.listen(0, resolve));
	const address = server.address() as AddressInfo;
	url = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
	for (const socket of openSockets.splice(0)) {
		socket.disconnect();
	}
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
});
