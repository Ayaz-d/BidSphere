"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

export default function DashboardPage() {
  const router = useRouter();
  const { user, accessToken, loading, logout } = useAuth();
  const [sellerError, setSellerError] = useState("");
  const [sellerBusy, setSellerBusy] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  async function handleLogout() {
    await logout();
    router.replace("/");
  }

  async function activateSeller() {
    if (!accessToken) return;
    setSellerBusy(true); setSellerError("");
    try {
      await apiRequest("/auctions/seller/activate", { method: "POST", body: JSON.stringify({}) }, accessToken);
      window.location.reload();
    } catch (error) {
      setSellerError(error instanceof Error ? error.message : "Seller account could not be activated.");
      setSellerBusy(false);
    }
  }

  if (loading || !user) {
    return (
      <main className="dashboard-loading">
        <div className="dashboard-loader" />
        <p>Preparing your BidSphere account...</p>
      </main>
    );
  }

  return (
    <main className="dashboard-page">
      <header className="dashboard-header">
        <Link href="/" className="auth-brand">
          <span className="brand-mark">B</span>
          <span>bid<span className="brand-light">sphere</span></span>
        </Link>
        <div className="dashboard-header-actions">
          <Link href="/">Marketplace ↗</Link>
          <button onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      <section className="dashboard-content">
        <div className="auth-eyebrow">YOUR BIDSPHERE ACCOUNT</div>
        <h1>Welcome back, <em>{user.name.split(" ")[0]}.</em></h1>
        <p className="dashboard-intro">
          Your marketplace journey starts here.
        </p>

        <div className="dashboard-profile">
          <div className="dashboard-avatar">
            {user.name.charAt(0).toUpperCase()}
          </div>
          <div>
            <h2>{user.name}</h2>
            <p>{user.email}</p>
            <span className="dashboard-role">{user.role}</span>
          </div>
        </div>

        <div className="dashboard-grid">
          {user.role === "ADMIN" && (
            <Link href="/dashboard/admin" className="dashboard-card">
              <span>00 / ADMINISTRATION</span>
              <h3>Admin control room</h3>
              <p>Review submitted auctions and manage marketplace approvals.</p>
              <b>Open admin dashboard ↗</b>
            </Link>
          )}

          {user.role === "SELLER" && (
            <Link href="/dashboard/seller" className="dashboard-card">
              <span>00 / SELLER STUDIO</span>
              <h3>Manage your auctions</h3>
              <p>Review listings, edit drafts and track your auction submissions.</p>
              <b>Open seller studio ↗</b>
            </Link>
          )}
          <Link href="/#auctions" className="dashboard-card">
            <span>01 / DISCOVER</span>
            <h3>Explore auctions</h3>
            <p>Discover extraordinary items in the marketplace.</p>
            <b>Explore now ↗</b>
          </Link>

          <Link href="/dashboard/orders" className="dashboard-card">
            <span>02 / ORDERS</span>
            <h3>Orders and checkout</h3>
            <p>Review auction wins, demo payments and delivery updates.</p>
            <b>Open orders ↗</b>
          </Link>

          <Link href="/dashboard/notifications" className="dashboard-card">
            <span>03 / UPDATES</span>
            <h3>Notifications</h3>
            <p>See auction, moderation and order updates.</p>
            <b>View notifications ↗</b>
          </Link>

          <Link href="/dashboard/watchlist" className="dashboard-card">
            <span>04 / YOUR ACTIVITY</span>
            <h3>My watchlist</h3>
            <p>Return to auctions you want to follow.</p>
            <b>Open watchlist ↗</b>
          </Link>

          <section className="dashboard-card">
            <span>05 / SELL</span>
            <h3>Become a seller</h3>
            <p>Activate seller permissions to create and submit a listing.</p>
            {sellerError && <p className="admin-error" role="alert">{sellerError}</p>}
            {user.role === "BUYER" ? <button disabled={sellerBusy} onClick={() => void activateSeller()}>{sellerBusy ? "Activating..." : "Activate seller account"}</button> : <Link href="/dashboard/seller">Open seller studio ↗</Link>}
          </section>
        </div>
      </section>
    </main>
  );
}

