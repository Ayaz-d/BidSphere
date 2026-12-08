import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { asyncHandler } from "../utils/async-handler";
import { AppError } from "../utils/app-error";

const router = Router();
router.use(requireAuth);

router.get("/", asyncHandler(async (req, res) => {
  const userId = req.authUser!.id;
  const [notifications, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.notification.count({ where: { userId, readAt: null } })
  ]);
  res.json({ success: true, notifications, unread });
}));

router.patch("/:id/read", asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const updated = await prisma.notification.updateMany({ where: { id, userId: req.authUser!.id, readAt: null }, data: { readAt: new Date() } });
  if (updated.count === 0) {
    const exists = await prisma.notification.findFirst({ where: { id, userId: req.authUser!.id }, select: { id: true } });
    if (!exists) throw new AppError("Notification not found.", 404);
  }
  res.json({ success: true });
}));

router.patch("/read-all", asyncHandler(async (req, res) => {
  const updated = await prisma.notification.updateMany({ where: { userId: req.authUser!.id, readAt: null }, data: { readAt: new Date() } });
  res.json({ success: true, updated: updated.count });
}));

export default router;
