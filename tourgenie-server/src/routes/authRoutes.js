import { Router } from "express";
import {
  register,
  login,
  getMe,
  forgotPassword,
  verifyOtp,
  resetPassword,
  updateMe,
  changePassword,
  authProviders,
  googleLogin,
} from "../controllers/authController.js";
import { protect } from "../middleware/auth.js";
import { loginFailureLimiter, authWriteLimiter } from "../middleware/rateLimit.js";

const router = Router();

router.post("/register", authWriteLimiter, register);
// `guard` only reads the count; the handler calls `penalise` on a wrong
// password, so signing in correctly is never rationed.
router.post("/login", loginFailureLimiter.guard, login);
router.get("/me", protect, getMe);

// Federated sign-in. /providers tells the client which buttons to draw;
// /google trades a Google ID token for a TourGenie session. As with /login,
// only failed attempts count against the limiter.
router.get("/providers", authProviders);
router.post("/google", loginFailureLimiter.guard, googleLogin);

// Account settings — profile, preferences, and changing a known password.
router.patch("/me", protect, updateMe);
router.post("/change-password", protect, changePassword);

// Password recovery — /forgot-password doubles as the resend endpoint.
router.post("/forgot-password", authWriteLimiter, forgotPassword);
router.post("/verify-otp", verifyOtp);
router.post("/reset-password", resetPassword);

export default router;
