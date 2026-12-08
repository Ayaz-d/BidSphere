import { AuctionStatus, NotificationType } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";

const router = Router();
router.use(requireAuth);

async function requireParticipant(conversationId: string, userId: string) {
  const membership = await prisma.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId } }, select: { id: true } });
  if (!membership) throw new AppError("Conversation not found.", 404);
}

router.get("/", asyncHandler(async (req, res) => {
  const userId = req.authUser!.id;
  const conversations = await prisma.conversation.findMany({
    where: { participants: { some: { userId } } },
    include: {
      participants: { where: { userId: { not: userId } }, select: { user: { select: { id: true, name: true } } } },
      messages: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, body: true, senderId: true, createdAt: true, readAt: true } }
    },
    orderBy: { updatedAt: "desc" },
    take: 100
  });
  res.json({ success: true, conversations });
}));

router.post("/open", asyncHandler(async (req, res) => {
  const parsed = z.object({ auctionId: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) throw new AppError("Choose an auction to message about.", 400);
  const userId = req.authUser!.id;
  const auction = await prisma.auction.findFirst({ where: { id: parsed.data.auctionId, status: { in: [AuctionStatus.SCHEDULED, AuctionStatus.LIVE, AuctionStatus.ENDED] } }, select: { id: true, sellerId: true } });
  if (!auction) throw new AppError("Auction not found.", 404);
  if (userId !== auction.sellerId) {
    const [bid, watch, order] = await Promise.all([
      prisma.bid.findFirst({ where: { auctionId: auction.id, bidderId: userId }, select: { id: true } }),
      prisma.watchlist.findUnique({ where: { userId_auctionId: { userId, auctionId: auction.id } }, select: { id: true } }),
      prisma.order.findFirst({ where: { auctionId: auction.id, buyerId: userId }, select: { id: true } })
    ]);
    if (!bid && !watch && !order) throw new AppError("Watch or bid on this auction before contacting its seller.", 403);
  }
  const otherUserId = userId === auction.sellerId ? (await prisma.bid.findFirst({ where: { auctionId: auction.id, bidderId: { not: userId } }, orderBy: { createdAt: "desc" }, select: { bidderId: true } }))?.bidderId : auction.sellerId;
  if (!otherUserId) throw new AppError("There is no bidder to contact yet.", 409);

  const possible = await prisma.conversation.findMany({
    where: { AND: [
      { participants: { some: { userId } } },
      { participants: { some: { userId: otherUserId } } }
    ] },
    include: { participants: { select: { userId: true } } },
    orderBy: { updatedAt: "desc" },
    take: 50
  });
  let conversation = possible.find((item) => item.participants.length === 2);
  if (!conversation) {
    conversation = await prisma.conversation.create({ data: { participants: { create: [{ userId }, { userId: otherUserId }] } }, include: { participants: { select: { userId: true } } } });
  }
  res.status(200).json({ success: true, conversationId: conversation.id });
}));

router.get("/:id/messages", asyncHandler(async (req, res) => {
  const conversationId = String(req.params.id);
  const userId = req.authUser!.id;
  await requireParticipant(conversationId, userId);
  await prisma.message.updateMany({ where: { conversationId, senderId: { not: userId }, readAt: null }, data: { readAt: new Date() } });
  const messages = await prisma.message.findMany({ where: { conversationId }, include: { sender: { select: { id: true, name: true } } }, orderBy: { createdAt: "desc" }, take: 100 });
  res.json({ success: true, messages: messages.reverse() });
}));

router.post("/:id/messages", asyncHandler(async (req, res) => {
  const parsed = z.object({ body: z.string().trim().min(1).max(4000) }).safeParse(req.body);
  if (!parsed.success) throw new AppError("Message must be between 1 and 4000 characters.", 400);
  const conversationId = String(req.params.id);
  const senderId = req.authUser!.id;
  const membership = await prisma.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId: senderId } }, select: { conversationId: true } });
  if (!membership) throw new AppError("Conversation not found.", 404);
  const recipient = await prisma.conversationParticipant.findFirst({ where: { conversationId, userId: { not: senderId } }, select: { userId: true } });
  if (!recipient) throw new AppError("Conversation recipient not found.", 404);
  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({ data: { conversationId, senderId, body: parsed.data.body }, include: { sender: { select: { id: true, name: true } } } });
    await tx.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
    await tx.notification.create({ data: { userId: recipient.userId, type: NotificationType.NEW_MESSAGE, title: "New message", message: "You received a new marketplace message.", data: { conversationId, messageId: created.id } } });
    return created;
  });
  res.status(201).json({ success: true, message });
}));

export default router;
