// ============================================================
// routes/index.ts — The master router that wires together
// all of our sub-routers into one place.
//
// When a request comes in to /api/..., Express looks here
// first to figure out which handler should deal with it.
// ============================================================

import { Router, type IRouter } from "express";
import healthRouter from "./health";
import hackathonRouter from "./hackathon";

// Create the root router that the main app will attach to /api
const router: IRouter = Router();

// Health-check route — /api/healthz
// Useful for checking the server is alive.
router.use(healthRouter);

// Hackathon routes — /api/login  and  /api/generate-question
// These are the two routes we built for the demo.
router.use(hackathonRouter);

export default router;
