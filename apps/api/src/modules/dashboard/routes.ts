import { Router } from "express";
import { asyncHandler } from "../../lib/http";
import { orgOf } from "../../middleware/auth";
import { computeDashboard } from "./service";

export const dashboardRouter = Router();
dashboardRouter.get("/", asyncHandler(async (req, res) => { res.json({ data: await computeDashboard(orgOf(req)) }); }));
