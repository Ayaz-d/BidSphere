import { EventEmitter } from "node:events";

export const auctionEvents = new EventEmitter();
auctionEvents.setMaxListeners(0);

export function publishAuctionEvent(auctionId: string, event: "auction:bid" | "auction:status", payload: unknown) {
  auctionEvents.emit(`${auctionId}:${event}`, payload);
}
