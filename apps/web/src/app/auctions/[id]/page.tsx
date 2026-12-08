"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useRouter } from "next/navigation";
import { apiRequest, API_BASE_URL } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

type Auction = {
  id: string; title: string; slug: string; description: string; condition: string; status: string;
  startingPricePaise: number; currentBidPaise: number; bidIncrementPaise: number;
  startsAt: string; endsAt: string; reservePricePaise: number | null;
  seller: { id: string; name: string }; category: { name: string }; winner: { id: string; name: string } | null;
  images: { id: string; url: string; altText: string | null }[]; _count: { bids: number };
};
type Bid = { id: string; amountPaise: number; createdAt: string; bidder: { name: string } };
const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

export default function AuctionDetailPage() {
  return <Suspense fallback={<main className="auction-detail">Loading auction...</main>}><AuctionDetailContent /></Suspense>;
}

function AuctionDetailContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, accessToken } = useAuth();
  const [auction, setAuction] = useState<Auction | null>(null);
  const [bids, setBids] = useState<Bid[]>([]);
  const [amount, setAmount] = useState("");
  const [proxyMax, setProxyMax] = useState("");
  const [proxyFeedback, setProxyFeedback] = useState("");
  const [proxyFailure, setProxyFailure] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [gallerySelection, setGallerySelection] = useState<{ auctionId: string; index: number } | null>(null);
  const imageIndex = gallerySelection?.auctionId === String(params.id) ? gallerySelection.index : 0;
  const setImageIndex = (index: number) => setGallerySelection({ auctionId: String(params.id), index });
  const [reportReason, setReportReason] = useState("COUNTERFEIT");
  const [reportDetails, setReportDetails] = useState("");
  const [watchNotice, setWatchNotice] = useState("");

  const refresh = useCallback(async () => {
    const [detail, history] = await Promise.all([
      apiRequest<{ auction: Auction }>(`/auctions/${encodeURIComponent(params.id)}`),
      apiRequest<{ bids: Bid[] }>(`/auctions/${encodeURIComponent(params.id)}/bids`).catch(() => ({ bids: [] }))
    ]);
    setAuction(detail.auction);
    setBids(history.bids);
  }, [params.id]);

  useEffect(() => {
    let active = true;
    const load = () => void refresh().catch((e) => { if (active) setError(e instanceof Error ? e.message : "Auction is unavailable."); });
    load();
    const timer = window.setInterval(load, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [refresh]);

  useEffect(() => {
    const source = new EventSource(`${API_BASE_URL}/api/auctions/${encodeURIComponent(params.id)}/events`);
    const onAuctionEvent = () => { void refresh().catch(() => undefined); };
    source.addEventListener("auction:bid", onAuctionEvent);
    source.addEventListener("auction:status", onAuctionEvent);
    return () => source.close();
  }, [params.id, refresh]);

  async function placeBid(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken) { setError("Sign in to place a bid."); return; }
    const rupees = Number(amount);
    if (!Number.isFinite(rupees) || rupees <= 0 || !Number.isInteger(rupees * 100)) {
      setError("Enter a valid bid amount in rupees."); return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiRequest<{ message: string }>(`/auctions/${encodeURIComponent(params.id)}/bids`, {
        method: "POST", body: JSON.stringify({ amountPaise: Math.round(rupees * 100) })
      }, accessToken);
      setNotice(response.message); setAmount(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Bid could not be placed."); }
    finally { setBusy(false); }
  }

  async function placeProxyBid(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProxyFailure(""); setProxyFeedback("");
    if (!accessToken) { setProxyFailure("Sign in to place a proxy bid."); return; }
    const rupees = Number(proxyMax);
    if (!Number.isFinite(rupees) || rupees <= 0 || !Number.isInteger(rupees * 100)) { setProxyFailure("Enter a valid maximum in rupees."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiRequest<{ message: string }>(`/auctions/${encodeURIComponent(params.id)}/proxy-bids`, { method: "POST", body: JSON.stringify({ maxBidPaise: Math.round(rupees * 100) }) }, accessToken);
      setProxyFeedback(response.message); setProxyMax("");
      // The server has committed the private maximum. A later refresh failure
      // must not make that successful save appear to have failed.
      try { await refresh(); } catch { /* periodic refresh will retry */ }
    } catch (e) { setProxyFailure(e instanceof Error ? e.message : "Proxy bid could not be placed."); }
    finally { setBusy(false); }
  }

  async function contactSeller() {
    if (!accessToken) { setError("Sign in to message the seller."); return; }
    setBusy(true); setError("");
    try {
      const response = await apiRequest<{ conversationId: string }>("/conversations/open", { method: "POST", body: JSON.stringify({ auctionId: auction?.id }) }, accessToken);
      router.push(`/dashboard/messages/${response.conversationId}`);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not open a conversation."); }
    finally { setBusy(false); }
  }

  async function watchAuction() {
    if (!accessToken) { setError("Sign in to save this auction."); return; }
    setBusy(true); setError(""); setWatchNotice("");
    try { await apiRequest(`/watchlist/${auction?.id}`, { method: "POST", body: JSON.stringify({}) }, accessToken); setWatchNotice("Auction saved to your watchlist."); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save this auction."); }
    finally { setBusy(false); }
  }

  async function reportAuction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken) { setError("Sign in to report a listing."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiRequest<{ message: string }>(`/reports/auctions/${auction?.id}`, { method: "POST", body: JSON.stringify({ reason: reportReason, details: reportDetails }) }, accessToken);
      setNotice(response.message); setReportDetails("");
    } catch (e) { setError(e instanceof Error ? e.message : "Report could not be submitted."); }
    finally { setBusy(false); }
  }

  if (!auction) return <main className="auction-detail"><Link href="/">&#8592; Marketplace</Link><p>{error || "Loading auction..."}</p></main>;
  const minimum = auction.currentBidPaise + auction.bidIncrementPaise;
  const image = auction.images[imageIndex];

  return <main className="auction-detail">
    <header><Link href="/">&#8592; BidSphere</Link><Link href="/dashboard">My account</Link></header>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {notice && <p className="admin-success" role="status">{notice}</p>}
    <section className="auction-detail-grid">
      <div>
        <div className="auction-detail-image">{image ? <img src={image.url.startsWith("http") ? image.url : `${API_BASE_URL}${image.url}`} alt={image.altText || auction.title} /> : <p>No listing images</p>}</div>
        {auction.images.length > 1 && <div className="auction-gallery-thumbs" aria-label="Auction image gallery">{auction.images.map((galleryImage, index) => <button type="button" className={imageIndex === index ? "selected" : ""} key={galleryImage.id} onClick={() => setImageIndex(index)} aria-label={`Show image ${index + 1}`}><img src={galleryImage.url.startsWith("http") ? galleryImage.url : `${API_BASE_URL}${galleryImage.url}`} alt="" /></button>)}</div>}
      </div>
      <div className="auction-detail-copy">
        <span className="seller-kicker">{auction.category.name} &#183; {auction.status}</span>
        <h1>{auction.title}</h1>
        <p>{auction.description}</p>
        <dl><div><dt>Condition</dt><dd>{auction.condition}</dd></div><div><dt>Seller</dt><dd>{auction.seller.name}</dd></div><div><dt>{auction.status === "LIVE" ? "Closes" : auction.status === "SCHEDULED" ? "Starts" : "Ended"}</dt><dd>{new Date(auction.status === "LIVE" ? auction.endsAt : auction.startsAt).toLocaleString("en-IN")}</dd></div><div><dt>{auction.status === "LIVE" ? "Started" : "Auction end"}</dt><dd>{new Date(auction.status === "LIVE" ? auction.startsAt : auction.endsAt).toLocaleString("en-IN")}</dd></div></dl>
        <div className="auction-detail-price"><span>{auction._count.bids ? "Current bid" : "Starting bid"}</span><strong>{money(auction.currentBidPaise || auction.startingPricePaise)}</strong><small>{auction._count.bids} bids &#183; Minimum next bid {money(minimum)}</small></div>
        {auction.status === "LIVE" && <form onSubmit={placeBid} className="auction-bid-form">
          <label htmlFor="bid-amount">Your bid (&#8377;)</label>
          <input id="bid-amount" inputMode="decimal" type="number" min={minimum / 100} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          <button disabled={busy || user?.id === auction.seller.id}>{busy ? "Placing bid..." : user?.id === auction.seller.id ? "You cannot bid on your listing" : "Place bid"}</button>
        </form>}
        {auction.status === "LIVE" && <form onSubmit={placeProxyBid} className="auction-bid-form">
          <label htmlFor="proxy-max">Maximum proxy bid (&#8377;) &#183; kept private</label>
          <input id="proxy-max" inputMode="decimal" type="number" min={minimum / 100} step="0.01" value={proxyMax} onChange={(e) => { setProxyMax(e.target.value); setProxyFailure(""); setProxyFeedback(""); }} required aria-describedby="proxy-guidance proxy-feedback" />
          <small id="proxy-guidance">Enter the most you are willing to pay. The auction will only rise as needed, and this limit stays private.</small>
          <button disabled={busy || user?.id === auction.seller.id}>{busy ? "Saving maximum..." : "Set proxy maximum"}</button>
          {proxyFailure && <p id="proxy-feedback" className="auction-inline-feedback is-error" role="alert">{proxyFailure}</p>}
          {proxyFeedback && <p id="proxy-feedback" className="auction-inline-feedback is-success" role="status">{proxyFeedback}</p>}
        </form>}
        {user?.id !== auction.seller.id && <button className="auction-secondary-action" type="button" disabled={busy} onClick={() => void contactSeller()}>Message seller</button>}
        {watchNotice && <p className="admin-success" role="status">{watchNotice}</p>}
        {user?.id !== auction.seller.id && auction.status !== "ENDED" && <button className="auction-secondary-action" type="button" disabled={busy} onClick={() => void watchAuction()}>Add to watchlist</button>}
        {user?.id !== auction.seller.id && <form onSubmit={reportAuction} className="auction-bid-form auction-report-form">
          <label htmlFor="report-reason">Report listing</label>
          <select id="report-reason" value={reportReason} onChange={(e) => setReportReason(e.target.value)}><option value="COUNTERFEIT">Suspected counterfeit</option><option value="MISLEADING">Misleading description</option><option value="PROHIBITED">Prohibited item</option><option value="FRAUD">Suspected fraud</option><option value="OTHER">Other concern</option></select>
          <textarea value={reportDetails} onChange={(e) => setReportDetails(e.target.value)} placeholder="Add details for the moderation team (optional)" maxLength={2000} rows={3} />
          <button type="submit" disabled={busy}>Submit report</button>
        </form>}
      </div>
    </section>
    {auction.status === "ENDED" && <section className="auction-result" role="status">{auction.winner ? <><strong>Auction won by {auction.winner.name}</strong><span>Winning bid: {money(auction.currentBidPaise)}</span></> : <strong>Auction ended without a qualifying winner.</strong>}</section>}
    <section className="auction-bid-history"><h2>Recent bids</h2>{bids.length ? bids.map((bid) => <div key={bid.id}><span>{bid.bidder.name}</span><strong>{money(bid.amountPaise)}</strong><time>{new Date(bid.createdAt).toLocaleString("en-IN")}</time></div>) : <p>No bids have been placed yet.</p>}</section>
  </main>;
}


