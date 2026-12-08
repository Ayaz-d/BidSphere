"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

type Category = {
  id: string; name: string; slug: string; description: string | null;
  imageUrl: string | null; isActive: boolean; _count: { auctions: number };
};

export default function AdminCategoriesPage() {
  const { user, loading, accessToken } = useAuth();
  const [items, setItems] = useState<Category[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!user || user.role !== "ADMIN") return;
    try {
      const data = await apiRequest<{ categories: Category[] }>("/admin-catalog/categories", {}, accessToken ?? undefined);
      setItems(data.categories);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load categories."); }
  }, [user, accessToken]);

  useEffect(() => {
    let active = true;
    if (!loading && user?.role === "ADMIN") void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [loading, user, load]);

  function startEdit(c: Category) {
    setEditing(c.id); setName(c.name); setDescription(c.description || "");
    setError(""); setNotice("");
  }

  function reset() { setEditing(null); setName(""); setDescription(""); }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const payload = { name, description: description || null };
      if (editing) {
        await apiRequest(`/admin-catalog/categories/${editing}`, { method: "PATCH", body: JSON.stringify(payload) }, accessToken ?? undefined);
      } else {
        await apiRequest("/admin-catalog/categories", { method: "POST", body: JSON.stringify(payload) }, accessToken ?? undefined);
      }
      reset(); setNotice(editing ? "Category updated." : "Category created."); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save category."); }
    finally { setBusy(false); }
  }

  async function toggle(c: Category) {
    if (!window.confirm(`${c.isActive ? "Deactivate" : "Activate"} "${c.name}"?`)) return;
    setError(""); setNotice("");
    try {
      await apiRequest(`/admin-catalog/categories/${c.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: c.name, description: c.description, imageUrl: c.imageUrl, isActive: !c.isActive })
      }, accessToken ?? undefined);
      setNotice(`Category ${c.isActive ? "deactivated" : "activated"}.`); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update category."); }
  }

  if (loading) return <main className="admin-module">Loading...</main>;
  if (!user || user.role !== "ADMIN") return <main className="admin-module">Access denied.</main>;

  return <main className="admin-module">
    <div className="admin-module-header">
      <div><div className="admin-eyebrow">BIDSPHERE CONTROL ROOM</div><h1>Category management</h1>
      <p>Organise the marketplace and control which categories sellers can use.</p></div>
      <Link className="admin-back-link" href="/dashboard/admin">← Admin dashboard</Link>
    </div>
    {error && <p className="admin-error">{error}</p>}
    {notice && <p className="admin-success">{notice}</p>}
    <section className="admin-module-panel">
      <div className="admin-panel-heading"><h2>{editing ? "Edit category" : "Create category"}</h2></div>
      <form className="admin-category-form" onSubmit={save}>
        <label>Category name<input required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Musical Instruments" /></label>
        <label>Description<textarea maxLength={500} value={description} onChange={e => setDescription(e.target.value)} placeholder="Describe what belongs in this category..." /></label>
        <div className="admin-category-actions"><button type="submit" disabled={busy}>{busy ? "Saving..." : editing ? "Save changes" : "Create category"}</button>{editing && <button type="button" onClick={reset}>Cancel</button>}</div>
      </form>
    </section>
    <section className="admin-module-panel">
      <div className="admin-panel-heading"><h2>All categories</h2><span>{items.length} categories</span></div>
      <div className="admin-users-table-wrap"><table className="admin-users-table">
        <thead><tr><th>Category</th><th>Slug</th><th>Listings</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>{items.map(c => <tr key={c.id}>
          <td><strong>{c.name}</strong><small>{c.description || "No description"}</small></td>
          <td>{c.slug}</td><td>{c._count.auctions}</td>
          <td><span className="admin-status">{c.isActive ? "ACTIVE" : "INACTIVE"}</span></td>
          <td><button className="admin-action" onClick={() => startEdit(c)}>Edit</button>{" "}<button className="admin-action" onClick={() => void toggle(c)}>{c.isActive ? "Deactivate" : "Activate"}</button></td>
        </tr>)}</tbody>
      </table></div>
      {items.length === 0 && <p>No categories found.</p>}
    </section>
  </main>;
}


