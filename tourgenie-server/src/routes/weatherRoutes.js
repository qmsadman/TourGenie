import { Router } from "express";
import { getTripWeather } from "../controllers/weatherController.js";
import { protect } from "../middleware/auth.js";

// Mounted at /api/trips, beside tripRoutes and expenseRoutes.
const router = Router();

router.get("/:tripId/weather", protect, getTripWeather);

export default router;
