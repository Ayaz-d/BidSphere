import { Router } from "express";
import healthRoutes from "./health.routes";
import authRoutes from "./auth.routes";
import auctionRoutes from "./auction.routes";
import bidRoutes from "./bid.routes";
import auctionImageRoutes from "./auction-image.routes";
import adminRoutes from "./admin.routes";
import adminManagementRoutes from "./admin-management.routes";
import adminCatalogRoutes from "./admin-catalog.routes";
import orderRoutes from "./order.routes";
import notificationRoutes from "./notification.routes";
import reportRoutes from "./report.routes";
import proxyBidRoutes from "./proxy-bid.routes";
import watchlistRoutes from "./watchlist.routes";
import conversationRoutes from "./conversation.routes";

const router = Router();

router.use("/health", healthRoutes);
router.use("/auth", authRoutes);
router.use("/auctions", auctionRoutes);
router.use("/auctions", bidRoutes);
router.use("/auctions", proxyBidRoutes);
router.use("/auctions/seller/auctions", auctionImageRoutes);
router.use("/admin", adminRoutes);
router.use("/admin-management", adminManagementRoutes);
router.use("/admin-catalog", adminCatalogRoutes);
router.use("/orders", orderRoutes);
router.use("/notifications", notificationRoutes);
router.use("/reports", reportRoutes);
router.use("/watchlist", watchlistRoutes);
router.use("/conversations", conversationRoutes);

export default router;
