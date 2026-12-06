import { Router } from "express";
import { getQuickActions, getSession, sendMessage } from "../controllers/chatController.js";
import { protect } from "../middleware/auth.js";

const router = Router();
router.use(protect);

router.get("/quick-actions", getQuickActions);
router.get("/session", getSession);
router.post("/messages", sendMessage);

export default router;
