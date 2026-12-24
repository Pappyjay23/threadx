import mongoose from "mongoose";

/**
 * Integration tests run against a real MongoDB instance (a local Docker
 * container in development, or the CI service container). Override the host
 * with TEST_MONGODB_URI when needed. The database is dropped after each file.
 */
const TEST_MONGODB_URI =
	process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017";
const TEST_DB_NAME = "threadx_test";

export const connectTestDb = async () => {
	await mongoose.connect(TEST_MONGODB_URI, { dbName: TEST_DB_NAME });
};

/** Removes all documents between tests while keeping indexes. */
export const clearTestDb = async () => {
	const { collections } = mongoose.connection;
	await Promise.all(
		Object.values(collections).map((collection) => collection.deleteMany({})),
	);
};

export const disconnectTestDb = async () => {
	await mongoose.connection.dropDatabase().catch(() => {});
	await mongoose.disconnect();
};
