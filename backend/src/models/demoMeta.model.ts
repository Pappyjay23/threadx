import mongoose from "mongoose";

export const DEMO_META_ID = "demo";

const demoMetaSchema = new mongoose.Schema(
	{
		_id: {
			type: String,
			default: DEMO_META_ID,
		},
		seededAt: {
			type: Date,
			required: true,
		},
	},
	{ versionKey: false, timestamps: false },
);

const DemoMeta = mongoose.model("DemoMeta", demoMetaSchema);

export default DemoMeta;
