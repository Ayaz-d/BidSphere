"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

type Notification = { id: string; type: string; title: string; message: string; data: Record<string, string> | null; readAt: string | null; createdAt: string };

export default function NotificationsPage() {
  const { user, loading, accessToken } = useAuth();
  const [items, setItems] = useState<Notification[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!accessToken) return;
    try { const data = await apiRequest<{ notifications: Notification[] }>("/notifications", {}, accessToken); setItems(data.notifications); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load notifications."); }
  }, [accessToken]);
  useEffect(() => {
    let active = true;
    if (user) void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [user, load]);
  async function markAllRead() {
    if (!accessToken) return;
    setBusy(true);
    try { await apiRequest("/notifications/read-all", { method: "PATCH", body: JSON.stringify({}) }, accessToken); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not update notifications."); }
    finally { setBusy(false); }
  }
  async function markRead(item: Notification) {
    if (!accessToken || item.readAt) return;
    try { await apiRequest(`/notifications/${item.id}/read`, { method: "PATCH", body: JSON.stringify({}) }, accessToken); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not update notification."); }
  }
  if (loading) return <main className="admin-module">Loading notifications...</main>;
  if (!user) return <main className="admin-module">Sign in to view notifications.</main>;
  return <main className="admin-module">
    <div className="admin-module-header"><div><div className="admin-eyebrow">BIDSPHERE ACCOUNT</div><h1>Notifications</h1><p>Marketplace, auction and order updates.</p></div><div className="admin-category-actions"><button disabled={busy} onClick={() => void markAllRead()}>Mark all read</button><Link className="admin-back-link" href="/dashboard">← Account</Link></div></div>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {items.length === 0 ? <section className="admin-module-panel"><p className="admin-empty">You are all caught up.</p></section> : items.map((item) => <article className={`admin-report-card ${item.readAt ? "" : "notification-unread"}`} key={item.id}><span>{item.type} · {new Date(item.createdAt).toLocaleString("en-IN")}</span><h2>{item.title}</h2><p>{item.message}</p>{!item.readAt && <button onClick={() => void markRead(item)}>Mark as read</button>}{item.data?.auctionId && <Link href={`/auctions/${item.data.auctionId}`}>View auction ↗</Link>}{item.data?.orderId && <Link href="/dashboard/orders">View order ↗</Link>}</article>)}
  </main>;
}
