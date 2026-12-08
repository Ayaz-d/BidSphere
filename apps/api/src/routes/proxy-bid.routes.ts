import { AuctionStatus, NotificationType, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import type { Server } from "socket.io";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";
import { publishAuctionEvent } from "../services/auction-events";
import { resolveProxyCompetition } from "../services/auction-policy";

const router = Router();
const schema = z.object({ maxBidPaise: z.number().int().positive().max(2_000_000_000) });
type LockedAuction = { id: string; sellerId: string; status: string; startsAt: Date; endsAt: Date; currentBidPaise: number; bidIncrementPaise: number; antiSnipeWindowSeconds: number; antiSnipeExtensionSeconds: number };

router.post("/:auctionId/proxy-bids", requireAuth, asyncHandler(async (req, res) => {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new AppError("Provide a valid maximum bid in paise.", 400);
  const auctionId = String(req.params.auctionId);
  const bidderId = req.authUser!.id;
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<LockedAuction[]>(Prisma.sql`
      SELECT "id", "sellerId", "status", "startsAt", "endsAt", "currentBidPaise", "bidIncrementPaise", "antiSnipeWindowSeconds", "antiSnipeExtensionSeconds"
      FROM "Auction" WHERE "id" = ${auctionId} FOR UPDATE
    `);
    const auction = rows[0];
    if (!auction) throw new AppError("Auction not found.", 404);
    if (auction.sellerId === bidderId) throw new AppError("You cannot bid on your own auction.", 403);
    if (auction.status !== AuctionStatus.LIVE || auction.startsAt > now || auction.endsAt <= now) throw new AppError("This auction is not currently accepting bids.", 409);

    const previousBid = await tx.bid.findFirst({ where: { auctionId }, orderBy: [{ amountPaise: "desc" }, { createdAt: "asc" }], select: { bidderId: true, amountPaise: true, createdAt: true } });
    const minimum = auction.currentBidPaise + (previousBid?.bidderId === bidderId ? 0 : auction.bidIncrementPaise);
    if (parsed.data.maxBidPaise < minimum) throw new AppError(`Your maximum must be at least ${minimum} paise.`, 400);

    const autoBid = await tx.autoBid.upsert({
      where: { auctionId_userId: { auctionId, userId: bidderId } },
      create: { auctionId, userId: bidderId, maxBidPaise: parsed.data.maxBidPaise },
      update: { maxBidPaise: parsed.data.maxBidPaise },
      select: { userId: true, maxBidPaise: true, createdAt: true }
    });
    const configured = await tx.autoBid.findMany({ where: { auctionId, user: { isSuspended: false } }, select: { userId: true, maxBidPaise: true, createdAt: true } });
    const candidates = new Map(configured.map((candidate) => [candidate.userId, { ...candidate, isLeader: candidate.userId === previousBid?.bidderId }]));
    if (previousBid) {
      const current = candidates.get(previousBid.bidderId);
      candidates.set(previousBid.bidderId, {
        userId: previousBid.bidderId,
        maxBidPaise: Math.max(previousBid.amountPaise, current?.maxBidPaise || 0),
        createdAt: previousBid.createdAt,
        isLeader: true
      });
    }
    candidates.set(autoBid.userId, { ...candidates.get(autoBid.userId)!, isLeader: autoBid.userId === previousBid?.bidderId });
    const outcome = resolveProxyCompetition([...candidates.values()], auction.currentBidPaise, auction.bidIncrementPaise)!;
    const winner = outcome.winner;
    const currentBidPaise = outcome.currentBidPaise;
    let endsAt = auction.endsAt;
    if (currentBidPaise > auction.currentBidPaise && (endsAt.getTime() - now.getTime()) / 1000 <= auction.antiSnipeWindowSeconds) {
      endsAt = new Date(endsAt.getTime() + auction.antiSnipeExtensionSeconds * 1000);
    }

    let bidId: string | null = null;
    if (currentBidPaise > auction.currentBidPaise) {
      const bid = await tx.bid.create({ data: { auctionId, bidderId: winner.userId, amountPaise: currentBidPaise, isProxyBid: true } });
      bidId = bid.id;
      await tx.auction.update({ where: { id: auctionId }, data: { currentBidPaise, endsAt } });
      await tx.notification.create({ data: { userId: auction.sellerId, type: NotificationType.BID_PLACED, title: "New bid received", message: "A bidder placed a proxy bid on your auction.", data: { auctionId, bidId, amountPaise: currentBidPaise } } });
      if (previousBid && previousBid.bidderId !== winner.userId) {
        await tx.notification.create({ data: { userId: previousBid.bidderId, type: NotificationType.OUTBID, title: "You have been outbid", message: "Another bidder's maximum is higher than yours.", data: { auctionId, bidId, amountPaise: currentBidPaise } } });
      }
      await tx.activityLog.create({ data: { actorId: bidderId, action: "PROXY_BID_PLACED", entity: "Bid", entityId: bidId, metadata: { auctionId, amountPaise: currentBidPaise, isProxyBid: true } } });
    }
    return { currentBidPaise, endsAt, winnerId: winner.userId, bidId, bidCount: await tx.bid.count({ where: { auctionId } }) };
  }, { timeout: 15_000 });

  const io = req.app.get("io") as Server | undefined;
  io?.to(`auction:${auctionId}`).emit("auction:bid", { auctionId, ...result, bid: null });
  publishAuctionEvent(auctionId, "auction:bid", { auctionId, ...result, bid: null });
  res.json({ success: true, message: "Your maximum bid is active. It remains private.", currentBidPaise: result.currentBidPaise, endsAt: result.endsAt, bidCount: result.bidCount });
}));

export default router;
