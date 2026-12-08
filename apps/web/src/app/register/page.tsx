"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";

export default function RegisterPage() {
  const router = useRouter();
  const { register } = useAuth();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Your passwords do not match.");
      return;
    }

    setSubmitting(true);

    try {
      await register(name.trim(), email.trim(), password);
      router.replace("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create account.");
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
          <span className="auth-overline">YOUR STORY STARTS HERE</span>
          <h1>Find it.<br /><em>Win it.</em></h1>
          <p>
            Join a community built around remarkable discoveries,
            transparent auctions and the thrill of the bid.
          </p>
        </div>

        <div className="auth-showcase-bottom">
          <span>EXTRAORDINARY FINDS. EXCEPTIONAL STORIES.</span>
          <span>© 2026 BIDSPHERE</span>
        </div>
      </div>

      <section className="auth-panel">
        <Link href="/" className="auth-back">← Back to marketplace</Link>

        <div className="auth-form-wrap">
          <div className="auth-eyebrow">BECOME A MEMBER</div>
          <h2>Create your <em>account.</em></h2>
          <p className="auth-subtitle">
            Start discovering, collecting and competing.
          </p>

          <form onSubmit={handleSubmit} className="auth-form">
            <label htmlFor="name">Full name</label>
            <input
              id="name"
              type="text"
              autoComplete="name"
              placeholder="Your full name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              minLength={2}
              maxLength={80}
              required
            />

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

            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              required
            />

            <label htmlFor="confirmPassword">Confirm password</label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              placeholder="Enter your password again"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />

            {error && <div className="auth-error" role="alert">{error}</div>}

            <button className="auth-submit" type="submit" disabled={submitting}>
              {submitting ? "Creating your account..." : "Create account"}
              <span>↗</span>
            </button>
          </form>

          <p className="auth-switch">
            Already a member? <Link href="/login">Sign in</Link>
          </p>

          <div className="auth-security">
            <span>◇</span> Your information is protected and kept private
          </div>
        </div>
      </section>
    </main>
  );
}
