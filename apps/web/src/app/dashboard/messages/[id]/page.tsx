"use client";

import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

type Message = { id: string; senderId: string; body: string; createdAt: string; sender: { id: string; name: string } };

export default function ConversationPage() { return <Suspense fallback={<main className="admin-module">Loading conversation...</main>}><ConversationContent /></Suspense>; }

function ConversationContent() {
  const params = useParams<{ id: string }>();
  const { user, loading, accessToken } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!accessToken) return;
    try { const result = await apiRequest<{ messages: Message[] }>(`/conversations/${params.id}/messages`, {}, accessToken); setMessages(result.messages); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Conversation is unavailable."); }
  }, [accessToken, params.id]);
  useEffect(() => {
    if (!user) return;
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    const timer = window.setInterval(() => void load(), 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [user, load]);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || !body.trim()) return;
    setBusy(true); setError("");
    try { await apiRequest(`/conversations/${params.id}/messages`, { method: "POST", body: JSON.stringify({ body }) }, accessToken); setBody(""); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Message could not be sent."); }
    finally { setBusy(false); }
  }
  if (loading) return <main className="admin-module">Loading conversation...</main>;
  if (!user) return <main className="admin-module">Sign in to view messages.</main>;
  return <main className="admin-module"><div className="admin-module-header"><div><div className="admin-eyebrow">BIDSPHERE MESSAGES</div><h1>Conversation</h1></div><Link className="admin-back-link" href="/dashboard/messages">← All messages</Link></div>{error && <p className="admin-error" role="alert">{error}</p>}<section className="conversation-thread" aria-live="polite">{messages.length ? messages.map((message) => <article className={message.senderId === user.id ? "message-bubble message-own" : "message-bubble"} key={message.id}><strong>{message.sender.name}</strong><p>{message.body}</p><time>{new Date(message.createdAt).toLocaleString("en-IN")}</time></article>) : <p className="admin-empty">No messages yet. Send a message to begin.</p>}</section><form className="conversation-compose" onSubmit={send}><label htmlFor="message-body">Message</label><textarea id="message-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={3} required placeholder="Write a message..." /><small>{body.length}/4000</small><button disabled={busy || !body.trim()}>{busy ? "Sending..." : "Send message"}</button></form></main>;
}
