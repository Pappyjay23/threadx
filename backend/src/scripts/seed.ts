import path from "node:path";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import cloudinary from "../config/cloudinary.config.js";
import { ENV } from "../config/env.config.js";
import Conversation from "../models/conversation.model.js";
import DemoMeta, { DEMO_META_ID } from "../models/demoMeta.model.js";
import Message from "../models/message.model.js";
import User from "../models/user.model.js";

/**
 * Public demo workspace for the hosted showcase.
 *
 * Everything created here belongs exclusively to accounts flagged `isDemo`.
 * Real accounts never see demo users or their conversations, and demo users
 * can only contact other demo users (see message.controller.ts).
 */
export const DEMO_PASSWORD = "ThreadxDemo!2026";

export const DEMO_USERS = {
	demo: { firstName: "Demo", lastName: "User", email: "demo@threadx.app" },
	ada: { firstName: "Ada", lastName: "Mensah", email: "ada@threadx.app" },
	tobi: { firstName: "Tobi", lastName: "Adeyemi", email: "tobi@threadx.app" },
	maya: { firstName: "Maya", lastName: "Chen", email: "maya@threadx.app" },
} as const;

type DemoKey = keyof typeof DEMO_USERS;
type DemoIds = Record<DemoKey, mongoose.Types.ObjectId>;

const DEMO_CONVERSATION_COUNT = 5;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const DEFAULT_RESET_HOURS = 12;

type DemoConversationSeed = {
	type: "direct" | "group";
	participants: DemoKey[];
	name?: string;
	admin?: DemoKey;
	messages: {
		from: DemoKey;
		text?: string;
		image?: string;
		/** Milliseconds before "now" */
		ago: number;
		/** Index (in `messages`) of the message this one replies to */
		replyToIndex?: number;
	}[];
	lastReadAt: Partial<Record<DemoKey, number>>;
	unread: Partial<Record<DemoKey, number>>;
};

const ensureDemoUsers = async (): Promise<DemoIds> => {
	const ids = {} as DemoIds;
	const entries = Object.entries(DEMO_USERS) as [
		DemoKey,
		(typeof DEMO_USERS)[DemoKey],
	][];

	for (const [key, data] of entries) {
		const existing = await User.findOne({ email: data.email });
		const user =
			existing ??
			new User({
				email: data.email,
				authProvider: "email",
				isDemo: true,
			});

		user.firstName = data.firstName;
		user.lastName = data.lastName;
		user.password = DEMO_PASSWORD;
		user.authProvider = "email";
		user.isDemo = true;

		await user.save();
		ids[key] = user._id;
	}

	return ids;
};

const uploadDemoImage = async (): Promise<string | null> => {
	if (
		!ENV.CLOUDINARY_CLOUD_NAME ||
		!ENV.CLOUDINARY_API_KEY ||
		!ENV.CLOUDINARY_API_SECRET
	) {
		return null;
	}

	const sources = ["https://threadx-vp.vercel.app/dashboard_.png"];
	if (ENV.CLIENT_URL) {
		sources.unshift(`${ENV.CLIENT_URL.replace(/\/+$/, "")}/dashboard_.png`);
	}

	for (const source of sources) {
		try {
			const result = await cloudinary.uploader.upload(source, {
				folder: "threadx/demo",
				public_id: "demo-preview",
				overwrite: true,
				invalidate: true,
				resource_type: "image",
			});
			// Serve a resized, auto-format version to keep the demo chat light.
			return result.secure_url.replace(
				"/upload/",
				"/upload/w_800,c_limit/q_auto/f_auto/",
			);
		} catch {
			// Try the next source; the seed still works without the image.
		}
	}

	console.warn(
		"Demo seed: could not upload the demo image — seeding without it.",
	);
	return null;
};

const toIdKeyedObject = <T>(
	values: Partial<Record<DemoKey, T>>,
	ids: DemoIds,
	map: (value: T) => unknown,
) => {
	const result: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(values) as [DemoKey, T][]) {
		result[ids[key].toString()] = map(value);
	}
	return result;
};

