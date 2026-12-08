"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

type Auction = {
  id: string; title: string; status: string; startingPricePaise: number;
  currentBidPaise: number; createdAt: string; endsAt: string;
  seller: { name: string; email: string; isSuspended: boolean };
  category: { name: string };
  images: { id: string; url: string }[];
  _count: { bids: number; reports: number };
};
type Result = { auctions: Auction[]; pagination: { page: number; pages: number; total: number } };

const money = (n: number) => "₹" + (n / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 });

export default function AdminAuctionsPage() {
  const { user, loading, accessToken } = useAuth();
  const [items, setItems] = useState<Auction[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [moderating, setModerating] = useState<Auction | null>(null);

  const load = useCallback(async () => {
    if (!user || user.role !== "ADMIN" || !accessToken) return;
    setBusy(true); setError("");
    try {
      const q = new URLSearchParams({ search, status, page: String(page), limit: "15" });
      const data = await apiRequest<Result>(`/admin-catalog/auctions?${q}`, {}, accessToken ?? undefined);
      setItems(data.auctions); setPages(data.pagination.pages); setTotal(data.pagination.total);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load auctions."); }
    finally { setBusy(false); }
  }, [user, accessToken, search, status, page]);

  useEffect(() => {
    let active = true;
    if (!loading && user?.role === "ADMIN" && accessToken) {
      void Promise.resolve().then(() => { if (active) void load(); });
    }
    return () => { active = false; };
  }, [loading, user, accessToken, load]);

  async function cancelAuction(item: Auction) {
    const reason = window.prompt(`Why are you cancelling "${item.title}"? Enter a reason (at least 10 characters):`);
    if (!reason) return;
    if (reason.trim().length < 10) { setError("Please enter a reason of at least 10 characters."); return; }
    if (!window.confirm("Cancel this auction? This action will be recorded and the seller notified.")) return;
    try {
      await apiRequest(`/admin-catalog/auctions/${item.id}/moderate`, {
        method: "PATCH", body: JSON.stringify({ action: "CANCEL", reason })
      }, accessToken ?? undefined);
      setNotice("Auction cancelled and seller notified."); setModerating(null); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Moderation failed."); }
  }

  if (loading) return <main className="admin-module">Loading...</main>;
  if (!user || user.role !== "ADMIN") return <main className="admin-module">Access denied.</main>;

  return <main className="admin-module">
    <div className="admin-module-header">
      <div><div className="admin-eyebrow">BIDSPHERE CONTROL ROOM</div><h1>Auction management</h1>
      <p>Review marketplace listings and take action when a listing violates platform rules.</p></div>
      <Link className="admin-back-link" href="/dashboard/admin">← Admin dashboard</Link>
    </div>
    <div className="admin-module-toolbar">
      <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Search title, seller, email or category..." />
      <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
        <option value="">All statuses</option>
        {["DRAFT","PENDING_APPROVAL","SCHEDULED","LIVE","ENDED","CANCELLED","REJECTED"].map(s => <option key={s}>{s}</option>)}
      </select>
      <button onClick={() => void load()} disabled={busy}>Refresh</button>
    </div>
    {error && <p className="admin-error">{error}</p>}
    {notice && <p className="admin-success">{notice}</p>}
    <section className="admin-module-panel">
      <div className="admin-panel-heading"><h2>Marketplace listings</h2><span>{total} total</span></div>
      {busy ? <p>Loading auctions...</p> : <div className="admin-users-table-wrap"><table className="admin-users-table">
        <thead><tr><th>Listing</th><th>Seller</th><th>Category</th><th>Current bid</th><th>Activity</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>{items.map(a => <tr key={a.id}>
          <td><strong>{a.title}</strong><small>{a.id}</small></td>
          <td>{a.seller.name}<small>{a.seller.email}</small></td>
          <td>{a.category.name}</td>
          <td>{money(a.currentBidPaise)}</td>
          <td>{a._count.bids} bids · {a._count.reports} reports</td>
          <td><span className="admin-status">{a.status}</span></td>
          <td>{a.status !== "CANCELLED" && !["ENDED"].includes(a.status) ?
            <><button className="admin-action" onClick={() => setModerating(a)}>Moderate</button><button className="admin-cancel" onClick={() => void cancelAuction(a)}>Cancel</button></> : "—"}</td>
        </tr>)}</tbody>
      </table></div>}
      {!busy && items.length === 0 && <p>No auctions match your filters.</p>}
      <div className="admin-pagination"><button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button><span>Page {page} of {Math.max(1,pages)}</span><button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</button></div>
    </section>
    {moderating && <section className="admin-module-panel" role="dialog" aria-modal="true" aria-labelledby="moderate-title">
      <h2 id="moderate-title">Moderate: {moderating.title}</h2>
      <p>Review listing activity: {moderating._count.reports} reports and {moderating._count.bids} bids.</p>
      <Link href={`/auctions/${moderating.id}`} target="_blank">View listing</Link>
      <button type="button" onClick={() => setModerating(null)}>Close</button>
    </section>}
  </main>;
}




