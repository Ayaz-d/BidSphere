"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

type Conversation = { id: string; updatedAt: string; participants: { user: { id: string; name: string } }[]; messages: { body: string; senderId: string; createdAt: string }[] };

export default function MessagesPage() {
  const { user, loading, accessToken } = useAuth();
  const [items, setItems] = useState<Conversation[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!accessToken) return;
    try { const result = await apiRequest<{ conversations: Conversation[] }>("/conversations", {}, accessToken); setItems(result.conversations); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load conversations."); }
  }, [accessToken]);
  useEffect(() => {
    let active = true;
    if (user) void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [user, load]);
  if (loading) return <main className="admin-module">Loading messages...</main>;
  if (!user) return <main className="admin-module">Sign in to view messages.</main>;
  return <main className="admin-module"><div className="admin-module-header"><div><div className="admin-eyebrow">BIDSPHERE ACCOUNT</div><h1>Messages</h1><p>Private conversations with buyers and sellers.</p></div><Link className="admin-back-link" href="/dashboard">← Account</Link></div>{error && <p className="admin-error" role="alert">{error}</p>}{items.length ? items.map((item) => <Link className="admin-report-card conversation-card" href={`/dashboard/messages/${item.id}`} key={item.id}><span>{item.participants.map((p) => p.user.name).join(", ") || "Conversation"}</span><p>{item.messages[0]?.body || "Start the conversation"}</p><small>{item.messages[0] ? new Date(item.messages[0].createdAt).toLocaleString("en-IN") : new Date(item.updatedAt).toLocaleString("en-IN")}</small></Link>) : <section className="admin-module-panel"><p className="admin-empty">No conversations yet. Open a message from an auction detail page.</p><Link href="/#auctions">Explore auctions ↗</Link></section>}</main>;
}
