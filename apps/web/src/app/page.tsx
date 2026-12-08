"use client";

import { useEffect, useState } from "react";
import { apiRequest, API_BASE_URL } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

type Auction = {
  id: string; title: string; status: "LIVE" | "SCHEDULED"; startsAt: string; endsAt: string;
  startingPricePaise: number; currentBidPaise: number; images: { url: string; altText?: string | null }[];
  category: { name: string; slug: string }; _count: { bids: number };
};
type Category = { id: string; name: string; slug: string };

const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);
const duration = (value: string) => {
  const seconds = Math.max(0, Math.floor((new Date(value).getTime() - Date.now()) / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days}d ${hours}h left` : `${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m left`;
};
export default function Home() {
  const { user, accessToken } = useAuth();
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("ending");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [savedState, setSavedState] = useState<{ token: string | null; ids: string[] }>({ token: null, ids: [] });
  const saved = savedState.token === accessToken ? savedState.ids : [];
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [marketError, setMarketError] = useState("");

  useEffect(() => {
    const query = new URLSearchParams({ limit: "9", page: String(page), sort });
    if (search.trim()) query.set("search", search.trim());
    if (category) query.set("category", category);
    if (status) query.set("status", status);
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      void apiRequest<{ auctions: Auction[]; categories: Category[]; pagination: { total: number; pages: number } }>(`/auctions?${query}`)
        .then((data) => { if (active) { setAuctions(data.auctions); setCategories(data.categories); setTotal(data.pagination.total); setPages(data.pagination.pages); setMarketError(""); } })
        .catch((error) => { if (active) setMarketError(error instanceof Error ? error.message : "Marketplace is unavailable."); })
        .finally(() => { if (active) setLoading(false); });
    }, search.trim() ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [category, page, search, sort, status]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    void apiRequest<{ items: { auctionId: string }[] }>("/watchlist", {}, accessToken)
      .then((data) => { if (active) setSavedState({ token: accessToken, ids: data.items.map((item) => item.auctionId) }); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [accessToken]);

  const filtered = auctions;

  async function toggleSaved(id: string) {
    if (!accessToken) { setMarketError("Sign in to save auctions to your watchlist."); return; }
    try {
      if (saved.includes(id)) {
        await apiRequest(`/watchlist/${id}`, { method: "DELETE" }, accessToken);
        setSavedState((current) => ({ token: accessToken, ids: (current.token === accessToken ? current.ids : []).filter((item) => item !== id) }));
      } else {
        await apiRequest(`/watchlist/${id}`, { method: "POST", body: JSON.stringify({}) }, accessToken);
        setSavedState((current) => ({ token: accessToken, ids: [...(current.token === accessToken ? current.ids : []), id] }));
      }
    } catch (error) { setMarketError(error instanceof Error ? error.message : "Could not update your watchlist."); }
  }

  function updateFilter(setter: (value: string) => void, value: string) {
    setter(value);
    setPage(1);
  }

  return (
    <main>
      <div className="announcement">
        <span>&#10022;</span> Discover extraordinary finds. Bid with confidence.
        <a href="#auctions">Explore auctions &#8599;</a>
      </div>

      <header className="site-header">
        <a className="brand" href="#">
          <span className="brand-mark">B</span>
          <span>bid<span className="brand-light">sphere</span><small>THE ART OF THE AUCTION</small></span>
        </a>
        <nav className="desktop-nav">
          <a className="active" href="#auctions">Explore</a>
          <a href="#categories">Categories</a>
          <a href="#how">How it works</a>
        </nav>
        <div className="header-actions">
          <a className="sell-link" href="#sell">Sell an item <span>&#8599;</span></a>
          {user ? <a className="login-link" href="/dashboard">My account</a> : <a className="login-link" href="/login">Log in</a>}
          {!user && <a className="signup-button" href="/register">Get started <span>&#8599;</span></a>}
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-line" /> THE MARKETPLACE FOR THE EXCEPTIONAL</div>
          <h1>Not just owned.<br /> <em>Earned.</em></h1>
          <p className="hero-description">
            Discover rare finds, timeless pieces and extraordinary objects.
            Your next great acquisition starts with a bid.
          </p>
          <div className="hero-buttons">
            <a className="button-dark" href="#auctions">Explore live auctions <span>&#8599;</span></a>
            <a className="button-text" href="#how">How it works <span>&#8594;</span></a>
          </div>
          <div className="hero-stats">
            <div><strong>{auctions.length}<span>+</span></strong><small>Auctions in view</small></div>
            <div><strong>Live<span>.</span></strong><small>Server timed bidding</small></div>
            <div><strong>₹<span>.</span></strong><small>Prices shown in INR</small></div>
          </div>
        </div>
        <div className="hero-visual">
          <img
            src="https://images.unsplash.com/photo-1511499767150-a48a237f0083?w=1400&q=90"
            alt="Luxury vintage sunglasses and accessories"
          />
          <div className="hero-image-shade" />
          <div className="hero-image-label">
            <span>CURATED DISCOVERY &#183; 001</span>
            <strong>Objects with a story.</strong>
            <small>Find something extraordinary.</small>
          </div>
          <div className="floating-note">
            <span className="live-dot" />
            <div><strong>Live bidding</strong><small>Happening right now</small></div>
          </div>
          <div className="image-index">01 <span>/</span> 04</div>
        </div>
      </section>

      <section className="trust-strip">
        <span>&#10035; AUTHENTICITY FIRST</span>
        <i />
        <span>&#8599; TRANSPARENT BIDDING</span>
        <i />
        <span>&#9671; SECURE CHECKOUT</span>
        <i />
        <span>&#10022; CURATED FINDS</span>
      </section>

      <section className="auction-section" id="auctions">
        <div className="section-heading">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" /> THE COLLECTION</div>
            <h2>Find your next <em>something.</em></h2>
            <p>{total.toLocaleString("en-IN")} approved auctions. One-of-a-kind pieces from BidSphere sellers.</p>
          </div>
          <a className="view-all" href="#auctions">View all auctions <span>&#8599;</span></a>
        </div>

        <div className="auction-toolbar" id="categories">
          <div className="category-list">
            {[{ id: "all", name: "All items", slug: "" }, ...categories].map((item) => (
              <button
                key={item.id}
                className={category === item.slug ? "category active-category" : "category"}
                onClick={() => updateFilter(setCategory, item.slug)}
              >{item.name}</button>
            ))}
          </div>
          <label className="search-box">
            <span>&#8981;</span>
            <input value={search} onChange={(e) => updateFilter(setSearch, e.target.value)} placeholder="Search auctions..." aria-label="Search auctions" />
            <kbd>Ctrl K</kbd>
          </label>
          <label className="market-select">Status
            <select value={status} onChange={(e) => updateFilter(setStatus, e.target.value)}><option value="">Live and upcoming</option><option value="LIVE">Live now</option><option value="SCHEDULED">Coming soon</option></select>
          </label>
          <label className="market-select">Sort
            <select value={sort} onChange={(e) => updateFilter(setSort, e.target.value)}><option value="ending">Ending soon</option><option value="newest">Recently added</option><option value="most_bids">Most bids</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option></select>
          </label>
        </div>

        {marketError && <p role="alert" className="empty-state">{marketError}</p>}
        <div className="auction-grid">
          {loading && auctions.length === 0 ? <div className="empty-state">Loading auctions...</div> : filtered.map((item) => (
            <article className="auction-card" key={item.id}>
              <div className="auction-image">
                {item.images[0] && <img src={item.images[0].url.startsWith("http") ? item.images[0].url : `${API_BASE_URL}${item.images[0].url}`} alt={item.images[0].altText || item.title} />}
                <span className="item-tag">{item.status === "LIVE" ? "Live auction" : "Coming soon"}</span>
                <button
                  className={saved.includes(item.id) ? "save-button is-saved" : "save-button"}
                  onClick={() => toggleSaved(item.id)}
                  aria-label={saved.includes(item.id) ? "Remove from watchlist" : "Save auction"}
                  aria-pressed={saved.includes(item.id)}
                >{saved.includes(item.id) ? "♥" : "♡"}</button>
              </div>
              <div className="auction-info">
                <div className="item-category">{item.category.name} <span>·</span> {item.status}</div>
                <h3>{item.title}</h3>
                <div className="bid-row">
                  <div><small>{item._count.bids ? "Current bid" : "Starting bid"}</small><strong>{money(item.currentBidPaise || item.startingPricePaise)}</strong></div>
                  <div className="bid-count"><strong>{item._count.bids}</strong><small> bids</small></div>
                </div>
                <div className="card-footer">
                  <span>{duration(item.status === "LIVE" ? item.endsAt : item.startsAt)}</span>
                  <a href={`/auctions/${item.id}`}>{item.status === "LIVE" ? "Place bid" : "View auction"} <span>↗</span></a>
                </div>
              </div>
            </article>
          ))}
          {!loading && filtered.length === 0 && !marketError && <div className="empty-state">No approved auctions are available for this search.</div>}
        </div>
        <nav className="market-pagination" aria-label="Auction pages"><button disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Previous</button><span>Page {page} of {pages}</span><button disabled={page >= pages || loading} onClick={() => setPage((current) => current + 1)}>Next</button></nav>
      </section>

      <section className="seller-banner" id="sell">
        <div><div className="eyebrow"><span className="eyebrow-line" /> HAVE SOMETHING SPECIAL?</div>
          <h2>Your treasures deserve<br /><em>a bigger audience.</em></h2>
          <p>List your item, reach passionate collectors and let the market decide its value.</p>
          <a className="button-light" href="/register">Start selling <span>&#8599;</span></a>
        </div>
        <div className="seller-decoration">B<span>.</span></div>
      </section>

      <section className="how-section" id="how">
        <div className="eyebrow"><span className="eyebrow-line" /> SIMPLE BY DESIGN</div>
        <h2>Good things come to those <em>who bid.</em></h2>
        <div className="steps">
          <div><span>01</span><h3>Discover</h3><p>Explore unique listings from sellers and collectors.</p></div>
          <div><span>02</span><h3>Compete</h3><p>Place your bid and follow the action in real time.</p></div>
          <div><span>03</span><h3>Own it</h3><p>Win the auction and complete your secure checkout.</p></div>
        </div>
      </section>

      <footer className="footer">
        <a className="brand footer-brand" href="#"><span className="brand-mark">B</span><span>bid<span className="brand-light">sphere</span><small>THE ART OF THE AUCTION</small></span></a>
        <p>Extraordinary finds. Exceptional stories.</p>
        <span>&#169; 2026 BidSphere. All rights reserved.</span>
      </footer>
    </main>
  );
}



