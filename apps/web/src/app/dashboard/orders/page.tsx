"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

type Order = {
  id: string; buyerId: string; sellerId: string; amountPaise: number; status: string; trackingNumber: string | null;
  shippingAddress: Record<string, string> | null; createdAt: string;
  auction: { title: string; images: { url: string }[] };
  buyer: { id: string; name: string }; seller: { id: string; name: string };
  payment: { status: string; provider: string } | null;
};
const money = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n / 100);

export default function OrdersPage() {
  const { user, loading, accessToken } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    if (!accessToken) return;
    try { const data = await apiRequest<{ orders: Order[] }>("/orders", {}, accessToken); setOrders(data.orders); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load orders."); }
  }, [accessToken]);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  async function action(order: Order, path: string, body: object = {}) {
    setBusy(order.id); setError(""); setNotice("");
    try { const result = await apiRequest<{ message?: string }>(`/orders/${order.id}/${path}`, { method: path === "pay" ? "POST" : "PATCH", body: JSON.stringify(body) }, accessToken || undefined); setNotice(result.message || "Order updated."); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Order update failed."); }
    finally { setBusy(""); }
  }

  async function address(order: Order) {
    const name = window.prompt("Name for delivery:"); if (!name) return;
    const line1 = window.prompt("Street address:"); if (!line1) return;
    const city = window.prompt("City:"); if (!city) return;
    const region = window.prompt("State / region:"); if (!region) return;
    const postalCode = window.prompt("Postal code:"); if (!postalCode) return;
    const country = window.prompt("Country:"); if (!country) return;
    await action(order, "address", { name, line1, city, region, postalCode, country });
  }

  async function ship(order: Order) {
    const trackingNumber = window.prompt("Enter the carrier tracking reference:");
    if (trackingNumber) await action(order, "ship", { trackingNumber });
  }

  if (loading) return <main className="admin-module">Loading orders...</main>;
  if (!user) return <main className="admin-module">Sign in to view orders.</main>;
  return <main className="admin-module">
    <div className="admin-module-header"><div><div className="admin-eyebrow">BIDSPHERE ACCOUNT</div><h1>Orders and checkout</h1><p>Payments here are simulated demo records. No card details are collected.</p></div><Link className="admin-back-link" href="/dashboard">← Account</Link></div>
    {error && <p className="admin-error" role="alert">{error}</p>}{notice && <p className="admin-success" role="status">{notice}</p>}
    {orders.length === 0 ? <section className="admin-module-panel"><p className="admin-empty">Won auction orders will appear here.</p></section> : orders.map((order) => {
      const isBuyer = order.buyerId === user.id;
      return <article className="admin-report-card" key={order.id}><span>{order.status} · {order.payment?.status || "PAYMENT PENDING"}</span><h2>{order.auction.title}</h2><p>{money(order.amountPaise)} · {isBuyer ? `Seller: ${order.seller.name}` : `Buyer: ${order.buyer.name}`}</p>
        {order.trackingNumber && <p>Tracking reference: {order.trackingNumber}</p>}
        {isBuyer && order.status === "PENDING" && <div className="admin-category-actions"><button disabled={!!busy} onClick={() => void address(order)}>Add / update address</button><button disabled={!!busy || !order.shippingAddress} onClick={() => void action(order, "pay")}>{busy === order.id ? "Processing..." : "Complete simulated payment"}</button></div>}
        {!isBuyer && order.status === "CONFIRMED" && <button disabled={!!busy} onClick={() => void ship(order)}>Mark shipped</button>}
        {isBuyer && order.status === "SHIPPED" && <button disabled={!!busy} onClick={() => void action(order, "delivered")}>Confirm delivery</button>}
      </article>;
    })}
  </main>;
}
