import cors from "cors";
import express from "express";
import http from "http";
import { Server } from "socket.io";
import {
	socketAuthMiddleware,
	type AuthenticatedSocket,
} from "../middlewares/socket.auth.middleware.js";
import { ENV } from "./env.config.js";
import { logger } from "./logger.config.js";
import Conversation from "../models/conversation.model.js";

const app = express();
const server = http.createServer(app);

const devOrigins = ["http://localhost:5173", "http://localhost:5001"];

// In development, accept any loopback origin: Vite auto-increments ports
// (5173 -> 5174 -> 5175 ...) when another dev server is already running.
const devLoopbackOrigin =
	/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

const prodOrigins = [ENV.CLIENT_URL, ENV.SERVER_URL].filter(
	Boolean,
) as string[];

const isProduction = ENV.NODE_ENV === "production";

if (isProduction && prodOrigins.length === 0) {
	logger.warn(
		"No CORS origins configured for production. Set CLIENT_URL or SERVER_URL.",
	);
}

export const allowedOrigins = isProduction ? prodOrigins : devOrigins;

export const isAllowedOrigin = (origin?: string): boolean => {
	if (!origin) return true;
	if (isProduction) return prodOrigins.includes(origin);
	return devOrigins.includes(origin) || devLoopbackOrigin.test(origin);
};

export const corsOptions = {
	origin: (
		origin: string | undefined,
		callback: (err: Error | null, allow?: boolean) => void,
	) => {
		if (isAllowedOrigin(origin)) {
			callback(null, true);
		} else {
			callback(new Error("Not allowed by CORS"));
		}
	},
	credentials: true,
};

app.use(cors(corsOptions));

const io = new Server(server, {
	cors: corsOptions,
	transports: ["websocket", "polling"],
	pingTimeout: 60000,
	pingInterval: 25000,
});

// Apply authentication middleware to all socket connections
io.use((socket, next) => {
	socketAuthMiddleware(socket as any, next as any).catch(next);
});

/**
 * Multi-socket presence: a user may be connected from several tabs/devices.
 * Every socket joins a per-user room so events reach all of that user's
 * sockets, and presence is only cleared when the last socket disconnects.
 */
const userSockets = new Map<string, Set<string>>();
const userRoom = (userId: string) => `user:${userId}`;

export const getOnlineUserIds = (): string[] => Array.from(userSockets.keys());

const broadcastOnlineUsers = () => {
	io.emit("getOnlineUsers", getOnlineUserIds());
};

/** Emits an event to every active socket of the given user. */
export const emitToUser = (
	userId: string,
	event: string,
	payload: unknown,
): void => {
	io.to(userRoom(userId)).emit(event, payload);
};

/** Emits an event to every active socket of each user (deduplicated). */
export const emitToUsers = (
	userIds: string[],
	event: string,
	payload: unknown,
): void => {
	for (const userId of new Set(userIds)) {
		emitToUser(userId, event, payload);
	}
};

const TYPING_THROTTLE_MS = 250;
const typingThrottle = new Map<string, { isTyping: boolean; at: number }>();

const broadcastTyping = async (
	socket: AuthenticatedSocket,
	conversationId: unknown,
	isTyping: boolean,
) => {
	if (typeof conversationId !== "string" || !conversationId) return;
	const userId = socket.userId!;

	// Collapse floods of the *same* state per socket + conversation, while
	// always letting start/stop transitions through (so a quick "type then
	// send" never leaves a stale typing indicator).
	const key = `${socket.id}:${conversationId}`;
	const now = Date.now();
	const last = typingThrottle.get(key);
	if (last && last.isTyping === isTyping && now - last.at < TYPING_THROTTLE_MS) {
		return;
	}
	typingThrottle.set(key, { isTyping, at: now });
	if (typingThrottle.size > 10_000) typingThrottle.clear();

	try {
		const conversation = await Conversation.findById(conversationId)
			.select("participants")
			.lean();
		if (!conversation) return;

		// Only participants may broadcast typing state for a conversation.
		const isParticipant = conversation.participants.some(
			(participant) => participant.toString() === userId,
		);
		if (!isParticipant) return;

		const senderName = `${socket.user.firstName}${socket.user.lastName ? ` ${socket.user.lastName}` : ""}`;

		for (const participant of conversation.participants) {
			const participantId = participant.toString();
			if (participantId !== userId) {
				emitToUser(participantId, "typing:update", {
					conversationId,
					isTyping,
					senderId: userId,
					senderName,
				});
			}
		}
	} catch (error) {
		logger.error({ err: error }, "Error broadcasting typing state");
	}
};

io.on("connection", (socket: AuthenticatedSocket) => {
	const userId = socket.userId!;
	if (!userId) {
		socket.disconnect(true);
		return;
	}

	let sockets = userSockets.get(userId);
	const cameOnline = !sockets;
	if (!sockets) {
		sockets = new Set<string>();
		userSockets.set(userId, sockets);
	}
	sockets.add(socket.id);
	socket.join(userRoom(userId));

	if (cameOnline) {
		broadcastOnlineUsers();
	} else {
		// A second tab/socket joining an already-online user still needs the
		// current presence snapshot; otherwise its indicators stay blank until
		// the next presence change.
		socket.emit("getOnlineUsers", getOnlineUserIds());
	}

	socket.on("typing:start", ({ conversationId }: { conversationId?: string }) => {
		void broadcastTyping(socket, conversationId, true);
	});

	socket.on("typing:stop", ({ conversationId }: { conversationId?: string }) => {
		void broadcastTyping(socket, conversationId, false);
	});

	socket.on("disconnect", () => {
		const currentSockets = userSockets.get(userId);
		if (currentSockets) {
			currentSockets.delete(socket.id);
			if (currentSockets.size === 0) {
				userSockets.delete(userId);
				broadcastOnlineUsers();
			}
		}

		for (const key of typingThrottle.keys()) {
			if (key.startsWith(`${socket.id}:`)) typingThrottle.delete(key);
		}
	});
});

export { app, io, server };
