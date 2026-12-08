"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

type Report = { id: string; reason: string; details: string | null; createdAt: string; status: string; reporter: { name: string; email: string }; targetUser: { name: string } | null; auction: { id: string; title: string; status: string } | null };
type Alert = { id: string; severity: string; ruleCode: string; explanation: string; createdAt: string; auction: { id: string; title: string; status: string }; targetUser: { name: string } | null };

export default function AdminModerationPage() {
  const { user, loading, accessToken } = useAuth();
  const [reports, setReports] = useState<Report[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      const result = await apiRequest<{ reports: Report[]; alerts: Alert[] }>("/reports/admin/queue", {}, accessToken);
      setReports(result.reports); setAlerts(result.alerts); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load moderation queue."); }
  }, [accessToken]);
  useEffect(() => {
    let active = true;
    if (user?.role === "ADMIN") void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [user, load]);

  async function updateReport(report: Report, status: "UNDER_REVIEW" | "RESOLVED" | "DISMISSED") {
    const resolutionNote = window.prompt("Add a note for the moderation record:");
    if (!resolutionNote || resolutionNote.trim().length < 3) return;
    setBusy(report.id); setError("");
    try {
      await apiRequest(`/reports/admin/reports/${report.id}`, { method: "PATCH", body: JSON.stringify({ status, resolutionNote: resolutionNote.trim() }) }, accessToken || undefined);
      setNotice(`Report ${status.toLowerCase().replace("_", " ")}.`); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update report."); }
    finally { setBusy(""); }
  }

  async function resolveAlert(alert: Alert) {
    if (!window.confirm("Mark this fraud alert reviewed? The activity will be recorded.")) return;
    setBusy(alert.id); setError("");
    try {
      await apiRequest(`/reports/admin/alerts/${alert.id}/resolve`, { method: "PATCH", body: JSON.stringify({}) }, accessToken || undefined);
      setNotice("Fraud alert reviewed."); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not resolve alert."); }
    finally { setBusy(""); }
  }

  if (loading) return <main className="admin-module">Loading moderation queue...</main>;
  if (!user || user.role !== "ADMIN") return <main className="admin-module">Access denied.</main>;
  return <main className="admin-module">
    <div className="admin-module-header"><div><div className="admin-eyebrow">BIDSPHERE CONTROL ROOM</div><h1>Reports and fraud review</h1><p>Resolve review items before approving listings with open concerns.</p></div><Link className="admin-back-link" href="/dashboard/admin">← Admin dashboard</Link></div>
    {error && <p className="admin-error" role="alert">{error}</p>}{notice && <p className="admin-success" role="status">{notice}</p>}
    <section className="admin-module-panel"><div className="admin-panel-heading"><h2>Open fraud alerts</h2><span>{alerts.length}</span></div>
      {alerts.length === 0 ? <p className="admin-empty">No open fraud alerts.</p> : alerts.map((alert) => <article className="admin-report-card" key={alert.id}><span>{alert.severity} · {alert.ruleCode}</span><h3><Link href={`/auctions/${alert.auction.id}`}>{alert.auction.title}</Link></h3><p>{alert.explanation}</p><small>{alert.targetUser?.name || "Unknown account"} · {new Date(alert.createdAt).toLocaleString("en-IN")}</small><button disabled={busy === alert.id} onClick={() => void resolveAlert(alert)}>{busy === alert.id ? "Saving..." : "Mark reviewed"}</button></article>)}
    </section>
    <section className="admin-module-panel"><div className="admin-panel-heading"><h2>Listing reports</h2><span>{reports.length}</span></div>
      {reports.length === 0 ? <p className="admin-empty">No reports waiting for review.</p> : reports.map((report) => <article className="admin-report-card" key={report.id}><span>{report.status} · {report.reason}</span><h3>{report.auction?.title || "Account report"}</h3><p>{report.details || "No additional details."}</p><small>Filed by {report.reporter.name} ({report.reporter.email}) · {new Date(report.createdAt).toLocaleString("en-IN")}</small><div className="admin-category-actions"><button disabled={!!busy} onClick={() => void updateReport(report, "UNDER_REVIEW")}>Mark under review</button><button disabled={!!busy} onClick={() => void updateReport(report, "RESOLVED")}>Resolve</button><button disabled={!!busy} onClick={() => void updateReport(report, "DISMISSED")}>Dismiss</button></div></article>)}
    </section>
  </main>;
}
