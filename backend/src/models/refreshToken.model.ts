import mongoose from "mongoose";

const Schema = mongoose.Schema;

const refreshTokenSchema = new Schema(
	{
		userId: {
			type: Schema.Types.ObjectId,
			ref: "User",
			required: true,
		},
		tokenHash: {
			type: String,
			required: true,
			unique: true,
		},
		/** All tokens rotated from one login share a family, for reuse detection. */
		familyId: {
			type: String,
			required: true,
			index: true,
		},
		/** Set when this token has been exchanged for a newer one. */
		rotatedAt: {
			type: Date,
		},
		expiresAt: {
			type: Date,
			required: true,
		},
	},
	{ timestamps: true },
);

// Create TTL index to automatically delete expired tokens
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const RefreshToken = mongoose.model("RefreshToken", refreshTokenSchema);

export default RefreshToken;
