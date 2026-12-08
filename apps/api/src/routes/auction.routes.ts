import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z, ZodError } from "zod";
import { AuctionStatus, UserRole } from "@prisma/client";

import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { requireSeller } from "../middleware/seller.middleware";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";
import { auctionEvents } from "../services/auction-events";

const router = Router();

const auctionInputSchema = z.object({
  title: z.string().trim().min(8).max(120),
  description: z.string().trim().min(40).max(5000),
  condition: z.string().trim().min(2).max(40),
  categoryId: z.string().min(1),
  startingPricePaise: z.number().int().positive().max(2_000_000_000),
  reservePricePaise: z.number().int().positive().max(2_000_000_000).nullable().optional(),
  bidIncrementPaise: z.number().int().positive().max(100_000_000),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date()
}).superRefine((data, ctx) => {
  if (data.endsAt <= data.startsAt) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endsAt"],
      message: "Auction end time must be after its start time."
    });
  }

  if (
    data.reservePricePaise != null &&
    data.reservePricePaise < data.startingPricePaise
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["reservePricePaise"],
      message: "Reserve price cannot be lower than the starting price."
    });
  }
});

function parseAuctionBody(body: unknown) {
  try {
    return auctionInputSchema.parse(body);
  } catch (error) {
    if (error instanceof ZodError) {
      const firstIssue = error.issues[0];
      throw new AppError(firstIssue?.message || "Invalid auction details.", 400);
    }
    throw error;
  }
}

function makeSlug(title: string) {
  const base = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70) || "auction";

  return `${base}-${randomUUID().slice(0, 8)}`;
}

const auctionInclude = {
  category: {
    select: { id: true, name: true, slug: true }
  },
  images: {
    orderBy: { sortOrder: "asc" as const }
  },
  _count: {
    select: { bids: true }
  }
};

const publicAuctionInclude = {
  seller: { select: { id: true, name: true } },
  category: { select: { id: true, name: true, slug: true } },
  images: { orderBy: { sortOrder: "asc" as const } },
  _count: { select: { bids: true, watchlists: true } }
};

function validateSubmissionDates(startsAt: Date, endsAt: Date) {
  const now = new Date();

  if (startsAt <= now) {
    throw new AppError("Choose a future auction start time before submitting.", 400);
  }

  if (endsAt <= startsAt) {
    throw new AppError("Auction end time must be after its start time.", 400);
  }
}

// Public: active categories for the auction wizard.
router.get(
  "/categories",
  asyncHandler(async (_req, res) => {
    const categories = await prisma.category.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        imageUrl: true
      }
    });

    res.json({ success: true, categories });
  })
);

// Public marketplace listings. Proxy ceilings and account details are never selected.
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || "").trim().slice(0, 100);
    const category = String(req.query.category || "").trim();
    const statusFilter = String(req.query.status || "").toUpperCase();
    const sort = String(req.query.sort || "ending");
    const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1);
    const limit = Math.min(48, Math.max(1, Number.parseInt(String(req.query.limit || "24"), 10) || 24));
    if (statusFilter && statusFilter !== AuctionStatus.LIVE && statusFilter !== AuctionStatus.SCHEDULED) {
      throw new AppError("Choose LIVE or SCHEDULED status.", 400);
    }
    const where: any = {
      status: statusFilter || { in: [AuctionStatus.LIVE, AuctionStatus.SCHEDULED] }
    };
    const orderBy: any = {
      ending: [{ endsAt: "asc" }, { id: "asc" }],
      newest: [{ createdAt: "desc" }, { id: "asc" }],
      price_asc: [{ currentBidPaise: "asc" }, { id: "asc" }],
      price_desc: [{ currentBidPaise: "desc" }, { id: "asc" }],
      most_bids: [{ bids: { _count: "desc" } }, { id: "asc" }]
    }[sort];
    if (!orderBy) throw new AppError("Invalid auction sort order.", 400);
    if (search) where.OR = [
      { title: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } },
      { category: { name: { contains: search, mode: "insensitive" } } }
    ];
    if (category) where.category = { slug: category };

    const [auctions, total, categories] = await Promise.all([
      prisma.auction.findMany({
        where,
        include: publicAuctionInclude,
        orderBy,
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.auction.count({ where }),
      prisma.category.findMany({ where: { isActive: true }, select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } })
    ]);
    res.json({ success: true, auctions, categories, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
  })
);

