import { Router } from "express";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { asyncHandler } from "../../lib/http";
import { orgOf, requirePermission } from "../../middleware/auth";
import { validate } from "../../middleware/common";
import { workflowAction, workflowTrigger } from "../../db/schema";
import * as svc from "./service";

export const workflowsRouter = Router();

workflowsRouter.get("/", asyncHandler(async (req, res) => { res.json({ data: await svc.listRules(orgOf(req)) }); }));

workflowsRouter.post("/", requirePermission("workflow:manage"),
  validate({ body: z.object({ name: z.string().trim().min(3).max(100), description: z.string().max(500).optional(), trigger: z.enum(workflowTrigger.enumValues), action: z.enum(workflowAction.enumValues) }) }),
  asyncHandler(async (req, res) => {
    const r = await svc.createRule(orgOf(req), req.body);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "workflow.created", entityType: "workflow_rule", entityId: r.id, metadata: { trigger: r.trigger, action: r.action } }, req);
    res.status(201).json({ data: r });
  }));

workflowsRouter.patch("/:id", requirePermission("workflow:manage"), validate({ params: z.object({ id: z.string().uuid() }), body: z.object({ enabled: z.boolean() }) }),
  asyncHandler(async (req, res) => {
    const r = await svc.setRuleEnabled(orgOf(req), req.params.id, req.body.enabled);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: r.enabled ? "workflow.enabled" : "workflow.disabled", entityType: "workflow_rule", entityId: r.id }, req);
    res.json({ data: r });
  }));
