export type AuctionApprovalStatus = "LIVE" | "SCHEDULED";

export function getApprovalStatus(startsAt: Date, endsAt: Date, now: Date): AuctionApprovalStatus | null {
  if (endsAt.getTime() <= now.getTime()) return null;
  return startsAt.getTime() <= now.getTime() ? "LIVE" : "SCHEDULED";
}

export type CandidateBid = { bidderId: string; amountPaise: number; createdAt: Date; id: string };

export type ProxyCandidate = { userId: string; maxBidPaise: number; createdAt: Date; isLeader: boolean };

export function resolveProxyCompetition(candidates: ProxyCandidate[], currentBidPaise: number, incrementPaise: number) {
  const ranked = [...candidates].sort((a, b) =>
    b.maxBidPaise - a.maxBidPaise ||
    Number(b.isLeader) - Number(a.isLeader) ||
    a.createdAt.getTime() - b.createdAt.getTime()
  );
  const winner = ranked[0];
  if (!winner) return null;
  const runnerUp = ranked[1];
  const nextBidPaise = runnerUp
    ? Math.max(currentBidPaise, Math.min(winner.maxBidPaise, runnerUp.maxBidPaise + incrementPaise))
    : winner.isLeader ? currentBidPaise : currentBidPaise + incrementPaise;
  return { winner, runnerUp, currentBidPaise: nextBidPaise };
}

export function chooseWinningBid(bids: CandidateBid[], reservePricePaise: number | null) {
  const highest = [...bids].sort((a, b) =>
    b.amountPaise - a.amountPaise ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    a.id.localeCompare(b.id)
  )[0];
  return highest && (reservePricePaise === null || highest.amountPaise >= reservePricePaise)
    ? highest
    : null;
}
