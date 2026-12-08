"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

type Category = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
};

export default function NewAuctionPage() {
  const router = useRouter();
  const { user, accessToken, loading } = useAuth();

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryLoading, setCategoryLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
    if (!loading && user && user.role === "BUYER") {
      router.replace("/dashboard");
    }
  }, [loading, user, router]);

  useEffect(() => {
    let active = true;

    apiRequest<{ success: boolean; categories: Category[] }>(
      "/auctions/categories",
      { method: "GET" }
    )
      .then((result) => {
        if (active) setCategories(result.categories || []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load categories.");
      })
      .finally(() => {
        if (active) setCategoryLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken) {
      setError("Your session has expired. Please sign in again.");
      return;
    }

    setSaving(true);
    setError("");

    const form = new FormData(event.currentTarget);
    const rupees = (name: string) => Number(form.get(name));

    const startsAt = new Date(String(form.get("startsAt")));
    const endsAt = new Date(String(form.get("endsAt")));

    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime())) {
      setError("Please select valid auction dates.");
      setSaving(false);
      return;
    }

    if (startsAt <= new Date()) {
      setError("Auction start must be in the future.");
      setSaving(false);
      return;
    }

    if (endsAt <= startsAt) {
      setError("Auction end must be after its start.");
      setSaving(false);
      return;
    }

    const startingPrice = rupees("startingPrice");
    const increment = rupees("bidIncrement");
    const reserveRaw = String(form.get("reservePrice") || "").trim();
    const reservePrice = reserveRaw ? Number(reserveRaw) : null;

    if (
      !Number.isFinite(startingPrice) || startingPrice <= 0 ||
      !Number.isFinite(increment) || increment <= 0 ||
      (reservePrice !== null && (!Number.isFinite(reservePrice) || reservePrice < startingPrice))
    ) {
      setError("Check the starting price, bid increment and reserve price.");
      setSaving(false);
      return;
    }

    const payload = {
      title: String(form.get("title") || "").trim(),
      description: String(form.get("description") || "").trim(),
      condition: String(form.get("condition") || ""),
      categoryId: String(form.get("categoryId") || ""),
      startingPricePaise: Math.round(startingPrice * 100),
      reservePricePaise: reservePrice === null ? null : Math.round(reservePrice * 100),
      bidIncrementPaise: Math.round(increment * 100),
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
    };

    try {
      await apiRequest<{ success: boolean; auction: { id: string } }>(
        "/auctions/seller/auctions",
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
        accessToken
      );

      router.push("/dashboard/seller");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the auction draft.");
    } finally {
      setSaving(false);
    }
  }

  if (loading || !user || (user.role !== "SELLER" && user.role !== "ADMIN")) {
    return (
      <main className="dashboard-loading">
        <div className="dashboard-loader" />
        <p>Preparing your auction form...</p>
      </main>
    );
  }

  return (
    <main className="seller-workspace">
      <header className="seller-topbar">
        <Link href="/" className="auth-brand">
          <span className="brand-mark">B</span>
          <span>bid<span className="brand-light">sphere</span></span>
        </Link>
        <nav>
          <Link href="/dashboard/seller">Seller studio</Link>
          <Link href="/">Marketplace ↗</Link>
        </nav>
      </header>

      <section className="seller-form-main">
        <Link href="/dashboard/seller" className="seller-back-link">← Back to seller studio</Link>

        <div className="seller-kicker">SELLER STUDIO / NEW LISTING</div>
        <h1>Give your item<br /><em>the spotlight.</em></h1>
        <p className="seller-form-intro">
          Add accurate details to create your auction draft. You can review it before submitting for approval.
        </p>

        <form className="seller-form" onSubmit={handleSubmit}>
          <div className="seller-form-section">
            <span>01 / THE ITEM</span>
            <h2>Tell us about your item</h2>

            <label>
              Auction title
              <input
                name="title"
                required
                minLength={8}
                maxLength={120}
                placeholder="e.g. Vintage Nikon FM2 Film Camera"
              />
              <small>Use a clear title. Minimum 8 characters.</small>
            </label>

            <label>
              Description
              <textarea
                name="description"
                required
                minLength={40}
                maxLength={5000}
                rows={5}
                placeholder="Describe the item's features, history, included accessories and any visible defects..."
              />
              <small>Provide at least 40 characters and be transparent about the item&apos;s condition.</small>
            </label>

            <div className="seller-form-grid">
              <label>
                Category
                <select name="categoryId" required defaultValue="" disabled={categoryLoading}>
                  <option value="" disabled>
                    {categoryLoading ? "Loading categories..." : "Choose a category"}
                  </option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </select>
              </label>

              <label>
                Item condition
                <select name="condition" required defaultValue="">
                  <option value="" disabled>Select condition</option>
                  <option value="New">New</option>
                  <option value="Like New">Like New</option>
                  <option value="Very Good">Very Good</option>
                  <option value="Good">Good</option>
                  <option value="Fair">Fair</option>
                  <option value="For Parts">For Parts</option>
                </select>
              </label>
            </div>
          </div>

          <div className="seller-form-section">
            <span>02 / PRICING</span>
            <h2>Set your auction prices</h2>

            <div className="seller-form-grid seller-price-grid">
              <label>
                Starting price (₹)
                <input name="startingPrice" type="number" min="1" step="0.01" required placeholder="500" />
              </label>

              <label>
                Minimum bid increment (₹)
                <input name="bidIncrement" type="number" min="1" step="0.01" defaultValue="100" required />
              </label>

              <label>
                Reserve price (₹) <span className="seller-optional">OPTIONAL</span>
                <input name="reservePrice" type="number" min="1" step="0.01" placeholder="No reserve" />
                <small>Must be equal to or greater than the starting price.</small>
              </label>
            </div>
          </div>

          <div className="seller-form-section">
            <span>03 / SCHEDULE</span>
            <h2>Choose your auction window</h2>

            <div className="seller-form-grid">
              <label>
                Auction starts
                <input name="startsAt" type="datetime-local" required />
              </label>
              <label>
                Auction ends
                <input name="endsAt" type="datetime-local" required />
              </label>
            </div>
            <p className="seller-form-note">
              Your start time must be in the future. The end time must be later than the start time.
            </p>
          </div>

          {error && <div className="seller-error">{error}</div>}

          <div className="seller-submit-row">
            <p>Saving creates a private draft. It will not appear in the public marketplace until approved.</p>
            <button type="submit" className="seller-primary-button" disabled={saving || categoryLoading || categories.length === 0}>
              {saving ? "Saving draft..." : "Save auction draft ↗"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
