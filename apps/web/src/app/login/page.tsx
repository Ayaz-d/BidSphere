"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      await login(email.trim(), password);
      router.replace("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to log in.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-showcase">
        <Link href="/" className="auth-brand">
          <span className="brand-mark">B</span>
          <span>bid<span className="brand-light">sphere</span></span>
        </Link>

        <div className="auth-showcase-copy">
          <span className="auth-overline">THE ART OF THE AUCTION</span>
          <h1>Discover the<br /><em>extraordinary.</em></h1>
          <p>
            A world of remarkable objects, passionate collectors and
            opportunities worth competing for.
          </p>
        </div>

        <div className="auth-showcase-bottom">
          <span>CURATED FINDS. CONFIDENT BIDDING.</span>
          <span>© 2026 BIDSPHERE</span>
        </div>
      </div>

      <section className="auth-panel">
        <Link href="/" className="auth-back">← Back to marketplace</Link>

        <div className="auth-form-wrap">
          <div className="auth-eyebrow">WELCOME BACK</div>
          <h2>Sign in to <em>BidSphere.</em></h2>
          <p className="auth-subtitle">
            Your next extraordinary find could be one bid away.
          </p>

          <form onSubmit={handleSubmit} className="auth-form">
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />

            <div className="auth-label-row">
              <label htmlFor="password">Password</label>
            </div>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />

            {error && <div className="auth-error" role="alert">{error}</div>}

            <button className="auth-submit" type="submit" disabled={submitting}>
              {submitting ? "Signing you in..." : "Sign in"}
              <span>↗</span>
            </button>
          </form>

          <p className="auth-switch">
            New to BidSphere? <Link href="/register">Create an account</Link>
          </p>

          <div className="auth-security">
            <span>◇</span> Secure authentication · Your account is protected
          </div>
        </div>
      </section>
    </main>
  );
}
