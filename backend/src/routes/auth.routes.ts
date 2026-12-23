import express from "express";
import { apiAj, authAj } from "../config/arcjet.config.js";
import {
	forgotPassword,
	googleAuth,
	login,
	logout,
	refresh,
	resetPassword,
	signup,
	updateProfile,
	uploadProfileSignature,
} from "../controllers/auth.controller.js";
import { arcjetProtection } from "../middlewares/arcjet.middleware.js";
import { protectAuth } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.post("/signup", arcjetProtection(authAj), signup);
router.post("/login", arcjetProtection(authAj), login);
router.post("/google", arcjetProtection(authAj), googleAuth);
router.post("/forgot-password", arcjetProtection(authAj), forgotPassword);
router.post("/reset-password", arcjetProtection(authAj), resetPassword);
router.post("/refresh", arcjetProtection(apiAj), refresh);
// Logout authenticates with the refresh cookie alone, so an expired access
// token can never trap a user in a session.
router.post("/logout", arcjetProtection(apiAj), logout);

router.use(protectAuth);

router.use(arcjetProtection(apiAj));
router.get("/upload-profile-signature", uploadProfileSignature);
router.patch("/update-profile", updateProfile);

export default router;
