"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { useAuth } from "@/lib/auth-context";
import { apiRequest, ApiRequestError, API_BASE_URL } from "@/lib/api";

type Auction = {
  id: string;
  title: string;
  description: string;
  condition: string;
  status: string;
  startingPricePaise: number;
  currentBidPaise: number;
  reservePricePaise: number | null;
  bidIncrementPaise: number;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  seller: {
    id: string;
    name: string;
    email: string;
    isVerified: boolean;
    createdAt: string;
  };
  category: { id: string; name: string; slug: string };
  images: { id: string; url: string; altText?: string | null }[];
  _count: { bids: number };
};

type Statistics = {
  pending: number;
  scheduled: number;
  live: number;
  rejected: number;
  total: number;
};

const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(paise / 100);

const date = (value: string) =>
  new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short"
  });

const scheduleExpired = (endsAt: string) => Date.parse(endsAt) <= Date.now();

function imageUrl(url: string) {
  return url.startsWith("http") ? url : `${API_BASE_URL}${url}`;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const { user, accessToken, loading, logout, refreshAccessToken } = useAuth();

  const [statistics, setStatistics] = useState<Statistics | null>(null);
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [fetching, setFetching] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [rejectId, setRejectId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadData = useCallback(async (silent = false) => {
    if (!accessToken) return;

    if (!silent) {
      setFetching(true);
      setError("");
    }

    try {
      const [overview, queue] = await Promise.all([
        apiRequest<{ success: boolean; statistics: Statistics }>(
          "/admin/overview",
          { method: "GET" },
          accessToken
        ),
        apiRequest<{ success: boolean; auctions: Auction[] }>(
          "/admin/auctions/pending",
          { method: "GET" },
          accessToken
        )
      ]);

      setStatistics(overview.statistics);
      setAuctions(queue.auctions || []);
    } catch (err) {
      if (!silent) {
        setError(
          err instanceof Error ? err.message : "Could not load the admin dashboard."
        );
      }
    } finally {
      if (!silent) setFetching(false);
    }
  }, [accessToken]);

  async function adminRequest<T>(path: string, options: RequestInit): Promise<T> {
    let token = accessToken ?? await refreshAccessToken();
    try {
      return await apiRequest<T>(path, options, token);
    } catch (err) {
      if (!(err instanceof ApiRequestError) || err.status !== 401) throw err;
      token = await refreshAccessToken();
      return apiRequest<T>(path, options, token);
    }
  }

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
    if (!loading && user && user.role !== "ADMIN") {
      router.replace("/dashboard");
    }
  }, [loading, user, router]);

  useEffect(() => {
    let active = true;
    if (user?.role === "ADMIN" && accessToken) {
      void Promise.resolve().then(() => { if (active) void loadData(); });
    }
    return () => { active = false; };
  }, [user, accessToken, loadData]);

  async function approve(id: string) {
    setBusyId(id);
    setError("");
    setSuccess("");

    try {
      const result = await adminRequest<{
        message: string;
        auction: { status: string };
      }>(`/admin/auctions/${id}/approve`, {
        method: "POST",
        body: JSON.stringify({})
      });

      setSuccess(result.message);
      setAuctions((current) => current.filter((auction) => auction.id !== id));
      setStatistics((current) => current ? {
        ...current,
        pending: Math.max(0, current.pending - 1),
        scheduled: current.scheduled + (result.auction.status === "SCHEDULED" ? 1 : 0),
        live: current.live + (result.auction.status === "LIVE" ? 1 : 0)
      } : current);
      await loadData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval failed.");
    } finally {
      setBusyId("");
    }
  }

  async function reject(id: string) {
    if (reason.trim().length < 10) {
      setError("Please provide a clear rejection reason of at least 10 characters.");
      return;
    }

    setBusyId(id);
    setError("");
    setSuccess("");

    try {
      const result = await adminRequest<{ message: string }>(
        `/admin/auctions/${id}/reject`,
        {
          method: "POST",
          body: JSON.stringify({ reason: reason.trim() })
        }
      );

      setSuccess(result.message);
      setRejectId("");
      setReason("");
      setAuctions((current) => current.filter((auction) => auction.id !== id));
      setStatistics((current) => current ? {
        ...current,
        pending: Math.max(0, current.pending - 1),
        rejected: current.rejected + 1
      } : current);
      await loadData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rejection failed.");
    } finally {
      setBusyId("");
    }
  }

  async function signOut() {
    await logout();
    router.replace("/");
  }

  if (loading || !user || user.role !== "ADMIN") {
    return (
      <main className="dashboard-loading">
        <div className="dashboard-loader" />
        <p>Preparing administrator workspace...</p>
      </main>
    );
  }

  return (
    <main className="admin-workspace">
      <header className="seller-topbar">
        <Link href="/" className="auth-brand">
          <span className="brand-mark">B</span>
          <span>bid<span className="brand-light">sphere</span></span>
        </Link>
        <nav>
          <Link href="/">Marketplace ↗</Link>
          <Link href="/dashboard">My account</Link>
          <button onClick={signOut}>Sign out</button>
        </nav>
      </header>

      <section className="admin-main">
        <div className="admin-heading">
          <div>
            <div className="seller-kicker">BIDSPHERE / ADMINISTRATION</div>
            <h1>Marketplace <em>control.</em></h1>
            <p>Review listings, protect marketplace quality and manage approvals.</p>
          </div>
          <button
            className="admin-refresh"
            onClick={() => void loadData()}
            disabled={fetching}
          >
            ↻ Refresh queue
          </button>
        </div>

        <div className="admin-welcome">
          <div className="seller-avatar">{user.name.charAt(0).toUpperCase()}</div>
          <div>
            <strong>{user.name}</strong>
            <span>{user.email}</span>
          </div>
          <span className="seller-role-pill">ADMINISTRATOR</span>
        </div>

        <div className="admin-stats">
          <article>
            <span>AWAITING REVIEW</span>
            <strong>{fetching ? "—" : statistics?.pending ?? 0}</strong>
            <small>Requires your decision</small>
          </article>
          <article>
            <span>SCHEDULED</span>
            <strong>{fetching ? "—" : statistics?.scheduled ?? 0}</strong>
            <small>Approved upcoming auctions</small>
          </article>
          <article>
            <span>LIVE AUCTIONS</span>
            <strong>{fetching ? "—" : statistics?.live ?? 0}</strong>
            <small>Currently open</small>
          </article>
          <article>
            <span>REJECTED</span>
            <strong>{fetching ? "—" : statistics?.rejected ?? 0}</strong>
            <small>Listings returned to sellers</small>
          </article>
        </div>

        {error && <div className="admin-alert admin-alert-error" role="alert">{error}</div>}
        {success && <div className="admin-alert admin-alert-success" role="status">{success}</div>}

        <div className="admin-queue-heading">
          <div>
            <div className="seller-kicker">MODERATION / QUEUE</div>
            <h2>Listings awaiting review</h2>
            <p>Inspect the item, seller information and auction settings before deciding.</p>
          </div>
          <span>{auctions.length} pending</span>
        </div>

        {fetching ? (
          <div className="admin-empty">Loading review queue...</div>
        ) : auctions.length === 0 ? (
          <div className="admin-empty">
            <div className="seller-empty-mark">B.</div>
            <h3>All caught up.</h3>
            <p>There are no auctions waiting for approval right now.</p>
          </div>
        ) : (
          <div className="admin-queue">
            {auctions.map((auction) => (
              <article className="admin-auction-card" key={auction.id}>
                <div className="admin-card-top">
                  <div>
                    <span className="admin-pending-label">PENDING APPROVAL</span>
                    <h3>{auction.title}</h3>
                    <p className="admin-auction-meta">
                      {auction.category.name} · {auction.condition} · Submitted {date(auction.createdAt)}
                    </p>
                  </div>
                  <span className="admin-auction-id">#{auction.id.slice(-8)}</span>
                </div>

                <div className="admin-image-gallery">
                  {auction.images.length ? auction.images.map((image) => (
                    <a
                      href={imageUrl(image.url)}
                      target="_blank"
                      rel="noreferrer"
                      key={image.id}
                    >
                      <img
                        src={imageUrl(image.url)}
                        alt={image.altText || auction.title}
                      />
                    </a>
                  )) : (
                    <div className="admin-no-image">No images uploaded</div>
                  )}
                </div>

                <div className="admin-detail-grid">
                  <div>
                    <span>SELLER</span>
                    <strong>{auction.seller.name}</strong>
                    <small>{auction.seller.email}</small>
                    <small>{auction.seller.isVerified ? "Verified account" : "Not verified"}</small>
                  </div>
                  <div>
                    <span>STARTING PRICE</span>
                    <strong>{money(auction.startingPricePaise)}</strong>
                    <small>Current: {money(auction.currentBidPaise)}</small>
                  </div>
                  <div>
                    <span>AUCTION SCHEDULE</span>
                    <strong>Starts: {date(auction.startsAt)}</strong>
                    <small>Ends: {date(auction.endsAt)}</small>
                  </div>
                  <div>
                    <span>AUCTION SETTINGS</span>
                    <strong>Increment: {money(auction.bidIncrementPaise)}</strong>
                    <small>Reserve: {auction.reservePricePaise ? money(auction.reservePricePaise) : "Not set"}</small>
                    <small>Existing bids: {auction._count.bids}</small>
                  </div>
                </div>

                <div className="admin-description">
                  <span>ITEM DESCRIPTION</span>
                  <p>{auction.description}</p>
                </div>

                {scheduleExpired(auction.endsAt) && (
                  <div className="admin-expired-warning" role="status" id={`expired-schedule-${auction.id}`}>
                    <strong>This auction schedule has expired.</strong>
                    <span>It ended {date(auction.endsAt)}. Approval is disabled. Return it to the seller so they can correct the dates and resubmit.</span>
                  </div>
                )}

                {rejectId === auction.id && (
                  <div className="admin-reject-panel">
                    <label htmlFor={`reason-${auction.id}`}>
                      Rejection reason (required)
                    </label>
                    <textarea
                      id={`reason-${auction.id}`}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      placeholder="Explain what the seller needs to correct before resubmitting..."
                      rows={3}
                      maxLength={1000}
                    />
                    <small>{reason.trim().length}/1000 characters · Minimum 10</small>
                    <div className="admin-action-row">
                      <button
                        className="admin-cancel"
                        onClick={() => {
                          setRejectId("");
                          setReason("");
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        className="admin-reject"
                        disabled={busyId === auction.id || reason.trim().length < 10}
                        onClick={() => void reject(auction.id)}
                      >
                        {busyId === auction.id ? "Processing..." : scheduleExpired(auction.endsAt) ? "Return to seller" : "Confirm rejection"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="admin-card-actions">
                  <button
                    className="admin-approve"
                    disabled={busyId === auction.id || scheduleExpired(auction.endsAt)}
                    aria-describedby={scheduleExpired(auction.endsAt) ? `expired-schedule-${auction.id}` : undefined}
                    onClick={() => void approve(auction.id)}
                  >
                    {busyId === auction.id ? "Processing..." : "✓ Approve auction"}
                  </button>
                  {rejectId !== auction.id && (
                    <button
                      className="admin-reject"
                      disabled={busyId === auction.id}
                      onClick={() => {
                        setRejectId(auction.id);
                        setReason(scheduleExpired(auction.endsAt)
                          ? "The auction schedule has expired. Please update the start and end dates, then resubmit for approval."
                          : "");
                        setError("");
                      }}
                    >
                      {scheduleExpired(auction.endsAt) ? "Return to seller for schedule correction" : "Reject listing"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    
      <section className="admin-module-panel admin-quick-links">
        <div className="admin-panel-heading"><h2>Marketplace controls</h2></div>
        <div className="admin-category-actions">
          <a className="admin-action" href="/dashboard/admin/auctions">Manage auctions →</a>
          <a className="admin-action" href="/dashboard/admin/categories">Manage categories →</a>
          <a className="admin-action" href="/dashboard/admin/moderation">Reports and fraud review →</a>
        </div>
      </section>
</main>
  );
}