// Public auction detail by id or slug. Unapproved and cancelled listings remain private.
router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const where = { OR: [{ id }, { slug: id }], status: { in: [AuctionStatus.SCHEDULED, AuctionStatus.LIVE, AuctionStatus.ENDED] } };
    const found = await prisma.auction.findFirst({ where, select: { id: true } });
    if (!found) throw new AppError("Auction not found.", 404);
    if ((await prisma.auction.findUnique({ where: { id: found.id }, select: { status: true } }))?.status !== AuctionStatus.ENDED) {
      await prisma.auction.update({ where: { id: found.id }, data: { viewCount: { increment: 1 } } });
    }
    const auction = await prisma.auction.findFirst({
      where,
      include: {
        ...publicAuctionInclude,
        winner: { select: { id: true, name: true } }
      }
    });
    res.json({ success: true, auction });
  })
);

router.get("/:id/events", asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const auction = await prisma.auction.findFirst({ where: { OR: [{ id }, { slug: id }], status: { in: [AuctionStatus.SCHEDULED, AuctionStatus.LIVE, AuctionStatus.ENDED] } }, select: { id: true } });
  if (!auction) throw new AppError("Auction not found.", 404);
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  res.write(`event: connected\ndata: ${JSON.stringify({ auctionId: auction.id })}\n\n`);
  const bidEvent = (payload: unknown) => res.write(`event: auction:bid\ndata: ${JSON.stringify(payload)}\n\n`);
  const statusEvent = (payload: unknown) => res.write(`event: auction:status\ndata: ${JSON.stringify(payload)}\n\n`);
  const bidKey = `${auction.id}:auction:bid`;
  const statusKey = `${auction.id}:auction:status`;
  auctionEvents.on(bidKey, bidEvent);
  auctionEvents.on(statusKey, statusEvent);
  const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 20_000);
  req.on("close", () => {
    clearInterval(keepAlive);
    auctionEvents.off(bidKey, bidEvent);
    auctionEvents.off(statusKey, statusEvent);
  });
}));

// A logged-in buyer can become a seller.
// This endpoint can never grant ADMIN access.
router.post(
  "/seller/activate",
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, isSuspended: true }
    });

    if (!user || user.isSuspended) {
      throw new AppError("Account unavailable.", 403);
    }

    if (user.role === UserRole.ADMIN) {
      return res.json({
        success: true,
        message: "Administrator accounts already have seller permissions.",
        role: user.role
      });
    }

    if (user.role === UserRole.SELLER) {
      return res.json({
        success: true,
        message: "Your seller account is already active.",
        role: user.role
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const seller = await tx.user.update({
        where: { id: userId },
        data: { role: UserRole.SELLER },
        select: {
          id: true,
          name: true,
          email: true,
          role: true
        }
      });

      await tx.activityLog.create({
        data: {
          actorId: userId,
          action: "SELLER_ACCOUNT_ACTIVATED",
          entity: "User",
          entityId: userId
        }
      });

      return seller;
    });

    res.status(200).json({
      success: true,
      message: "Your seller account is now active.",
      user: updated
    });
  })
);

// All routes below require an authenticated seller.
router.use("/seller", requireAuth, requireSeller);

// Seller dashboard: own auctions only.
router.get(
  "/seller/auctions",
  asyncHandler(async (req, res) => {
    const auctions = await prisma.auction.findMany({
      where: { sellerId: req.authUser!.id },
      include: auctionInclude,
      orderBy: { updatedAt: "desc" }
    });

    res.json({ success: true, auctions });
  })
);

