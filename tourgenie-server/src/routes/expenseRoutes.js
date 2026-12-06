import { Router } from "express";
import {
  getBudgetSummary,
  addExpense,
  getExpenses,
  updateExpense,
  deleteExpense,
} from "../controllers/expenseController.js";
import { protect } from "../middleware/auth.js";

// Mounted at /api/trips, beside tripRoutes. protect is applied per route so
// this router never answers for a path it doesn't own.
const router = Router();

router.get("/:tripId/budget", protect, getBudgetSummary);
router.get("/:tripId/expenses", protect, getExpenses);
router.post("/:tripId/expenses", protect, addExpense);
router.patch("/:tripId/expenses/:expenseId", protect, updateExpense);
router.delete("/:tripId/expenses/:expenseId", protect, deleteExpense);

export default router;
