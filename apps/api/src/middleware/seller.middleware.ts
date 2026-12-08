import type { RequestHandler } from "express";
import { UserRole } from "@prisma/client";
import { AppError } from "../utils/app-error";

export const requireSeller: RequestHandler = (req, _res, next) => {
  if (!req.authUser) {
    return next(new AppError("Authentication required.", 401));
  }

  if (req.authUser.role !== UserRole.SELLER && req.authUser.role !== UserRole.ADMIN) {
    return next(new AppError("A seller account is required.", 403));
  }

  next();
};
