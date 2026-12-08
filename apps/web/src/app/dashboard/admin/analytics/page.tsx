"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

type AnalyticsData = {
  success: boolean;
  metrics: {
    users: { total: number; active: number; suspended: number; buyers: number; sellers: number };
    auctions: { total: number; live: number; pending: number; ended: number };
    bids: { total: number };
    orders: { total: number };
    simulatedPayments: { successfulCount: number; grossAmountPaise: number };
  };
  trend: { date: string; users: number; auctions: number; bids: number }[];
};

const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

export default function AdminAnalyticsPage() {
  const { user, accessToken, loading } = useAuth();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!accessToken) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<AnalyticsData>("/admin-management/analytics", {}, accessToken);
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load analytics.");
    } finally {
      setBusy(false);
    }
  }, [accessToken]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  if (loading) return <main className="admin-module"><p>Loading administrator session...</p></main>;
  if (!user || user.role !== "ADMIN") {
    return <main className="admin-module"><h1>Access denied</h1><Link href="/dashboard">Return to dashboard</Link></main>;
  }

  const metrics = data?.metrics;
  const maxTrend = Math.max(1, ...(data?.trend.map(d => d.bids) || []));

  return (
    <main className="admin-module">
      <header className="admin-module-header">
        <div>
          <p className="admin-eyebrow">BIDSPHERE / ADMINISTRATION</p>
          <h1>Platform analytics</h1>
          <p>A live overview of marketplace activity and simulated payment totals.</p>
        </div>
        <div className="admin-header-actions">
          <button onClick={load} disabled={busy}>{busy ? "Refreshing…" : "Refresh data"}</button>
          <Link className="admin-back-link" href="/dashboard/admin">← Admin centre</Link>
        </div>
      </header>

      {error && <p className="admin-message admin-error">{error}</p>}

      {!metrics && busy && <p>Loading platform metrics…</p>}

      {metrics && <>
        <section className="admin-metric-grid">
          <article><span>Total users</span><strong>{metrics.users.total.toLocaleString("en-IN")}</strong><small>{metrics.users.active} active · {metrics.users.suspended} suspended</small></article>
          <article><span>Total auctions</span><strong>{metrics.auctions.total.toLocaleString("en-IN")}</strong><small>{metrics.auctions.live} live · {metrics.auctions.pending} awaiting approval</small></article>
          <article><span>Total bids</span><strong>{metrics.bids.total.toLocaleString("en-IN")}</strong><small>All recorded bids</small></article>
          <article><span>Total orders</span><strong>{metrics.orders.total.toLocaleString("en-IN")}</strong><small>Marketplace orders</small></article>
          <article><span>Successful simulated payments</span><strong>{metrics.simulatedPayments.successfulCount.toLocaleString("en-IN")}</strong><small>Demo payment records only</small></article>
          <article><span>Simulated gross volume</span><strong>{money(metrics.simulatedPayments.grossAmountPaise)}</strong><small>Not real revenue or payouts</small></article>
        </section>

        <section className="admin-analytics-grid">
          <article className="admin-module-panel">
            <div className="admin-panel-heading"><div><h2>14-day bidding activity</h2><p>Daily bid volume</p></div></div>
            <div className="admin-chart">
              {data?.trend.map(day => (
                <div className="admin-chart-column" key={day.date} title={`${day.date}: ${day.bids} bids`}>
                  <div className="admin-chart-bar" style={{ height: `${Math.max(3, day.bids / maxTrend * 100)}%` }} />
                  <small>{new Date(day.date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</small>
                </div>
              ))}
            </div>
          </article>

          <article className="admin-module-panel">
            <div className="admin-panel-heading"><div><h2>Marketplace composition</h2><p>Current platform totals</p></div></div>
            <div className="admin-breakdown">
              <div><span>Buyers</span><strong>{metrics.users.buyers}</strong></div>
              <div><span>Sellers</span><strong>{metrics.users.sellers}</strong></div>
              <div><span>Live auctions</span><strong>{metrics.auctions.live}</strong></div>
              <div><span>Pending approvals</span><strong>{metrics.auctions.pending}</strong></div>
              <div><span>Ended auctions</span><strong>{metrics.auctions.ended}</strong></div>
            </div>
          </article>
        </section>

        <section className="admin-module-panel">
          <div className="admin-panel-heading"><div><h2>Recent activity trend</h2><p>New accounts and auction listings over the last 14 days</p></div></div>
          <div className="admin-table-wrap">
            <table className="admin-users-table">
              <thead><tr><th>Date</th><th>New users</th><th>New auctions</th><th>Bids</th></tr></thead>
              <tbody>{data?.trend.map(day => <tr key={day.date}><td>{new Date(day.date + "T00:00:00").toLocaleDateString("en-IN")}</td><td>{day.users}</td><td>{day.auctions}</td><td>{day.bids}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      </>}
    </main>
  );
}
