import { Router } from "express";
import {
  AuctionStatus,
  NotificationType,
  Prisma
} from "@prisma/client";
import { z } from "zod";

import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";
import { publishAuctionEvent } from "../services/auction-events";
import { resolveProxyCompetition } from "../services/auction-policy";

const router = Router();

const bidSchema = z.object({
  amountPaise: z.number().int().positive().max(2_000_000_000)
});

type LockedAuction = {
  id: string;
  sellerId: string;
  status: string;
  startsAt: Date;
  endsAt: Date;
  currentBidPaise: number;
  bidIncrementPaise: number;
  antiSnipeWindowSeconds: number;
  antiSnipeExtensionSeconds: number;
};

// Public bid history. Only approved live or ended auctions are visible.
router.get(
  "/:auctionId/bids",
  asyncHandler(async (req, res) => {
    const auctionId = String(req.params.auctionId);

    const auction = await prisma.auction.findFirst({
      where: {
        id: auctionId,
        status: {
          in: [AuctionStatus.LIVE, AuctionStatus.ENDED]
        }
      },
      select: { id: true }
    });

    if (!auction) {
      throw new AppError("Auction not found.", 404);
    }

    const bids = await prisma.bid.findMany({
      where: { auctionId },
      orderBy: [
        { createdAt: "desc" },
        { id: "desc" }
      ],
      take: 50,
      select: {
        id: true,
        amountPaise: true,
        createdAt: true,
        bidder: {
          select: {
            id: true,
            name: true
          }
        }
      }
    });

    res.json({
      success: true,
      bids
    });
  })
);

