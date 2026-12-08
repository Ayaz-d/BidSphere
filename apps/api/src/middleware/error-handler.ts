import type { ErrorRequestHandler } from "express";
import { AppError } from "../utils/app-error";
import { env } from "../config/env";

export const errorHandler: ErrorRequestHandler = (
  error,
  _req,
  res,
  _next
) => {
  const statusCode =
    error instanceof AppError ? error.statusCode : 500;

  const message =
    error instanceof AppError
      ? error.message
      : "Internal server error";

  if (statusCode >= 500) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "unknown";
    console.error(`API request failed (${code}).`);
  }

  res.status(statusCode).json({
    success: false,
    error: {
      message,
      ...(env.NODE_ENV !== "production" &&
        error instanceof Error
        ? { name: error.name }
        : {})
    }
  });
};
