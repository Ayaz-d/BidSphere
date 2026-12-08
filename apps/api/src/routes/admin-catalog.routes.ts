import { Router } from "express";
import { AuctionStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { requireAdmin } from "../middleware/admin.middleware";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";

const router = Router();
router.use(requireAuth, requireAdmin);

const auctionInclude = {
  seller: { select: { id: true, name: true, email: true, isSuspended: true } },
  category: { select: { id: true, name: true, slug: true } },
  images: { orderBy: { sortOrder: "asc" as const } },
  _count: { select: { bids: true, reports: true } }
};

function slugify(value: string) {
  return value.toLowerCase().trim()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70);
}

// All auctions, searchable and filterable.
router.get("/auctions", asyncHandler(async (req, res) => {
  const search = String(req.query.search || "").trim();
  const status = String(req.query.status || "");
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));

  const allowedStatuses = Object.values(AuctionStatus);
  if (status && !allowedStatuses.includes(status as AuctionStatus)) {
    throw new AppError("Invalid auction status filter.", 400);
  }

  const where: any = {};
  if (status) where.status = status;
  if (search) {
    where.OR = [
      { title: { contains: search, mode: "insensitive" } },
      { slug: { contains: search, mode: "insensitive" } },
      { seller: { name: { contains: search, mode: "insensitive" } } },
      { seller: { email: { contains: search, mode: "insensitive" } } },
      { category: { name: { contains: search, mode: "insensitive" } } },
      { category: { slug: { contains: search, mode: "insensitive" } } }
    ];
  }

  const [auctions, total] = await prisma.$transaction([
    prisma.auction.findMany({
      where,
      include: auctionInclude,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * limit,
      take: limit
    }),
    prisma.auction.count({ where })
  ]);

  res.json({
    success: true,
    auctions,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) }
  });
}));

// Cancel a listing without deleting its history.
router.patch("/auctions/:id/moderate", asyncHandler(async (req, res) => {
  const parsed = z.object({
    action: z.literal("CANCEL"),
    reason: z.string().trim().min(10).max(1000)
  }).safeParse(req.body);

  if (!parsed.success) throw new AppError("Provide a moderation reason of at least 10 characters.", 400);

  const id = String(req.params.id);
  const existing = await prisma.auction.findUnique({
    where: { id },
    include: { order: true }
  });

  if (!existing) throw new AppError("Auction not found.", 404);
  if (existing.status === AuctionStatus.CANCELLED) {
    throw new AppError("This auction is already cancelled.", 409);
  }
  if (existing.order) {
    throw new AppError("This auction has an order. Resolve the order before moderation.", 409);
  }

  const adminId = req.authUser!.id;

  const auction = await prisma.$transaction(async (tx) => {
    const updated = await tx.auction.update({
      where: { id },
      data: {
        status: AuctionStatus.CANCELLED,
        rejectionReason: `Admin moderation: ${parsed.data.reason}`
      },
      include: auctionInclude
    });

    await tx.activityLog.create({
      data: {
        actorId: adminId,
        action: "AUCTION_MODERATED_CANCELLED",
        entity: "Auction",
        entityId: id,
        metadata: { reason: parsed.data.reason, previousStatus: existing.status }
      }
    });

    await tx.notification.create({
      data: {
        userId: existing.sellerId,
        type: "SYSTEM",
        title: "Auction listing moderated",
        message: `Your listing "${existing.title}" was cancelled by an administrator. Reason: ${parsed.data.reason}`,
        data: { auctionId: id }
      }
    });

    return updated;
  });

  res.json({ success: true, message: "Auction cancelled and seller notified.", auction });
}));

// Category list and auction counts.
router.get("/categories", asyncHandler(async (_req, res) => {
  const categories = await prisma.category.findMany({
    include: { _count: { select: { auctions: true } } },
    orderBy: { name: "asc" }
  });

  res.json({ success: true, categories });
}));

const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  isActive: z.boolean().optional()
});

router.post("/categories", asyncHandler(async (req, res) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) throw new AppError("Enter a valid category name and details.", 400);

  const slug = slugify(parsed.data.name);
  if (!slug) throw new AppError("Category name must contain letters or numbers.", 400);

  const existing = await prisma.category.findFirst({
    where: { OR: [{ name: { equals: parsed.data.name, mode: "insensitive" } }, { slug }] }
  });
  if (existing) throw new AppError("A category with this name already exists.", 409);

  const category = await prisma.$transaction(async (tx) => {
    const created = await tx.category.create({
      data: {
        name: parsed.data.name,
        slug,
        description: parsed.data.description || null,
        imageUrl: parsed.data.imageUrl || null,
        isActive: parsed.data.isActive ?? true
      }
    });

    await tx.activityLog.create({
      data: {
        actorId: req.authUser!.id,
        action: "CATEGORY_CREATED",
        entity: "Category",
        entityId: created.id
      }
    });
    return created;
  });

  res.status(201).json({ success: true, category });
}));

router.patch("/categories/:id", asyncHandler(async (req, res) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) throw new AppError("Enter valid category details.", 400);

  const id = String(req.params.id);
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) throw new AppError("Category not found.", 404);

  const slug = slugify(parsed.data.name);
  if (!slug) throw new AppError("Invalid category name.", 400);

  const duplicate = await prisma.category.findFirst({
    where: {
      id: { not: id },
      OR: [
        { name: { equals: parsed.data.name, mode: "insensitive" } },
        { slug }
      ]
    }
  });
  if (duplicate) throw new AppError("Another category already uses that name.", 409);

  const category = await prisma.$transaction(async (tx) => {
    const updated = await tx.category.update({
      where: { id },
      data: {
        name: parsed.data.name,
        slug,
        description: parsed.data.description || null,
        imageUrl: parsed.data.imageUrl || null,
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {})
      }
    });

    await tx.activityLog.create({
      data: {
        actorId: req.authUser!.id,
        action: parsed.data.isActive === false ? "CATEGORY_DEACTIVATED" :
          parsed.data.isActive === true ? "CATEGORY_ACTIVATED" : "CATEGORY_UPDATED",
        entity: "Category",
        entityId: id
      }
    });
    return updated;
  });

  res.json({ success: true, category });
}));

export default router;

