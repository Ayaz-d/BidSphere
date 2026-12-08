import { Router } from "express";
import { UserRole, PaymentStatus } from "@prisma/client";

import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { requireAdmin } from "../middleware/admin.middleware";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";

const router = Router();

router.use(requireAuth, requireAdmin);

// GET /api/admin-management/users
router.get("/users", asyncHandler(async (req, res) => {
  const search = String(req.query.search || "").trim();
  const role = String(req.query.role || "").toUpperCase();
  const status = String(req.query.status || "").toLowerCase();

  const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1);
  const limit = Math.min(50, Math.max(5, Number.parseInt(String(req.query.limit || "20"), 10) || 20));

  if (role && !Object.values(UserRole).includes(role as UserRole)) {
    throw new AppError("Invalid role filter.", 400);
  }

  if (status && !["active", "suspended"].includes(status)) {
    throw new AppError("Invalid account status filter.", 400);
  }

  const where: any = {};

  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } }
    ];
  }

  if (role) where.role = role;
  if (status) where.isSuspended = status === "suspended";

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isVerified: true,
        isSuspended: true,
        createdAt: true,
        _count: {
          select: {
            auctions: true,
            bids: true,
            ordersAsBuyer: true
          }
        }
      }
    })
  ]);

  res.json({
    success: true,
    users,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit))
    }
  });
}));

// PATCH /api/admin-management/users/:id/status
router.patch("/users/:id/status", asyncHandler(async (req, res) => {
  const userId = String(req.params.id);
  const suspended = req.body?.suspended;

  if (typeof suspended !== "boolean") {
    throw new AppError("Provide suspended as true or false.", 400);
  }

  if (userId === req.authUser!.id) {
    throw new AppError("You cannot suspend your own administrator account.", 403);
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isSuspended: true, name: true }
  });

  if (!target) throw new AppError("User not found.", 404);

  if (target.role === UserRole.ADMIN) {
    throw new AppError("Administrator accounts cannot be suspended here.", 403);
  }

  if (target.isSuspended === suspended) {
    return res.json({
      success: true,
      message: suspended ? "Account is already suspended." : "Account is already active."
    });
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { isSuspended: suspended }
    });

    // Revoke all refresh sessions immediately when suspending.
    if (suspended) {
      await tx.session.deleteMany({ where: { userId } });
    }

    await tx.activityLog.create({
      data: {
        actorId: req.authUser!.id,
        action: suspended ? "USER_SUSPENDED" : "USER_REACTIVATED",
        entity: "User",
        entityId: userId,
        metadata: {
          targetName: target.name,
          previousStatus: target.isSuspended ? "SUSPENDED" : "ACTIVE",
          newStatus: suspended ? "SUSPENDED" : "ACTIVE"
        }
      }
    });
  });

  res.json({
    success: true,
    message: suspended
      ? "User suspended and sessions revoked."
      : "User account reactivated."
  });
}));

// GET /api/admin-management/analytics
router.get("/analytics", asyncHandler(async (_req, res) => {
  const now = new Date();
  const since = new Date(now);
  since.setDate(since.getDate() - 13);
  since.setHours(0, 0, 0, 0);

  const [
    totalUsers,
    activeUsers,
    suspendedUsers,
    buyers,
    sellers,
    totalAuctions,
    liveAuctions,
    pendingAuctions,
    endedAuctions,
    totalBids,
    totalOrders,
    successfulPayments,
    recentUsers,
    recentAuctions,
    recentBids
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { isSuspended: false } }),
    prisma.user.count({ where: { isSuspended: true } }),
    prisma.user.count({ where: { role: UserRole.BUYER } }),
    prisma.user.count({ where: { role: UserRole.SELLER } }),
    prisma.auction.count(),
    prisma.auction.count({ where: { status: "LIVE" } }),
    prisma.auction.count({ where: { status: "PENDING_APPROVAL" } }),
    prisma.auction.count({ where: { status: "ENDED" } }),
    prisma.bid.count(),
    prisma.order.count(),
    prisma.payment.aggregate({
      where: { status: PaymentStatus.SUCCESS, provider: "SIMULATED" },
      _sum: { amountPaise: true },
      _count: { id: true }
    }),
    prisma.user.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true }
    }),
    prisma.auction.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true }
    }),
    prisma.bid.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true }
    })
  ]);

  const trend = Array.from({ length: 14 }, (_, index) => {
    const day = new Date(since);
    day.setDate(since.getDate() + index);
    const key = day.toISOString().slice(0, 10);

    const countForDay = (items: { createdAt: Date }[]) =>
      items.filter(item => item.createdAt.toISOString().slice(0, 10) === key).length;

    return {
      date: key,
      users: countForDay(recentUsers),
      auctions: countForDay(recentAuctions),
      bids: countForDay(recentBids)
    };
  });

  res.json({
    success: true,
    metrics: {
      users: {
        total: totalUsers,
        active: activeUsers,
        suspended: suspendedUsers,
        buyers,
        sellers
      },
      auctions: {
        total: totalAuctions,
        live: liveAuctions,
        pending: pendingAuctions,
        ended: endedAuctions
      },
      bids: { total: totalBids },
      orders: { total: totalOrders },
      simulatedPayments: {
        successfulCount: successfulPayments._count.id,
        grossAmountPaise: successfulPayments._sum.amountPaise || 0
      }
    },
    trend
  });
}));

export default router;