// Authenticated live bidding.
router.post(
  "/:auctionId/bids",
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = bidSchema.safeParse(req.body);

    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message || "Invalid bid amount.",
        400
      );
    }

    const auctionId = String(req.params.auctionId);
    const bidderId = req.authUser!.id;
    const amountPaise = parsed.data.amountPaise;
    const now = new Date();

    // PostgreSQL row lock serializes bids on this auction.
    const result = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<LockedAuction[]>(
        Prisma.sql`
          SELECT
            "id",
            "sellerId",
            "status",
            "startsAt",
            "endsAt",
            "currentBidPaise",
            "bidIncrementPaise",
            "antiSnipeWindowSeconds",
            "antiSnipeExtensionSeconds"
          FROM "Auction"
          WHERE "id" = ${auctionId}
          FOR UPDATE
        `
      );

      const auction = rows[0];

      if (!auction) {
        throw new AppError("Auction not found.", 404);
      }

      if (auction.sellerId === bidderId) {
        throw new AppError(
          "You cannot bid on your own auction.",
          403
        );
      }

      if (auction.status !== AuctionStatus.LIVE) {
        throw new AppError(
          "This auction is not currently live.",
          409
        );
      }

      if (auction.startsAt > now) {
        throw new AppError(
          "This auction has not started yet.",
          409
        );
      }

      if (auction.endsAt <= now) {
        throw new AppError(
          "This auction has already ended.",
          409
        );
      }

      const minimumBidPaise =
        auction.currentBidPaise + auction.bidIncrementPaise;

      if (amountPaise < minimumBidPaise) {
        throw new AppError(
          `Your bid must be at least ${minimumBidPaise} paise.`,
          400
        );
      }

      // Find the previous leading bidder before recording this bid.
      const previousHighestBid = await tx.bid.findFirst({
        where: { auctionId },
        orderBy: [
          { amountPaise: "desc" },
          { createdAt: "desc" }
        ],
        select: {
          bidderId: true,
          amountPaise: true
        }
      });

      // Anti-sniping: extend the closing time when a bid
      // arrives inside the configured final window.
      let nextEndsAt = auction.endsAt;

      const remainingSeconds =
        (auction.endsAt.getTime() - now.getTime()) / 1000;

      if (
        remainingSeconds <= auction.antiSnipeWindowSeconds &&
        auction.antiSnipeExtensionSeconds > 0
      ) {
        nextEndsAt = new Date(
          auction.endsAt.getTime() +
          auction.antiSnipeExtensionSeconds * 1000
        );
      }

      const bid = await tx.bid.create({
        data: {
          auctionId,
          bidderId,
          amountPaise,
          isProxyBid: false
        },
        include: {
          bidder: {
            select: {
              id: true,
              name: true
            }
          }
        }
      });

      // Counter automatically when an active private ceiling would otherwise
      // be crossed by this manual bid. The ceiling itself is never returned.
      const configuredAutoBids = await tx.autoBid.findMany({
        where: { auctionId, user: { isSuspended: false } },
        select: { userId: true, maxBidPaise: true, createdAt: true }
      });
      const candidates = new Map(configuredAutoBids
        .filter((candidate) => candidate.userId === bidderId || candidate.maxBidPaise >= amountPaise + auction.bidIncrementPaise)
        .map((candidate) => [candidate.userId, {
        userId: candidate.userId,
        maxBidPaise: candidate.maxBidPaise,
        createdAt: candidate.createdAt,
        isLeader: candidate.userId === bidderId
      }]));
      const ownAutoBid = candidates.get(bidderId);
      candidates.set(bidderId, {
        userId: bidderId,
        maxBidPaise: Math.max(amountPaise, ownAutoBid?.maxBidPaise || 0),
        createdAt: ownAutoBid?.createdAt || bid.createdAt,
        isLeader: true
      });
      const outcome = resolveProxyCompetition([...candidates.values()], amountPaise, auction.bidIncrementPaise)!;
      const proxyWinner = outcome.winner;
      const currentBidPaise = outcome.currentBidPaise;
      const winningBid = currentBidPaise > amountPaise
        ? await tx.bid.create({
          data: { auctionId, bidderId: proxyWinner.userId, amountPaise: currentBidPaise, isProxyBid: true },
          include: { bidder: { select: { id: true, name: true } } }
        })
        : bid;

      await tx.auction.update({
        where: { id: auctionId },
        data: {
          currentBidPaise,
          endsAt: nextEndsAt
        }
      });

      // Notify the seller about the new bid.
      await tx.notification.create({
        data: {
          userId: auction.sellerId,
          type: NotificationType.BID_PLACED,
          title: "New bid received",
          message: `${winningBid.bidder.name} placed a new bid on your auction.`,
          data: {
            auctionId,
            bidId: winningBid.id,
            amountPaise: currentBidPaise
          }
        }
      });

      // Notify the previous leading bidder if someone
      // else has taken the lead.
      if (
        previousHighestBid &&
        previousHighestBid.bidderId !== proxyWinner.userId
      ) {
        await tx.notification.create({
          data: {
            userId: previousHighestBid.bidderId,
            type: NotificationType.OUTBID,
            title: "You have been outbid",
            message: "Another bidder has placed a higher bid.",
            data: {
              auctionId,
              bidId: winningBid.id,
              amountPaise: currentBidPaise
            }
          }
        });
      }

      await tx.activityLog.create({
        data: {
          actorId: bidderId,
          action: "BID_PLACED",
          entity: "Bid",
          entityId: bid.id,
          metadata: {
            auctionId,
            amountPaise,
            isProxyBid: false
          }
        }
      });

      if (currentBidPaise > amountPaise) {
        await tx.activityLog.create({
          data: {
            actorId: bidderId,
            action: "PROXY_BID_COUNTERED_MANUAL_BID",
            entity: "Bid",
            entityId: winningBid.id,
            metadata: { auctionId, amountPaise: currentBidPaise, isProxyBid: true }
          }
        });
      }

      const bidCount = await tx.bid.count({
        where: { auctionId }
      });

      return {
        bid: winningBid,
        currentBidPaise,
        endsAt: nextEndsAt,
        bidCount
      };
    }, {
      timeout: 10000
    });

    // Broadcast only after the database transaction commits.
    const io = req.app.get("io") as
      | import("socket.io").Server
      | undefined;

    io?.to(`auction:${auctionId}`).emit("auction:bid", {
      auctionId,
      bid: result.bid,
      currentBidPaise: result.currentBidPaise,
      endsAt: result.endsAt,
      bidCount: result.bidCount
    });
    publishAuctionEvent(auctionId, "auction:bid", {
      auctionId,
      bid: result.bid,
      currentBidPaise: result.currentBidPaise,
      endsAt: result.endsAt,
      bidCount: result.bidCount
    });

    res.status(201).json({
      success: true,
      message: result.bid.isProxyBid && result.bid.bidderId !== bidderId
        ? "Your bid was received, but an active proxy bid now leads the auction."
        : "Your bid was placed successfully.",
      bid: result.bid,
      currentBidPaise: result.currentBidPaise,
      endsAt: result.endsAt,
      bidCount: result.bidCount
    });
  })
);

export default router;