// Create a draft auction.
router.post(
  "/seller/auctions",
  asyncHandler(async (req, res) => {
    const data = parseAuctionBody(req.body);
    const sellerId = req.authUser!.id;

    const category = await prisma.category.findFirst({
      where: { id: data.categoryId, isActive: true },
      select: { id: true }
    });

    if (!category) {
      throw new AppError("Choose a valid active category.", 400);
    }

    const auction = await prisma.$transaction(async (tx) => {
      const created = await tx.auction.create({
        data: {
          title: data.title,
          slug: makeSlug(data.title),
          description: data.description,
          condition: data.condition,
          startingPricePaise: data.startingPricePaise,
          currentBidPaise: data.startingPricePaise,
          reservePricePaise: data.reservePricePaise ?? null,
          bidIncrementPaise: data.bidIncrementPaise,
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          originalEndsAt: data.endsAt,
          status: AuctionStatus.DRAFT,
          sellerId,
          categoryId: data.categoryId
        },
        include: auctionInclude
      });

      await tx.activityLog.create({
        data: {
          actorId: sellerId,
          action: "AUCTION_DRAFT_CREATED",
          entity: "Auction",
          entityId: created.id
        }
      });

      return created;
    });

    res.status(201).json({
      success: true,
      message: "Auction draft created.",
      auction
    });
  })
);

// Edit a seller's own draft or rejected auction.
// Listings with bids cannot be edited through this endpoint.
router.patch(
  "/seller/auctions/:id",
  asyncHandler(async (req, res) => {
    const data = parseAuctionBody(req.body);
    const sellerId = req.authUser!.id;
    const auctionId = String(req.params.id);

    const existing = await prisma.auction.findFirst({
      where: { id: auctionId, sellerId },

    });

    if (!existing) {
      throw new AppError("Auction not found.", 404);
    }

    if (
      existing.status !== AuctionStatus.DRAFT &&
      existing.status !== AuctionStatus.REJECTED
    ) {
      throw new AppError("Only draft or rejected auctions can be edited.", 409);
    }

    const bidCount = await prisma.bid.count({ where: { auctionId: existing.id } });
    if (bidCount > 0) {
      throw new AppError("An auction with bids cannot be edited.", 409);
    }

    const category = await prisma.category.findFirst({
      where: { id: data.categoryId, isActive: true },
      select: { id: true }
    });

    if (!category) {
      throw new AppError("Choose a valid active category.", 400);
    }

    const auction = await prisma.$transaction(async (tx) => {
      const updated = await tx.auction.update({
        where: { id: existing.id },
        data: {
          title: data.title,
          slug: makeSlug(data.title),
          description: data.description,
          condition: data.condition,
          startingPricePaise: data.startingPricePaise,
          currentBidPaise: data.startingPricePaise,
          reservePricePaise: data.reservePricePaise ?? null,
          bidIncrementPaise: data.bidIncrementPaise,
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          originalEndsAt: data.endsAt,
          status: AuctionStatus.DRAFT,
          rejectionReason: null
        },
        include: auctionInclude
      });

      await tx.activityLog.create({
        data: {
          actorId: sellerId,
          action: "AUCTION_DRAFT_UPDATED",
          entity: "Auction",
          entityId: existing.id
        }
      });

      return updated;
    });

    res.json({
      success: true,
      message: "Auction draft updated.",
      auction
    });
  })
);

// Submit a complete draft for mandatory admin approval.
router.post(
  "/seller/auctions/:id/submit",
  asyncHandler(async (req, res) => {
    const sellerId = req.authUser!.id;
    const auctionId = String(req.params.id);

    const existing = await prisma.auction.findFirst({
      where: { id: auctionId, sellerId },

    });

    if (!existing) {
      throw new AppError("Auction not found.", 404);
    }

    if (
      existing.status !== AuctionStatus.DRAFT &&
      existing.status !== AuctionStatus.REJECTED
    ) {
      throw new AppError("This auction cannot be submitted in its current status.", 409);
    }

    const bidCount = await prisma.bid.count({ where: { auctionId: existing.id } });
    if (bidCount > 0) {
      throw new AppError("An auction with bids cannot be resubmitted.", 409);
    }

    validateSubmissionDates(existing.startsAt, existing.endsAt);

    const updated = await prisma.$transaction(async (tx) => {
      const submitted = await tx.auction.update({
        where: { id: existing.id },
        data: {
          status: AuctionStatus.PENDING_APPROVAL,
          rejectionReason: null
        },
        include: auctionInclude
      });

      await tx.activityLog.create({
        data: {
          actorId: sellerId,
          action: "AUCTION_SUBMITTED_FOR_APPROVAL",
          entity: "Auction",
          entityId: existing.id
        }
      });

      return submitted;
    });

    res.json({
      success: true,
      message: "Auction submitted. It will remain hidden until an administrator approves it.",
      auction: updated
    });
  })
);

export default router;

