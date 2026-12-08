"use client";
import { Suspense } from "react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { apiRequest, ApiRequestError, API_BASE_URL } from "@/lib/api";

type Category = {
  id: string;
  name: string;
};

type AuctionImage = {
  id: string;
  url: string;
  altText?: string | null;
};

type Auction = {
  id: string;
  title: string;
  description: string;
  condition: string;
  categoryId: string;
  startingPricePaise: number;
  currentBidPaise: number;
  reservePricePaise: number | null;
  bidIncrementPaise: number;
  startsAt: string;
  endsAt: string;
  status: string;
  images: AuctionImage[];
};

type AuctionsResponse = {
  auctions: Auction[];
};

type CategoriesResponse = {
  categories: Category[];
};

function toLocalDateTime(value: string) {
  const date = new Date(value);
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000)
    .toISOString()
    .slice(0, 16);
}

function rupees(paise: number) {
  return (paise / 100).toString();
}

function EditAuctionPageContent() {
  const params = useParams<{ id: string }>();
  const auctionId = String(params.id);
  const router = useRouter();
  const { user, accessToken, loading: authLoading, refreshAccessToken } = useAuth();

  const [auction, setAuction] = useState<Auction | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [condition, setCondition] = useState("Very Good");
  const [categoryId, setCategoryId] = useState("");
  const [startingPrice, setStartingPrice] = useState("");
  const [reservePrice, setReservePrice] = useState("");
  const [bidIncrement, setBidIncrement] = useState("100");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const sellerRequest = useCallback(async <T,>(path: string, options: RequestInit = {}): Promise<T> => {
    let token = accessToken ?? await refreshAccessToken();
    try {
      return await apiRequest<T>(path, options, token);
    } catch (err) {
      if (!(err instanceof ApiRequestError) || err.status !== 401) throw err;
      token = await refreshAccessToken();
      return apiRequest<T>(path, options, token);
    }
  }, [accessToken, refreshAccessToken]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [auctionResult, categoryResult] = await Promise.all([
        sellerRequest<AuctionsResponse>(
          "/auctions/seller/auctions",
          {}
        ),
        apiRequest<CategoriesResponse>(
          "/auctions/categories"
        )
      ]);

      const found = auctionResult.auctions.find(
        (item) => item.id === auctionId
      );

      if (!found) {
        setError("Auction not found or you do not have permission to edit it.");
        setAuction(null);
        return;
      }

      if (!["DRAFT", "REJECTED"].includes(found.status)) {
        setError("Only draft or rejected auctions can be edited.");
        setAuction(found);
        return;
      }

      setAuction(found);
      setCategories(categoryResult.categories);
      setTitle(found.title);
      setDescription(found.description);
      setCondition(found.condition);
      setCategoryId(found.categoryId);
      setStartingPrice(rupees(found.startingPricePaise));
      setReservePrice(
        found.reservePricePaise == null
          ? ""
          : rupees(found.reservePricePaise)
      );
      setBidIncrement(rupees(found.bidIncrementPaise));
      setStartsAt(toLocalDateTime(found.startsAt));
      setEndsAt(toLocalDateTime(found.endsAt));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load auction.");
    } finally {
      setLoading(false);
    }
  }, [sellerRequest, auctionId]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/login");
      return;
    }

    if (!authLoading && user && user.role !== "SELLER" && user.role !== "ADMIN") {
      router.replace("/dashboard");
      return;
    }

    if (!authLoading && user && (user.role === "SELLER" || user.role === "ADMIN")) {
      void Promise.resolve().then(() => void loadData());
    }
  }, [authLoading, user, router, loadData]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auction) return;

    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const shouldSubmit = submitter?.value === "submit";

    setError("");
    setSuccess("");

    const start = new Date(startsAt);
    const end = new Date(endsAt);
    const starting = Number(startingPrice);
    const reserve = reservePrice.trim() === "" ? null : Number(reservePrice);
    const increment = Number(bidIncrement);

    if (!Number.isFinite(starting) || starting <= 0) {
      setError("Enter a valid starting price.");
      return;
    }

    if (!Number.isFinite(increment) || increment <= 0) {
      setError("Enter a valid bid increment.");
      return;
    }

    if (reserve !== null && (!Number.isFinite(reserve) || reserve < starting)) {
      setError("Reserve price must be at least the starting price.");
      return;
    }

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      setError("Auction end date must be after its start date.");
      return;
    }

    setSaving(true);

    try {
      await sellerRequest(
        `/auctions/seller/auctions/${auction.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim(),
            condition,
            categoryId,
            startingPricePaise: Math.round(starting * 100),
            reservePricePaise: reserve === null ? null : Math.round(reserve * 100),
            bidIncrementPaise: Math.round(increment * 100),
            startsAt: start.toISOString(),
            endsAt: end.toISOString()
          })
        }
      );

      if (shouldSubmit) {
        await sellerRequest(
          `/auctions/seller/auctions/${auction.id}/submit`,
          { method: "POST" }
        );

        setSuccess("Auction submitted successfully for admin approval.");
        router.push("/dashboard/seller");
      } else {
        setSuccess("Auction details saved successfully.");
        await loadData();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save changes.");
    } finally {
      setSaving(false);
    }
  }

  async function handleUpload() {
    if (!auction || selectedFiles.length === 0) return;

    if (selectedFiles.some((file) => file.size > 5 * 1024 * 1024)) {
      setError("Each image must be 5 MB or smaller.");
      return;
    }

    if (selectedFiles.length + auction.images.length > 8) {
      setError("You can have a maximum of 8 images per auction.");
      return;
    }

    setUploading(true);
    setError("");
    setSuccess("");

    try {
      const formData = new FormData();
      selectedFiles.forEach((file) => formData.append("images", file));

      await sellerRequest(
        `/auctions/seller/auctions/${auction.id}/images`,
        { method: "POST", body: formData }
      );

      setSelectedFiles([]);
      setSuccess("Images uploaded successfully.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Image upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteImage(imageId: string) {
    if (!auction) return;
    if (!window.confirm("Delete this auction image?")) return;

    setError("");
    setSuccess("");

    try {
      await sellerRequest(
        `/auctions/seller/auctions/${auction.id}/images/${imageId}`,
        { method: "DELETE" }
      );

      setSuccess("Image deleted.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete image.");
    }
  }

  if (authLoading || loading) {
    return <main className="seller-edit-page"><p>Loading auction...</p></main>;
  }

  if (!auction) {
    return (
      <main className="seller-edit-page">
        <button type="button" className="seller-edit-back" onClick={() => router.push("/dashboard/seller")}>
          ← Back to seller dashboard
        </button>
        <p className="seller-edit-error">{error || "Auction could not be loaded."}</p>
      </main>
    );
  }

  return (
    <main className="seller-edit-page">
      <div className="seller-edit-header">
        <button type="button" className="seller-edit-back" onClick={() => router.push("/dashboard/seller")}>
          ← Seller dashboard
        </button>
        <p className="seller-edit-eyebrow">SELLER STUDIO / LISTINGS</p>
        <h1>Edit your auction</h1>
        <p>Update your listing details and manage its product photographs.</p>
        <span className="seller-edit-status">{auction.status.replaceAll("_", " ")}</span>
      </div>

      {error && <div className="seller-edit-message seller-edit-error">{error}</div>}
      {success && <div className="seller-edit-message seller-edit-success">{success}</div>}

      <section className="seller-edit-section">
        <div className="seller-edit-section-heading">
          <div>
            <p className="seller-edit-eyebrow">01 / PHOTOGRAPHY</p>
            <h2>Listing images</h2>
            <p>JPEG, PNG or WebP. Maximum 5 MB each, up to 8 images.</p>
          </div>
          <span>{auction.images.length}/8 images</span>
        </div>

        {auction.images.length > 0 ? (
          <div className="seller-edit-gallery">
            {auction.images.map((image) => (
              <div className="seller-edit-image" key={image.id}>
                <img src={`${API_BASE_URL}${image.url}`} alt={image.altText || auction.title} />
                <button type="button" onClick={() => void handleDeleteImage(image.id)}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="seller-edit-empty">No images uploaded yet.</p>
        )}

        <div className="seller-edit-upload">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(event) => setSelectedFiles(Array.from(event.target.files || []))}
          />
          <button
            type="button"
            onClick={() => void handleUpload()}
            disabled={uploading || selectedFiles.length === 0}
          >
            {uploading ? "Uploading..." : `Upload ${selectedFiles.length || ""} image${selectedFiles.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </section>

      <form className="seller-edit-form" onSubmit={handleSave}>
        <div className="seller-edit-section-heading">
          <div>
            <p className="seller-edit-eyebrow">02 / LISTING DETAILS</p>
            <h2>Describe your item</h2>
          </div>
        </div>

        <label>
          Auction title
          <input value={title} onChange={(event) => setTitle(event.target.value)} minLength={8} maxLength={120} required />
        </label>

        <label>
          Description
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} minLength={40} maxLength={5000} rows={6} required />
        </label>

        <div className="seller-edit-grid">
          <label>
            Category
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} required>
              <option value="">Select category</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </label>

          <label>
            Condition
            <select value={condition} onChange={(event) => setCondition(event.target.value)} required>
              {["New", "Like New", "Very Good", "Good", "Fair", "For Parts"].map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>

          <label>
            Starting price (₹)
            <input type="number" min="1" step="0.01" value={startingPrice} onChange={(event) => setStartingPrice(event.target.value)} required />
          </label>

          <label>
            Reserve price (₹) — optional
            <input type="number" min="1" step="0.01" value={reservePrice} onChange={(event) => setReservePrice(event.target.value)} />
          </label>

          <label>
            Minimum bid increment (₹)
            <input type="number" min="1" step="0.01" value={bidIncrement} onChange={(event) => setBidIncrement(event.target.value)} required />
          </label>

          <label>
            Auction starts
            <input type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} required />
          </label>

          <label>
            Auction ends
            <input type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} required />
          </label>
        </div>

        <div className="seller-edit-actions">
          <button type="button" className="seller-edit-cancel" onClick={() => router.push("/dashboard/seller")}>
            Cancel
          </button>
          <button type="submit" name="action" value="save" disabled={saving}>
            {saving ? "Saving..." : "Save changes"}
          </button>
          <button type="submit" name="action" value="submit" disabled={saving}>
            {saving ? "Processing..." : "Submit for approval"}
          </button>
        </div>
      </form>
    </main>
  );
}

export default function EditAuctionPage() {
  return (
    <Suspense fallback={<div className="dashboard-loading">Loading auction editor...</div>}>
      <EditAuctionPageContent />
    </Suspense>
  );
}

