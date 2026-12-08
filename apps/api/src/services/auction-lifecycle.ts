import { AuctionStatus, NotificationType, PaymentStatus, Prisma } from "@prisma/client";
import type { Server } from "socket.io";
import { prisma } from "../lib/prisma";
import { chooseWinningBid } from "./auction-policy";
import { publishAuctionEvent } from "./auction-events";

const INTERVAL_MS = 5_000;

type LockedAuction = { id: string };

/** Runs idempotent status transitions. Conditional updates and row locks make
 * duplicate workers safe when the API is running in more than one process. */
export async function processAuctionLifecycle(io?: Server, now = new Date()) {
  const starting = await prisma.auction.findMany({
    where: {
      status: AuctionStatus.SCHEDULED,
      startsAt: { lte: now }
    },
    select: { id: true }
  });

  let activated = 0;
  for (const { id } of starting) {
    const changed = await prisma.auction.updateMany({
      where: {
        id,
        status: AuctionStatus.SCHEDULED,
        startsAt: { lte: now }
      },
      data: { status: AuctionStatus.LIVE }
    });
    if (changed.count === 1) {
      activated += 1;
      io?.to(`auction:${id}`).emit("auction:status", { auctionId: id, status: AuctionStatus.LIVE });
      publishAuctionEvent(id, "auction:status", { auctionId: id, status: AuctionStatus.LIVE });
    }
  }

  const closing = await prisma.auction.findMany({
    where: { status: AuctionStatus.LIVE, endsAt: { lte: now } },
    select: { id: true }
  });

  let closed = 0;
  for (const { id } of closing) {
    const result = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<LockedAuction[]>(Prisma.sql`
        SELECT "id" FROM "Auction" WHERE "id" = ${id} FOR UPDATE
      `);
      if (!rows.length) return null;

      const auction = await tx.auction.findUnique({ where: { id } });
      if (!auction || auction.status !== AuctionStatus.LIVE || auction.endsAt > now) return null;

      const candidateBids = await tx.bid.findMany({
        where: { auctionId: id, bidder: { isSuspended: false } },
        select: { bidderId: true, amountPaise: true, createdAt: true, id: true }
      });
      const highestBid = chooseWinningBid(candidateBids, auction.reservePricePaise);
      const hasMetReserve = !!highestBid;

      const changed = await tx.auction.updateMany({
        where: { id, status: AuctionStatus.LIVE, endsAt: { lte: now } },
        data: { status: AuctionStatus.ENDED, winnerId: hasMetReserve ? highestBid!.bidderId : null }
      });
      if (changed.count !== 1) return null;

      if (hasMetReserve && highestBid) {
        const order = await tx.order.create({
          data: {
            auctionId: id,
            buyerId: highestBid.bidderId,
            sellerId: auction.sellerId,
            amountPaise: highestBid.amountPaise
          }
        });
        await tx.payment.create({
          data: { orderId: order.id, amountPaise: highestBid.amountPaise, status: PaymentStatus.PENDING }
        });
        await tx.notification.create({
          data: {
            userId: highestBid.bidderId,
            type: NotificationType.AUCTION_WON,
            title: "You won the auction",
            message: `You won "${auction.title}". Complete the simulated checkout from your orders.`,
            data: { auctionId: id, orderId: order.id }
          }
        });
      }

      await tx.notification.create({
        data: {
          userId: auction.sellerId,
          type: NotificationType.ORDER_UPDATE,
          title: hasMetReserve ? "Your auction has ended" : "Auction ended without meeting reserve",
          message: hasMetReserve ? `"${auction.title}" ended with a winning bid.` : `"${auction.title}" ended without a qualifying winning bid.`,
          data: { auctionId: id, winnerId: hasMetReserve ? highestBid!.bidderId : null }
        }
      });
      await tx.activityLog.create({
        data: {
          action: "AUCTION_ENDED",
          entity: "Auction",
          entityId: id,
          metadata: { winnerId: hasMetReserve ? highestBid!.bidderId : null, winningAmountPaise: hasMetReserve ? highestBid!.amountPaise : null }
        }
      });
      return { winnerId: hasMetReserve ? highestBid!.bidderId : null };
    }, { timeout: 15_000 });

    if (result) {
      closed += 1;
      io?.to(`auction:${id}`).emit("auction:status", { auctionId: id, status: AuctionStatus.ENDED, winnerId: result.winnerId });
      publishAuctionEvent(id, "auction:status", { auctionId: id, status: AuctionStatus.ENDED, winnerId: result.winnerId });
    }
  }

  return { activated, closed };
}

export function startAuctionLifecycle(io?: Server) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await processAuctionLifecycle(io);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String(error.code) : "unknown";
      console.error(`Auction lifecycle processing failed (${code}).`);
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
