import { Router } from "express";
import {
  getCountries,
  getCurrencies,
  getExpenseCategories,
  getInterestTags,
  getLanguages,
  getTranslation,
} from "../controllers/referenceController.js";

const router = Router();

router.get("/countries", getCountries);
router.get("/currencies", getCurrencies);
router.get("/expense-categories", getExpenseCategories);
router.get("/interest-tags", getInterestTags); // FR-03
router.get("/languages", getLanguages); // FR-17
router.get("/translations/:lang", getTranslation); // FR-17

export default router;
