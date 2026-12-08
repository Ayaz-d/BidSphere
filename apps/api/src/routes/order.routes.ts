import { NotificationType, OrderStatus, PaymentStatus, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";

const router = Router();
router.use(requireAuth);

const orderInclude = {
  auction: { select: { id: true, title: true, slug: true, images: { orderBy: { sortOrder: "asc" as const }, take: 1 } } },
  buyer: { select: { id: true, name: true } },
  seller: { select: { id: true, name: true } },
  payment: { select: { id: true, amountPaise: true, status: true, provider: true, simulatedAt: true } }
};

router.get("/", asyncHandler(async (req, res) => {
  const userId = req.authUser!.id;
  const orders = await prisma.order.findMany({
    where: { OR: [{ buyerId: userId }, { sellerId: userId }] },
    include: orderInclude,
    orderBy: { createdAt: "desc" },
    take: 100
  });
  res.json({ success: true, orders });
}));

router.patch("/:id/address", asyncHandler(async (req, res) => {
  const parsed = z.object({
    name: z.string().trim().min(2).max(100),
    line1: z.string().trim().min(3).max(200),
    line2: z.string().trim().max(200).optional(),
    city: z.string().trim().min(2).max(100),
    region: z.string().trim().min(2).max(100),
    postalCode: z.string().trim().min(4).max(12),
    country: z.string().trim().min(2).max(80)
  }).safeParse(req.body);
  if (!parsed.success) throw new AppError("Provide a complete shipping address.", 400);
  const existing = await prisma.order.findFirst({ where: { id: String(req.params.id), buyerId: req.authUser!.id } });
  if (!existing) throw new AppError("Order not found.", 404);
  if (existing.status !== OrderStatus.PENDING) throw new AppError("Shipping details can only be changed before payment.", 409);
  const order = await prisma.order.update({ where: { id: existing.id }, data: { shippingAddress: parsed.data }, include: orderInclude });
  res.json({ success: true, order });
}));

router.post("/:id/pay", asyncHandler(async (req, res) => {
  const orderId = String(req.params.id);
  const buyerId = req.authUser!.id;
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Order" WHERE "id" = ${orderId} AND "buyerId" = ${buyerId} FOR UPDATE`);
    const order = await tx.order.findFirst({ where: { id: orderId, buyerId }, include: { payment: true } });
    if (!order) throw new AppError("Order not found.", 404);
    if (!order.shippingAddress) throw new AppError("Add a shipping address before simulated checkout.", 409);
    if (order.payment?.status === PaymentStatus.SUCCESS) return { orderId, sellerId: order.sellerId, unchanged: true };
    if (order.status !== OrderStatus.PENDING) throw new AppError("This order cannot be paid in its current status.", 409);

    const payment = order.payment
      ? await tx.payment.update({ where: { orderId }, data: { status: PaymentStatus.SUCCESS, simulatedAt: new Date(), reference: `SIM-${order.id}` } })
      : await tx.payment.create({ data: { orderId, amountPaise: order.amountPaise, status: PaymentStatus.SUCCESS, simulatedAt: new Date(), reference: `SIM-${order.id}` } });
    await tx.order.update({ where: { id: orderId }, data: { status: OrderStatus.CONFIRMED } });
    await tx.notification.create({
      data: { userId: order.sellerId, type: NotificationType.PAYMENT_UPDATE, title: "Simulated payment received", message: "The buyer completed the demo payment for an order.", data: { orderId, paymentId: payment.id } }
    });
    await tx.activityLog.create({ data: { actorId: buyerId, action: "SIMULATED_PAYMENT_SUCCEEDED", entity: "Payment", entityId: payment.id, metadata: { orderId, amountPaise: order.amountPaise } } });
    return { orderId, sellerId: order.sellerId, unchanged: false };
  });
  const order = await prisma.order.findUniqueOrThrow({ where: { id: result.orderId }, include: orderInclude });
  res.json({ success: true, message: result.unchanged ? "This simulated order is already paid." : "Simulated payment completed.", order });
}));

router.patch("/:id/ship", asyncHandler(async (req, res) => {
  const parsed = z.object({ trackingNumber: z.string().trim().min(3).max(100) }).safeParse(req.body);
  if (!parsed.success) throw new AppError("Provide a valid tracking reference.", 400);
  const id = String(req.params.id);
  const existing = await prisma.order.findFirst({ where: { id, sellerId: req.authUser!.id }, include: { payment: true } });
  if (!existing) throw new AppError("Order not found.", 404);
  if (existing.status !== OrderStatus.CONFIRMED || existing.payment?.status !== PaymentStatus.SUCCESS) throw new AppError("Only a paid order can be marked as shipped.", 409);
  const order = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({ where: { id }, data: { status: OrderStatus.SHIPPED, trackingNumber: parsed.data.trackingNumber }, include: orderInclude });
    await tx.notification.create({ data: { userId: existing.buyerId, type: NotificationType.ORDER_UPDATE, title: "Your item has shipped", message: "The seller marked your auction item as shipped.", data: { orderId: id } } });
    await tx.activityLog.create({ data: { actorId: req.authUser!.id, action: "ORDER_SHIPPED", entity: "Order", entityId: id } });
    return updated;
  });
  res.json({ success: true, order });
}));

router.patch("/:id/delivered", asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.order.findFirst({ where: { id, buyerId: req.authUser!.id } });
  if (!existing) throw new AppError("Order not found.", 404);
  if (existing.status !== OrderStatus.SHIPPED) throw new AppError("Only a shipped order can be marked delivered.", 409);
  const order = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({ where: { id }, data: { status: OrderStatus.DELIVERED }, include: orderInclude });
    await tx.notification.create({ data: { userId: existing.sellerId, type: NotificationType.ORDER_UPDATE, title: "Order delivered", message: "The buyer confirmed delivery.", data: { orderId: id } } });
    await tx.activityLog.create({ data: { actorId: req.authUser!.id, action: "ORDER_DELIVERED", entity: "Order", entityId: id } });
    return updated;
  });
  res.json({ success: true, order });
}));

export default router;
