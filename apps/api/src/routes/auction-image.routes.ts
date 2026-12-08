import { Router } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import { resolve, extname, basename } from "node:path";

import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { requireSeller } from "../middleware/seller.middleware";
import { asyncHandler } from "../utils/async-handler";

const router = Router();
const uploadDirectory = resolve(__dirname, "../../uploads");

const allowedMimeTypes: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 8,
  },
  fileFilter: (_req, file, callback) => {
    if (!allowedMimeTypes[file.mimetype]) {
      callback(new Error("Only JPEG, PNG and WebP images are allowed."));
      return;
    }
    callback(null, true);
  },
});

router.use(requireAuth, requireSeller);

// Upload multiple images to an existing seller draft.
router.post(
  "/:auctionId/images",
  upload.array("images", 8),
  asyncHandler(async (req, res) => {
    const auctionId = String(req.params.auctionId);
    const files = (req.files || []) as Express.Multer.File[];

    if (files.length === 0) {
      res.status(400).json({
        success: false,
        message: "Select at least one image.",
      });
      return;
    }

    const auction = await prisma.auction.findFirst({
      where: {
        id: auctionId,
        sellerId: req.authUser!.id,
      },
      select: {
        id: true,
        status: true,
      },
    });

    if (!auction) {
      res.status(404).json({
        success: false,
        message: "Auction not found.",
      });
      return;
    }

    if (!["DRAFT", "REJECTED"].includes(auction.status)) {
      res.status(400).json({
        success: false,
        message: "Images can only be changed on draft or rejected auctions.",
      });
      return;
    }

    const existingCount = await prisma.auctionImage.count({
      where: { auctionId },
    });

    if (existingCount + files.length > 8) {
      res.status(400).json({
        success: false,
        message: `An auction can have at most 8 images. You currently have ${existingCount}.`,
      });
      return;
    }

    await mkdir(uploadDirectory, { recursive: true });

    const savedFiles: string[] = [];
    const createdImages: Array<{
      auctionId: string;
      url: string;
      altText: string | null;
      sortOrder: number;
    }> = [];

    try {
      for (let index = 0; index < files.length; index++) {
        const file = files[index];
        const extension = allowedMimeTypes[file.mimetype];
        const filename = `${randomUUID()}${extension}`;
        const destination = resolve(uploadDirectory, filename);

        await writeFile(destination, file.buffer);
        savedFiles.push(destination);

        createdImages.push({
          auctionId,
          url: `/uploads/${filename}`,
          altText: file.originalname.slice(0, 250),
          sortOrder: existingCount + index,
        });
      }

      await prisma.auctionImage.createMany({
        data: createdImages,
      });
    } catch (error) {
      await Promise.all(
        savedFiles.map((filePath) =>
          unlink(filePath).catch(() => undefined)
        )
      );
      throw error;
    }

    const images = await prisma.auctionImage.findMany({
      where: { auctionId },
      orderBy: { sortOrder: "asc" },
    });

    res.status(201).json({
      success: true,
      message: `${files.length} image(s) uploaded successfully.`,
      images,
    });
  })
);

// Delete an image belonging to the seller's own draft.
router.delete(
  "/:auctionId/images/:imageId",
  asyncHandler(async (req, res) => {
    const auctionId = String(req.params.auctionId);
    const imageId = String(req.params.imageId);

    const auction = await prisma.auction.findFirst({
      where: {
        id: auctionId,
        sellerId: req.authUser!.id,
      },
      select: {
        id: true,
        status: true,
      },
    });

    if (!auction) {
      res.status(404).json({
        success: false,
        message: "Auction not found.",
      });
      return;
    }

    if (!["DRAFT", "REJECTED"].includes(auction.status)) {
      res.status(400).json({
        success: false,
        message: "Images can only be changed on draft or rejected auctions.",
      });
      return;
    }

    const image = await prisma.auctionImage.findFirst({
      where: {
        id: imageId,
        auctionId,
      },
    });

    if (!image) {
      res.status(404).json({
        success: false,
        message: "Image not found.",
      });
      return;
    }

    await prisma.auctionImage.delete({
      where: { id: image.id },
    });

    const filename = basename(image.url);

    if (filename === image.url.replace("/uploads/", "")) {
      await unlink(resolve(uploadDirectory, filename)).catch(() => undefined);
    }

    res.json({
      success: true,
      message: "Image deleted successfully.",
    });
  })
);

export default router;

