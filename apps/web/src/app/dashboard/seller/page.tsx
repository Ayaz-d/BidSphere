"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { apiRequest, ApiRequestError } from "@/lib/api";

type Auction = {
  id: string;
  title: string;
  slug: string;
  status: string;
  startingPricePaise: number;
  currentBidPaise: number;
  startsAt: string;
  endsAt: string;
  updatedAt: string;
  rejectionReason?: string | null;
  category: { id: string; name: string; slug: string };
  _count?: { bids: number };
};

const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(paise / 100);

const statusLabel: Record<string, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Pending approval",
  SCHEDULED: "Scheduled",
  LIVE: "Live",
  ENDED: "Ended",
  CANCELLED: "Cancelled",
  REJECTED: "Rejected",
};

export default function SellerDashboardPage() {
  const router = useRouter();
  const { user, accessToken, loading, logout, refreshAccessToken } = useAuth();
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState("");

  const sellerRequest = useCallback(async <T,>(path: string, options: RequestInit = {}): Promise<T> => {
    let token = accessToken ?? await refreshAccessToken();
    try {
      return await apiRequest<T>(path, options, token);
    } catch (err) {
      if (!(err instanceof ApiRequestError) || err.status !== 401) throw err;
      token = await refreshAccessToken();
      return apiRequest<T>(path, options, token);
    }
  }, [accessToken, refreshAccessToken]);

  const loadAuctions = useCallback(async () => {
    setFetching(true);
    setError("");

    try {
      const result = await sellerRequest<{
        success: boolean;
        auctions: Auction[];
      }>("/auctions/seller/auctions", { method: "GET" });

      setAuctions(result.auctions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your auctions.");
    } finally {
      setFetching(false);
    }
  }, [sellerRequest]);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
    if (!loading && user && user.role === "BUYER") router.replace("/dashboard");
  }, [loading, user, router]);

  useEffect(() => {
    let active = true;
    if (user?.role === "SELLER" || user?.role === "ADMIN") {
      void Promise.resolve().then(() => { if (active) void loadAuctions(); });
    }
    return () => { active = false; };
  }, [user, loadAuctions]);

  async function handleLogout() {
    await logout();
    router.replace("/");
  }

  if (loading || !user || (user.role !== "SELLER" && user.role !== "ADMIN")) {
    return (
      <main className="dashboard-loading">
        <div className="dashboard-loader" />
        <p>Preparing your seller workspace...</p>
      </main>
    );
  }

  const count = (status: string) =>
    auctions.filter((auction) => auction.status === status).length;

  return (
    <main className="seller-workspace">
      <header className="seller-topbar">
        <Link href="/" className="auth-brand">
          <span className="brand-mark">B</span>
          <span>bid<span className="brand-light">sphere</span></span>
        </Link>
        <nav>
          <Link href="/">Marketplace ↗</Link>
          <Link href="/dashboard">My account</Link>
          <button onClick={handleLogout}>Sign out</button>
        </nav>
      </header>

      <section className="seller-main">
        <div className="seller-heading">
          <div>
            <div className="seller-kicker">BIDSPHERE / SELLER STUDIO</div>
            <h1>Your auctions.<br /><em>Your next opportunity.</em></h1>
            <p>Manage listings, track bids and bring exceptional items to market.</p>
          </div>
          <Link href="/dashboard/seller/new" className="seller-primary-button">
            <span>＋</span> Create an auction
          </Link>
        </div>

        <div className="seller-welcome">
          <div className="seller-avatar">{user.name.charAt(0).toUpperCase()}</div>
          <div>
            <strong>Welcome, {user.name.split(" ")[0]}</strong>
            <span>{user.email}</span>
          </div>
          <span className="seller-role-pill">{user.role}</span>
        </div>

        <div className="seller-stats">
          <article>
            <span>ALL LISTINGS</span>
            <strong>{fetching ? "—" : auctions.length}</strong>
            <small>Your complete catalogue</small>
          </article>
          <article>
            <span>LIVE AUCTIONS</span>
            <strong>{fetching ? "—" : count("LIVE")}</strong>
            <small>Currently open for bids</small>
          </article>
          <article>
            <span>AWAITING APPROVAL</span>
            <strong>{fetching ? "—" : count("PENDING_APPROVAL")}</strong>
            <small>Under marketplace review</small>
          </article>
          <article>
            <span>DRAFTS</span>
            <strong>{fetching ? "—" : count("DRAFT")}</strong>
            <small>Not yet submitted</small>
          </article>
        </div>

        <div className="seller-list-heading">
          <div>
            <span className="seller-kicker">YOUR INVENTORY</span>
            <h2>Manage your listings</h2>
          </div>
          <button onClick={() => void loadAuctions()} disabled={fetching}>
            ↻ Refresh
          </button>
        </div>

        {error && <div className="seller-error">{error}</div>}

        {fetching ? (
          <div className="seller-empty">Loading your auctions...</div>
        ) : auctions.length === 0 ? (
          <div className="seller-empty">
            <div className="seller-empty-mark">B.</div>
            <h3>Your first listing starts here.</h3>
            <p>Create an auction draft, set your starting price and choose when bidding begins.</p>
            <Link href="/dashboard/seller/new" className="seller-primary-button">
              Create your first auction ↗
            </Link>
          </div>
        ) : (
          <div className="seller-table-wrap">
            <table className="seller-table">
              <thead>
                <tr>
                  <th>AUCTION</th>
                  <th>CATEGORY</th>
                  <th>STARTING PRICE</th>
                  <th>CURRENT BID</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {auctions.map((auction) => (
                  <tr key={auction.id}>
                    <td>
                      <strong>{auction.title}</strong>
                      <small>{auction.id}</small>
                      {(["DRAFT", "REJECTED"].includes(auction.status)) && (
                        <Link className="seller-edit-link" href={`/dashboard/seller/edit/${auction.id}`}>
                          {auction.status === "REJECTED" ? "Correct dates and resubmit ↗" : "Edit draft ↗"}
                        </Link>
                      )}
                    </td>
                    <td>{auction.category?.name || "—"}</td>
                    <td>{money(auction.startingPricePaise)}</td>
                    <td>{money(auction.currentBidPaise)}</td>
                    <td>
                      <span className={`seller-status seller-status-${auction.status.toLowerCase()}`}>
                        {statusLabel[auction.status] || auction.status}
                      </span>
                      {auction.status === "REJECTED" && auction.rejectionReason && (
                        <small className="seller-rejection-reason">
                          Reason: {auction.rejectionReason}
                        </small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="seller-footnote">
          <span>SELLER STUDIO / 01</span>
          <span>Every listing is reviewed before it becomes public.</span>
        </div>
      </section>
    </main>
  );
}


