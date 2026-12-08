import type { RequestHandler } from "express";
import { UserRole } from "@prisma/client";
import { AppError } from "../utils/app-error";

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.authUser) {
    return next(new AppError("Authentication required.", 401));
  }

  if (req.authUser.role !== UserRole.ADMIN) {
    return next(new AppError("Administrator access is required.", 403));
  }

  next();
};