export const seedDemoData = async () => {
	const ids = await ensureDemoUsers();
	const demoIds = Object.values(ids);
	const now = Date.now();
	const ago = (ms: number) => new Date(now - ms);

	// Remove everything currently attached to demo accounts.
	const existingConversations = await Conversation.find({
		participants: { $in: demoIds },
	}).select("_id");
	const existingIds = existingConversations.map((c) => c._id);
	if (existingIds.length > 0) {
		await Message.deleteMany({ conversationId: { $in: existingIds } });
		await Conversation.deleteMany({ _id: { $in: existingIds } });
	}
	await User.updateMany({ isDemo: true }, { $set: { pinnedChats: [] } });

	const demoImage = await uploadDemoImage();
	let messageCount = 0;

	const createConversation = async (seed: DemoConversationSeed) => {
		const participantIds = seed.participants.map((key) => ids[key]);
		const lastMessage = seed.messages[seed.messages.length - 1];
		if (!lastMessage) {
			throw new Error("Seed conversation has no messages");
		}

		const conversation = await Conversation.create({
			type: seed.type,
			participants: participantIds,
			...(seed.name ? { name: seed.name } : {}),
			...(seed.admin ? { admin: ids[seed.admin] } : {}),
			lastReadAt: toIdKeyedObject(seed.lastReadAt, ids, ago),
			unreadCount: toIdKeyedObject(seed.unread, ids, (value) => value),
			lastMessageAt: ago(lastMessage.ago),
		});

		const createdMessages: { _id: mongoose.Types.ObjectId }[] = [];
		for (const item of seed.messages) {
			const senderId = ids[item.from];
			const receiverId =
				seed.type === "direct"
					? participantIds.find((id) => !id.equals(senderId)) ?? null
					: null;
			const createdAt = ago(item.ago);
			const replyToId =
				item.replyToIndex !== undefined
					? createdMessages[item.replyToIndex]?._id ?? null
					: null;

			const message = await Message.create({
				senderId,
				receiverId,
				conversationId: conversation._id,
				replyTo: replyToId,
				text: item.text ?? "",
				image: item.image ?? "",
				createdAt,
				updatedAt: createdAt,
			});

			createdMessages.push({ _id: message._id });
			messageCount += 1;
		}

		return conversation;
	};

	// 1) Direct: Demo <-> Ada — latest activity, 2 unread messages for Demo.
	await createConversation({
		type: "direct",
		participants: ["demo", "ada"],
		lastReadAt: { demo: 1 * HOUR, ada: 5 * MINUTE },
		unread: { demo: 2, ada: 0 },
		messages: [
			{
				from: "ada",
				text: "Morning! Did you get a chance to look at the onboarding flow?",
				ago: 2 * DAY + 3 * HOUR,
			},
			{
				from: "demo",
				text: "Just went through it — the new empty states are a big improvement.",
				ago: 2 * DAY + 2 * HOUR + 50 * MINUTE,
			},
			{
				from: "ada",
				text: "I pushed the revised copy. Can you sanity-check the welcome screen before tomorrow?",
				ago: 1 * DAY + 4 * HOUR,
			},
			{
				from: "demo",
				text: "On it. I'll drop comments in the thread tonight.",
				ago: 1 * DAY + 3 * HOUR + 50 * MINUTE,
			},
			{
				from: "ada",
				text: "Morning! The welcome screen reads so much cleaner now 👌",
				ago: 50 * MINUTE,
			},
			{
				from: "ada",
				text: "Also — the live demo is finally ready for review. Ping me when you're in!",
				ago: 12 * MINUTE,
			},
		],
	});

	// 2) Direct: Demo <-> Tobi — pinned; reply chain + code block.
	const tobiConversation = await createConversation({
		type: "direct",
		participants: ["demo", "tobi"],
		lastReadAt: { demo: 1 * DAY + 2 * HOUR, tobi: 1 * DAY + 2 * HOUR },
		unread: { demo: 0, tobi: 0 },
		messages: [
			{
				from: "demo",
				text: "Tobi, the socket reconnect issue on flaky networks — any luck reproducing it?",
				ago: 1 * DAY + 8 * HOUR,
			},
			{
				from: "tobi",
				text: "Yep. Turns out the token was read once at connect time. I'm testing a fix that refreshes it before reconnecting.",
				ago: 1 * DAY + 8 * HOUR - 7 * MINUTE,
			},
			{
				from: "demo",
				replyToIndex: 1,
				text: "Nice catch. Add a **regression test** for it if you can 🙏",
				ago: 1 * DAY + 8 * HOUR - 8 * MINUTE,
			},
			{
				from: "tobi",
				text: "Will do. Quick status snippet:\n\n```ts\nsocket.auth = { token: await refreshToken() };\nsocket.connect();\n```",
				ago: 1 * DAY + 7 * HOUR + 30 * MINUTE,
			},
			{
				from: "demo",
				text: "Clean. Ship it 🚀",
				ago: 1 * DAY + 7 * HOUR + 24 * MINUTE,
			},
			{
				from: "tobi",
				text: "All green — PR is up for review.",
				ago: 1 * DAY + 3 * HOUR,
			},
		],
	});

	// 3) Direct: Demo <-> Maya — older, fully read.
	await createConversation({
		type: "direct",
		participants: ["demo", "maya"],
		lastReadAt: { demo: 3 * DAY + 1 * HOUR, maya: 3 * DAY + 1 * HOUR + 20 * MINUTE },
		unread: { demo: 0, maya: 0 },
		messages: [
			{
				from: "maya",
				text: "Hey! Thanks for the design feedback on the group avatars.",
				ago: 3 * DAY + 2 * HOUR,
			},
			{
				from: "demo",
				text: "Anytime — the gradient ring idea is great.",
				ago: 3 * DAY + 1 * HOUR + 54 * MINUTE,
			},
			{
				from: "maya",
				text: "I'll have the updated tokens in Figma by Friday.",
				ago: 3 * DAY + 1 * HOUR + 30 * MINUTE,
			},
		],
	});

	// 4) Group "Product Launch" — Demo is admin; reply + image message.
	await createConversation({
		type: "group",
		name: "Product Launch",
		admin: "demo",
		participants: ["demo", "ada", "tobi", "maya"],
		lastReadAt: {
			demo: 45 * MINUTE,
			ada: 1 * DAY + 8 * HOUR,
			tobi: 1 * DAY + 8 * HOUR,
			maya: 1 * DAY + 8 * HOUR,
		},
		unread: { demo: 1, ada: 0, tobi: 0, maya: 0 },
		messages: [
			{
				from: "demo",
				text: "Team — **launch week** is here. Let's use this thread for launch-day updates. 🚀",
				ago: 1 * DAY + 10 * HOUR,
			},
			{
				from: "ada",
				text: "Landing page copy is final and the CTA is wired up.",
				ago: 1 * DAY + 10 * HOUR - 6 * MINUTE,
			},
			{
				from: "tobi",
				text: "Backend is deployed. Rate limits are in place and the health check is green.",
				ago: 1 * DAY + 10 * HOUR - 12 * MINUTE,
			},
			{
				from: "demo",
				replyToIndex: 1,
				text: "Love it. Can you share the hero preview here?",
				ago: 1 * DAY + 10 * HOUR - 18 * MINUTE,
			},
			{
				from: "ada",
				text: demoImage
					? "Here's the dashboard preview I'm using on the landing page 👇"
					: "Here's the dashboard preview I'm using on the landing page — will attach it once uploads finish.",
				...(demoImage ? { image: demoImage } : {}),
				ago: 1 * DAY + 10 * HOUR - 30 * MINUTE,
			},
			{
				from: "demo",
				text: "That looks **incredible**. Let's ship it.",
				ago: 1 * DAY + 10 * HOUR - 36 * MINUTE,
			},
			{
				from: "tobi",
				text: "Morning check-in: 0 open blockers on my side ✅",
				ago: 35 * MINUTE,
			},
		],
	});

	// 5) Group "Design Crit" — Maya is admin; Demo is a regular member.
	await createConversation({
		type: "group",
		name: "Design Crit",
		admin: "maya",
		participants: ["demo", "maya", "ada"],
		lastReadAt: {
			demo: 4 * HOUR,
			ada: 2 * DAY + 5 * HOUR,
			maya: 2 * DAY + 5 * HOUR,
		},
		unread: { demo: 1, ada: 0, maya: 0 },
		messages: [
			{
				from: "maya",
				text: "Dropping this week's crit notes here — focus on the composer and message bubbles.",
				ago: 2 * DAY + 6 * HOUR,
			},
			{
				from: "ada",
				text: "The formatting toolbar is a nice touch. Keeping it hidden until text is selected feels right.",
				ago: 2 * DAY + 5 * HOUR + 54 * MINUTE,
			},
			{
				from: "demo",
				text: "Agreed. Typing indicators and date separators are already in.",
				ago: 2 * DAY + 5 * HOUR + 48 * MINUTE,
			},
			{
				from: "maya",
				text: "Great session everyone — I'll post the recording in here later.",
				ago: 3 * HOUR,
			},
		],
	});

	await User.findByIdAndUpdate(ids.demo, {
		$set: { pinnedChats: [tobiConversation._id] },
	});

	await DemoMeta.findByIdAndUpdate(
		DEMO_META_ID,
		{ $set: { seededAt: new Date(now) } },
		{ upsert: true, setDefaultsOnInsert: true },
	);

	return {
		users: demoIds.length,
		conversations: DEMO_CONVERSATION_COUNT,
		messages: messageCount,
	};
};

