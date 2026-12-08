import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { AppError } from "../utils/app-error";
import { asyncHandler } from "../utils/async-handler";
import { requireAuth } from "../middleware/auth.middleware";

const router = Router();

const REFRESH_COOKIE = "bidsphere_refresh";
const REFRESH_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

router.use(cookieParser());

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(72)
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(72)
});

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

function createAccessToken(userId: string) {
  return jwt.sign(
    { sub: userId },
    env.JWT_ACCESS_SECRET,
    { expiresIn: 900 }
  );
}

function setRefreshCookie(res: Parameters<Router["post"]>[1] extends never ? never : any, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth",
    maxAge: REFRESH_DURATION_MS
  });
}

async function createSession(userId: string) {
  const refreshToken = randomBytes(48).toString("hex");

  await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_DURATION_MS)
    }
  });

  return {
    refreshToken,
    accessToken: createAccessToken(userId)
  };
}

function publicUser(user: {
  id: string;
  name: string;
  email: string;
  role: string;
  avatarUrl: string | null;
  isVerified: boolean;
  createdAt: Date;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    avatarUrl: user.avatarUrl,
    isVerified: user.isVerified,
    createdAt: user.createdAt
  };
}

router.post("/register", asyncHandler(async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);

  if (!parsed.success) {
    throw new AppError("Invalid registration details.", 400);
  }

  const name = parsed.data.name;
  const email = parsed.data.email.toLowerCase();
  const passwordHash = await bcrypt.hash(parsed.data.password, 12);

  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing) {
    throw new AppError("An account with this email already exists.", 409);
  }

  const user = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      role: "BUYER"
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      avatarUrl: true,
      isVerified: true,
      createdAt: true
    }
  });

  const session = await createSession(user.id);
  setRefreshCookie(res, session.refreshToken);

  res.status(201).json({
    success: true,
    message: "Account created successfully.",
    accessToken: session.accessToken,
    user: publicUser(user)
  });
}));

router.post("/login", asyncHandler(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);

  if (!parsed.success) {
    throw new AppError("Invalid email or password.", 400);
  }

  const email = parsed.data.email.toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email }
  });

  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    throw new AppError("Invalid email or password.", 401);
  }

  if (user.isSuspended) {
    throw new AppError("Your account has been suspended.", 403);
  }

  const session = await createSession(user.id);
  setRefreshCookie(res, session.refreshToken);

  res.status(200).json({
    success: true,
    message: "Login successful.",
    accessToken: session.accessToken,
    user: publicUser(user)
  });
}));

router.post("/refresh", asyncHandler(async (req, res) => {
  const oldToken = req.cookies?.[REFRESH_COOKIE];

  if (!oldToken || typeof oldToken !== "string") {
    throw new AppError("Refresh session missing.", 401);
  }

  const oldHash = hashToken(oldToken);

  const session = await prisma.session.findUnique({
    where: { tokenHash: oldHash },
    include: { user: true }
  });

  if (!session || session.expiresAt <= new Date()) {
    if (session) {
      await prisma.session.deleteMany({ where: { id: session.id } });
    }
    throw new AppError("Refresh session expired. Please log in again.", 401);
  }

  if (session.user.isSuspended) {
    await prisma.session.deleteMany({ where: { id: session.id } });
    throw new AppError("Account unavailable.", 403);
  }

  const refreshToken = randomBytes(48).toString("hex");

  await prisma.$transaction(async (tx) => {
    // Only one concurrent request can consume this refresh session.
    const consumed = await tx.session.deleteMany({
      where: {
        id: session.id,
        tokenHash: oldHash,
        expiresAt: { gt: new Date() }
      }
    });

    if (consumed.count !== 1) {
      throw new AppError(
        "Refresh session was already used. Please sign in again.",
        401
      );
    }

    await tx.session.create({
      data: {
        userId: session.userId,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_DURATION_MS)
      }
    });
  });

  setRefreshCookie(res, refreshToken);

  res.status(200).json({
    success: true,
    accessToken: createAccessToken(session.userId)
  });
}));

router.post("/logout", asyncHandler(async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];

  if (typeof token === "string") {
    await prisma.session.deleteMany({
      where: { tokenHash: hashToken(token) }
    });
  }

  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth"
  });

  res.status(200).json({
    success: true,
    message: "Logged out successfully."
  });
}));

router.get("/me", requireAuth, asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.authUser!.id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      avatarUrl: true,
      bio: true,
      phone: true,
      isVerified: true,
      createdAt: true
    }
  });

  if (!user) {
    throw new AppError("User not found.", 404);
  }

  res.status(200).json({
    success: true,
    user
  });
}));

export default router;

