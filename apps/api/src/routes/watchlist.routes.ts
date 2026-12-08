import { AuctionStatus } from "@prisma/client";
import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";

const router = Router();
router.use(requireAuth);

router.get("/", asyncHandler(async (req, res) => {
  const items = await prisma.watchlist.findMany({
    where: { userId: req.authUser!.id },
    include: { auction: { include: { category: { select: { name: true, slug: true } }, images: { orderBy: { sortOrder: "asc" }, take: 1 }, _count: { select: { bids: true } } } } },
    orderBy: { createdAt: "desc" }
  });
  res.json({ success: true, items });
}));

router.post("/:auctionId", asyncHandler(async (req, res) => {
  const auctionId = String(req.params.auctionId);
  const auction = await prisma.auction.findFirst({ where: { id: auctionId, status: { in: [AuctionStatus.LIVE, AuctionStatus.SCHEDULED] } }, select: { id: true } });
  if (!auction) throw new AppError("Auction not found.", 404);
  const item = await prisma.watchlist.upsert({ where: { userId_auctionId: { userId: req.authUser!.id, auctionId } }, create: { userId: req.authUser!.id, auctionId }, update: {} });
  res.json({ success: true, item });
}));

router.delete("/:auctionId", asyncHandler(async (req, res) => {
  await prisma.watchlist.deleteMany({ where: { userId: req.authUser!.id, auctionId: String(req.params.auctionId) } });
  res.json({ success: true });
}));

export default router;
