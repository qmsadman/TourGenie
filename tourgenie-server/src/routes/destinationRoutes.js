import { Router } from "express";
import { getDestination, getDestinationClimate, listDestinations } from "../controllers/destinationController.js";

const router = Router();

router.get("/", listDestinations);
router.get("/:idOrSlug", getDestination);
router.get("/:idOrSlug/climate", getDestinationClimate);

export default router;
