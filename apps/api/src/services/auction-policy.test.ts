import assert from "node:assert/strict";
import test from "node:test";
import { chooseWinningBid, getApprovalStatus, resolveProxyCompetition } from "./auction-policy";

const now = new Date("2026-12-07T12:00:00.000Z");

test("approval schedules future auctions and activates already-started auctions", () => {
  assert.equal(getApprovalStatus(new Date("2026-12-08T12:00:00Z"), new Date("2026-12-09T12:00:00Z"), now), "SCHEDULED");
  assert.equal(getApprovalStatus(new Date("2026-12-06T12:00:00Z"), new Date("2026-12-09T12:00:00Z"), now), "LIVE");
});

test("approval rejects auctions whose end time has passed", () => {
  assert.equal(getApprovalStatus(new Date("2026-12-01T12:00:00Z"), now, now), null);
});

test("winner selection uses highest eligible bid and respects the reserve", () => {
  const bids = [
    { id: "first", bidderId: "buyer-a", amountPaise: 1500, createdAt: new Date("2026-12-07T11:00:00Z") },
    { id: "second", bidderId: "buyer-b", amountPaise: 2500, createdAt: new Date("2026-12-07T11:30:00Z") }
  ];
  assert.equal(chooseWinningBid(bids, 2000)?.bidderId, "buyer-b");
  assert.equal(chooseWinningBid(bids, 3000), null);
  assert.equal(chooseWinningBid([], null), null);
});

test("equal bid amounts select the earliest bid", () => {
  const bids = [
    { id: "later", bidderId: "buyer-b", amountPaise: 2000, createdAt: new Date("2026-12-07T11:30:00Z") },
    { id: "first", bidderId: "buyer-a", amountPaise: 2000, createdAt: new Date("2026-12-07T11:00:00Z") }
  ];
  assert.equal(chooseWinningBid(bids, null)?.bidderId, "buyer-a");
});

test("proxy bidding raises the public bid only enough to beat the runner-up", () => {
  const outcome = resolveProxyCompetition([
    { userId: "leader", maxBidPaise: 5000, createdAt: new Date("2026-12-07T10:00:00Z"), isLeader: false },
    { userId: "manual", maxBidPaise: 1100, createdAt: new Date("2026-12-07T11:00:00Z"), isLeader: true }
  ], 1100, 100);
  assert.equal(outcome?.winner.userId, "leader");
  assert.equal(outcome?.currentBidPaise, 1200);
});

test("proxy maximum stays private and does not raise a sole leader's current price", () => {
  const outcome = resolveProxyCompetition([
    { userId: "leader", maxBidPaise: 5000, createdAt: now, isLeader: true }
  ], 1100, 100);
  assert.equal(outcome?.currentBidPaise, 1100);
});