/**
 * Called on server boot when SEED_DEMO is enabled. Rebuilds the demo
 * workspace when it is missing, damaged, or older than DEMO_RESET_HOURS.
 */
export const ensureDemoData = async (): Promise<{ seeded: boolean }> => {
	const configuredHours = Number(ENV.DEMO_RESET_HOURS);
	const resetHours =
		Number.isFinite(configuredHours) && configuredHours > 0
			? configuredHours
			: DEFAULT_RESET_HOURS;

	const [meta, demoUsers] = await Promise.all([
		DemoMeta.findById(DEMO_META_ID).lean(),
		User.find({ isDemo: true }).select("_id").lean(),
	]);

	const demoIds = demoUsers.map((user) => user._id);
	const demoConversationCount =
		demoIds.length > 0
			? await Conversation.countDocuments({ participants: { $in: demoIds } })
			: 0;

	const isFresh =
		meta != null &&
		demoUsers.length >= Object.keys(DEMO_USERS).length &&
		demoConversationCount >= DEMO_CONVERSATION_COUNT &&
		Date.now() - new Date(meta.seededAt).getTime() < resetHours * HOUR;

	if (isFresh) {
		return { seeded: false };
	}

	await seedDemoData();
	return { seeded: true };
};

const isDirectRun = process.argv[1]
	? import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
	: false;

if (isDirectRun) {
	const run = async () => {
		if (!ENV.MONGODB_URI) {
			throw new Error("MONGODB_URI is not set — check backend/.env");
		}
		await mongoose.connect(ENV.MONGODB_URI);
		try {
			const result = await seedDemoData();
			console.log(
				`Demo workspace seeded — ${result.users} users, ${result.conversations} conversations, ${result.messages} messages.`,
			);
			console.log(
				`Sign in with ${DEMO_USERS.demo.email} / ${DEMO_PASSWORD}`,
			);
		} finally {
			await mongoose.disconnect();
		}
	};

	run().catch((error) => {
		console.error("Seed failed:", error);
		process.exit(1);
	});
}
