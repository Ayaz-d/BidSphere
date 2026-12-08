"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { apiRequest, API_BASE_URL } from "@/lib/api";

type Item = { auctionId: string; auction: { id: string; title: string; status: string; currentBidPaise: number; endsAt: string; startsAt: string; category: { name: string }; images: { url: string }[]; _count: { bids: number } } };
const money = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n / 100);

export default function WatchlistPage() {
  const { user, loading, accessToken } = useAuth();
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!accessToken) return;
    try { const data = await apiRequest<{ items: Item[] }>("/watchlist", {}, accessToken); setItems(data.items); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load watchlist."); }
  }, [accessToken]);
  useEffect(() => {
    let active = true;
    if (user) void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [user, load]);
  async function remove(item: Item) {
    try { await apiRequest(`/watchlist/${item.auctionId}`, { method: "DELETE" }, accessToken || undefined); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not remove auction."); }
  }
  if (loading) return <main className="admin-module">Loading watchlist...</main>;
  if (!user) return <main className="admin-module">Sign in to view your watchlist.</main>;
  return <main className="admin-module"><div className="admin-module-header"><div><div className="admin-eyebrow">BIDSPHERE ACCOUNT</div><h1>My watchlist</h1><p>Keep approved live and upcoming listings close.</p></div><Link className="admin-back-link" href="/dashboard">← Account</Link></div>{error && <p className="admin-error" role="alert">{error}</p>}{items.length ? items.map((item) => <article className="admin-report-card watchlist-item" key={item.auctionId}>{item.auction.images[0] && <img src={item.auction.images[0].url.startsWith("http") ? item.auction.images[0].url : `${API_BASE_URL}${item.auction.images[0].url}`} alt="" />}<div><span>{item.auction.category.name} · {item.auction.status}</span><h2><Link href={`/auctions/${item.auction.id}`}>{item.auction.title}</Link></h2><p>{money(item.auction.currentBidPaise)} · {item.auction._count.bids} bids</p><button onClick={() => void remove(item)}>Remove</button></div></article>) : <section className="admin-module-panel"><p className="admin-empty">Your watchlist is empty. Save an auction from the marketplace.</p><Link href="/#auctions">Explore auctions ↗</Link></section>}</main>;
}
