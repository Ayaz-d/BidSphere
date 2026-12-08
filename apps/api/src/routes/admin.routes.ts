import { Router } from "express";
import { AuctionStatus, NotificationType, Prisma } from "@prisma/client";
import { FraudSeverity, ReportStatus } from "@prisma/client";
import { z } from "zod";

import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { requireAdmin } from "../middleware/admin.middleware";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";
import { getApprovalStatus } from "../services/auction-policy";

const router = Router();

router.use(requireAuth, requireAdmin);

const auctionInclude = {
  seller: {
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      isVerified: true
    }
  },
  category: {
    select: {
      id: true,
      name: true,
      slug: true
    }
  },
  images: {
    orderBy: { sortOrder: "asc" as const }
  },
  _count: {
    select: { bids: true }
  }
};

// Dashboard statistics.
router.get(
  "/overview",
  asyncHandler(async (_req, res) => {
    const [
      pending,
      scheduled,
      live,
      rejected,
      total
    ] = await Promise.all([
      prisma.auction.count({
        where: { status: AuctionStatus.PENDING_APPROVAL }
      }),
      prisma.auction.count({
        where: { status: AuctionStatus.SCHEDULED }
      }),
      prisma.auction.count({
        where: { status: AuctionStatus.LIVE }
      }),
      prisma.auction.count({
        where: { status: AuctionStatus.REJECTED }
      }),
      prisma.auction.count()
    ]);

    res.json({
      success: true,
      statistics: { pending, scheduled, live, rejected, total }
    });
  })
);

// Full pending review queue.
router.get(
  "/auctions/pending",
  asyncHandler(async (_req, res) => {
    const auctions = await prisma.auction.findMany({
      where: { status: AuctionStatus.PENDING_APPROVAL },
      include: auctionInclude,
      orderBy: { createdAt: "asc" }
    });

    res.json({ success: true, auctions });
  })
);

// Fetch one pending auction for review.
router.get(
  "/auctions/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);

    const auction = await prisma.auction.findUnique({
      where: { id },
      include: auctionInclude
    });

    if (!auction) {
      throw new AppError("Auction not found.", 404);
    }

    res.json({ success: true, auction });
  })
);

// Approve a pending auction.
router.post(
  "/auctions/:id/approve",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const adminId = req.authUser!.id;

    const approved = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Auction" WHERE "id" = ${id} FOR UPDATE`);
      const existing = await tx.auction.findUnique({
        where: { id }
      });

      if (!existing) {
        throw new AppError("Auction not found.", 404);
      }

      if (existing.status !== AuctionStatus.PENDING_APPROVAL) {
        throw new AppError(
          "This auction is no longer awaiting approval.",
          409
        );
      }

      const [openFraudAlert, unresolvedReport] = await Promise.all([
        tx.fraudAlert.findFirst({ where: { auctionId: id, resolvedAt: null, severity: { in: [FraudSeverity.HIGH, FraudSeverity.CRITICAL, FraudSeverity.MEDIUM] } }, select: { id: true } }),
        tx.report.findFirst({ where: { auctionId: id, status: { in: [ReportStatus.OPEN, ReportStatus.UNDER_REVIEW] } }, select: { id: true } })
      ]);
      if (openFraudAlert || unresolvedReport) {
        throw new AppError("This listing has an unresolved report or fraud alert. Complete moderation review before approval.", 409);
      }

      const now = new Date();

      const nextStatus = getApprovalStatus(existing.startsAt, existing.endsAt, now);
      if (!nextStatus) {
        throw new AppError(
          "This auction has already passed its end time. Ask the seller to update and resubmit it.",
          409
        );
      }

      const changed = await tx.auction.updateMany({
        where: {
          id,
          status: AuctionStatus.PENDING_APPROVAL
        },
        data: {
          status: nextStatus,
          approvedAt: now,
          rejectionReason: null
        }
      });

      if (changed.count !== 1) {
        throw new AppError(
          "Another administrator has already reviewed this auction.",
          409
        );
      }

      const auction = await tx.auction.findUniqueOrThrow({
        where: { id },
        include: auctionInclude
      });

      await tx.notification.create({
        data: {
          userId: existing.sellerId,
          type: NotificationType.AUCTION_APPROVED,
          title: "Your auction has been approved",
          message: `"${existing.title}" has been approved and is now ${nextStatus === AuctionStatus.LIVE ? "live" : "scheduled"}.`,
          data: { auctionId: id, status: nextStatus }
        }
      });

      await tx.activityLog.create({
        data: {
          actorId: adminId,
          action: "AUCTION_APPROVED",
          entity: "Auction",
          entityId: id,
          metadata: {
            previousStatus: AuctionStatus.PENDING_APPROVAL,
            newStatus: nextStatus
          }
        }
      });

      return auction;
    });

    res.json({
      success: true,
      message: "Auction approved successfully.",
      auction: approved
    });
  })
);

// Reject a pending auction. A reason is mandatory.
router.post(
  "/auctions/:id/reject",
  asyncHandler(async (req, res) => {
    const parsed = z.object({
      reason: z.string().trim().min(10).max(1000)
    }).safeParse(req.body);

    if (!parsed.success) {
      throw new AppError(
        "Provide a rejection reason between 10 and 1000 characters.",
        400
      );
    }

    const id = String(req.params.id);
    const adminId = req.authUser!.id;
    const reason = parsed.data.reason;

    const rejected = await prisma.$transaction(async (tx) => {
      const existing = await tx.auction.findUnique({
        where: { id }
      });

      if (!existing) {
        throw new AppError("Auction not found.", 404);
      }

      if (existing.status !== AuctionStatus.PENDING_APPROVAL) {
        throw new AppError(
          "This auction is no longer awaiting approval.",
          409
        );
      }

      const changed = await tx.auction.updateMany({
        where: {
          id,
          status: AuctionStatus.PENDING_APPROVAL
        },
        data: {
          status: AuctionStatus.REJECTED,
          rejectionReason: reason,
          approvedAt: null
        }
      });

      if (changed.count !== 1) {
        throw new AppError(
          "Another administrator has already reviewed this auction.",
          409
        );
      }

      const auction = await tx.auction.findUniqueOrThrow({
        where: { id },
        include: auctionInclude
      });

      await tx.notification.create({
        data: {
          userId: existing.sellerId,
          type: NotificationType.AUCTION_REJECTED,
          title: "Your auction needs changes",
          message: `"${existing.title}" was not approved. Reason: ${reason}`,
          data: { auctionId: id, status: AuctionStatus.REJECTED }
        }
      });

      await tx.activityLog.create({
        data: {
          actorId: adminId,
          action: "AUCTION_REJECTED",
          entity: "Auction",
          entityId: id,
          metadata: { reason }
        }
      });

      return auction;
    });

    res.json({
      success: true,
      message: "Auction rejected. The seller has been notified.",
      auction: rejected
    });
  })
);

export default router;
