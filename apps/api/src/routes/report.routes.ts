import { AuctionStatus, FraudSeverity, Prisma, ReportStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";

const router = Router();
router.use(requireAuth);

router.post("/auctions/:auctionId", asyncHandler(async (req, res) => {
  const parsed = z.object({ reason: z.string().trim().min(3).max(100), details: z.string().trim().max(2000).optional() }).safeParse(req.body);
  if (!parsed.success) throw new AppError("Provide a report reason and optional details.", 400);
  const auctionId = String(req.params.auctionId);
  const auction = await prisma.auction.findFirst({ where: { id: auctionId, status: { in: [AuctionStatus.LIVE, AuctionStatus.SCHEDULED, AuctionStatus.ENDED] } }, select: { id: true, sellerId: true } });
  if (!auction) throw new AppError("Auction not found.", 404);
  if (auction.sellerId === req.authUser!.id) throw new AppError("You cannot report your own listing.", 403);

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Auction" WHERE "id" = ${auctionId} FOR UPDATE`);
    const recent = await tx.report.findFirst({ where: { reporterId: req.authUser!.id, auctionId, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } });
    if (recent) throw new AppError("You have already reported this listing recently.", 409);
    const report = await tx.report.create({ data: { reporterId: req.authUser!.id, auctionId, targetUserId: auction.sellerId, reason: parsed.data.reason, details: parsed.data.details || null } });
    const recentCount = await tx.report.count({ where: { auctionId, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } });
    if (recentCount >= 3) {
      const alert = await tx.fraudAlert.findFirst({ where: { auctionId, ruleCode: "REPORT_VOLUME", resolvedAt: null } });
      if (!alert) await tx.fraudAlert.create({
        data: { auctionId, targetUserId: auction.sellerId, severity: FraudSeverity.MEDIUM, ruleCode: "REPORT_VOLUME", explanation: "Multiple distinct users reported this listing within 24 hours. Manual review is required.", metadata: { reportCount: recentCount, windowHours: 24 } }
      });
    }
    return report;
  });
  res.status(201).json({ success: true, message: "Report submitted for administrator review.", report: result });
}));

// Admin-only moderation queue and review actions.
router.get("/admin/queue", asyncHandler(async (req, res) => {
  if (req.authUser!.role !== "ADMIN") throw new AppError("Administrator access required.", 403);
  const [reports, alerts] = await Promise.all([
    prisma.report.findMany({ where: { status: { in: [ReportStatus.OPEN, ReportStatus.UNDER_REVIEW] } }, include: { reporter: { select: { id: true, name: true, email: true } }, targetUser: { select: { id: true, name: true } }, auction: { select: { id: true, title: true, status: true } } }, orderBy: { createdAt: "asc" }, take: 100 }),
    prisma.fraudAlert.findMany({ where: { resolvedAt: null }, include: { auction: { select: { id: true, title: true, status: true } }, targetUser: { select: { id: true, name: true } } }, orderBy: [{ severity: "desc" }, { createdAt: "asc" }], take: 100 })
  ]);
  res.json({ success: true, reports, alerts });
}));

router.patch("/admin/reports/:id", asyncHandler(async (req, res) => {
  if (req.authUser!.role !== "ADMIN") throw new AppError("Administrator access required.", 403);
  const parsed = z.object({ status: z.enum([ReportStatus.UNDER_REVIEW, ReportStatus.RESOLVED, ReportStatus.DISMISSED]), resolutionNote: z.string().trim().min(3).max(1000) }).safeParse(req.body);
  if (!parsed.success) throw new AppError("Choose a report status and add a review note.", 400);
  const report = await prisma.$transaction(async (tx) => {
    const updated = await tx.report.update({ where: { id: String(req.params.id) }, data: parsed.data });
    await tx.activityLog.create({ data: { actorId: req.authUser!.id, action: `REPORT_${parsed.data.status}`, entity: "Report", entityId: updated.id } });
    return updated;
  }).catch((error) => {
    if ((error as { code?: string }).code === "P2025") throw new AppError("Report not found.", 404);
    throw error;
  });
  res.json({ success: true, report });
}));

router.patch("/admin/alerts/:id/resolve", asyncHandler(async (req, res) => {
  if (req.authUser!.role !== "ADMIN") throw new AppError("Administrator access required.", 403);
  const alert = await prisma.fraudAlert.updateMany({ where: { id: String(req.params.id), resolvedAt: null }, data: { resolvedAt: new Date(), reviewerId: req.authUser!.id } });
  if (alert.count !== 1) throw new AppError("Open fraud alert not found.", 404);
  await prisma.activityLog.create({ data: { actorId: req.authUser!.id, action: "FRAUD_ALERT_REVIEWED", entity: "FraudAlert", entityId: String(req.params.id) } });
  res.json({ success: true });
}));

export default router;
