import { Router } from "express";
import { prisma } from "../lib/prisma";

const router = Router();

router.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    application: "BidSphere API",
    status: "healthy",
    timestamp: new Date().toISOString()
  });
});

router.get("/database", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    res.status(200).json({
      success: true,
      database: "connected",
      timestamp: new Date().toISOString()
    });
  } catch {
    console.error("Database health check failed.");

    res.status(503).json({
      success: false,
      database: "unavailable",
      message: "Database connection failed"
    });
  }
});

export default router;
