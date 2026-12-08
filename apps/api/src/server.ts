import { createServer } from "node:http";
import { Server } from "socket.io";
import { AuctionStatus } from "@prisma/client";

import app from "./app";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { startAuctionLifecycle } from "./services/auction-lifecycle";

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: env.WEB_ORIGIN,
    credentials: true
  }
});

app.set("io", io);
const stopAuctionLifecycle = startAuctionLifecycle(io);

io.on("connection", (socket) => {
  console.log(`Socket connected: ${socket.id}`);

  socket.on("auction:join", (auctionId: unknown) => {
    if (
      typeof auctionId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(auctionId)
    ) {
      return;
    }

    void prisma.auction.findFirst({
      where: {
        id: auctionId,
        status: AuctionStatus.LIVE
      },
      select: { id: true }
    }).then((auction) => {
      if (auction) {
        void socket.join(`auction:${auction.id}`);
      }
    }).catch(() => undefined);
  });

  socket.on("auction:leave", (auctionId: unknown) => {
    if (
      typeof auctionId === "string" &&
      /^[a-zA-Z0-9_-]{1,64}$/.test(auctionId)
    ) {
      void socket.leave(`auction:${auctionId}`);
    }
  });

  socket.on("disconnect", () => {
    console.log(`Socket disconnected: ${socket.id}`);
  });
});

httpServer.listen(env.API_PORT, "0.0.0.0", () => {
  console.log("-------------------------------------");
  console.log("       BidSphere API started");
  console.log("-------------------------------------");
  console.log(`API:      http://localhost:${env.API_PORT}`);
  console.log(`Health:   http://localhost:${env.API_PORT}/api/health`);
  console.log(`Database: http://localhost:${env.API_PORT}/api/health/database`);
  console.log(`Swagger:  http://localhost:${env.API_PORT}/api/docs`);
  console.log("-------------------------------------");
});

const shutdown = async (signal: string) => {
  console.log(`${signal} received. Shutting down BidSphere API...`);

  httpServer.close(async () => {
    stopAuctionLifecycle();
    io.close();

    await prisma.$disconnect();

    console.log("BidSphere API shut down successfully.");
    process.exit(0);
  });
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
