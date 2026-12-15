import { Router } from "express";
import { optionalAuth } from "../middleware/auth.js";
import {
  listVisaCountries,
  getVisaGuide,
  listPublishedVisaGuides,
} from "../controllers/visaController.js";

const router = Router();

// Public — accessible to both guests and signed-in travellers (FR-25.2).
// optionalAuth lets signed-in users default to their profile country_code.
router.get("/countries", listVisaCountries);
router.get("/guide", optionalAuth, getVisaGuide);
router.get("/guides", optionalAuth, listPublishedVisaGuides);

export default router;
