export type UserRole = "BUYER" | "SELLER" | "ADMIN";

export type AuctionStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "SCHEDULED"
  | "LIVE"
  | "ENDED"
  | "CANCELLED";

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

export interface AuctionSummary {
  id: string;
  title: string;
  currentBid: number;
  startingBid: number;
  status: AuctionStatus;
  endsAt: string;
}