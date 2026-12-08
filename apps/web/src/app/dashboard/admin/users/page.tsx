"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/api";

type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  isVerified: boolean;
  isSuspended: boolean;
  createdAt: string;
  _count: {
    auctions: number;
    bids: number;
    ordersAsBuyer: number;
  };
};

type UserResponse = {
  success: boolean;
  users: AdminUser[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export default function AdminUsersPage() {
  const { user, accessToken, loading } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadUsers = useCallback(async () => {
    if (!accessToken) return;
    setBusy(true);
    setError("");

    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20"
      });
      if (search.trim()) params.set("search", search.trim());
      if (role) params.set("role", role);
      if (status) params.set("status", status);

      const data = await apiRequest<UserResponse>(
        `/admin-management/users?${params.toString()}`,
        {},
        accessToken
      );

      setUsers(data.users);
      setTotal(data.pagination.total);
      setTotalPages(data.pagination.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load users.");
    } finally {
      setBusy(false);
    }
  }, [accessToken, page, search, role, status]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void loadUsers(); });
    return () => { active = false; };
  }, [loadUsers]);

  async function changeStatus(target: AdminUser) {
    const next = !target.isSuspended;
    const confirmed = window.confirm(
      next
        ? `Suspend ${target.name}? Their active refresh sessions will be revoked.`
        : `Reactivate ${target.name}'s account?`
    );
    if (!confirmed || !accessToken) return;

    setBusyId(target.id);
    setError("");
    setNotice("");

    try {
      const result = await apiRequest<{ message: string }>(
        `/admin-management/users/${target.id}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({ suspended: next })
        },
        accessToken
      );
      setNotice(result.message);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update account.");
    } finally {
      setBusyId("");
    }
  }

  if (loading) return <main className="admin-module"><p>Loading administrator session...</p></main>;
  if (!user || user.role !== "ADMIN") {
    return <main className="admin-module"><h1>Access denied</h1><Link href="/dashboard">Return to dashboard</Link></main>;
  }

  return (
    <main className="admin-module">
      <header className="admin-module-header">
        <div>
          <p className="admin-eyebrow">BIDSPHERE / ADMINISTRATION</p>
          <h1>User management</h1>
          <p>Search accounts, review activity and manage account access.</p>
        </div>
        <Link className="admin-back-link" href="/dashboard/admin">← Admin centre</Link>
      </header>

      <section className="admin-module-toolbar">
        <input
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }}
          placeholder="Search by name or email"
          aria-label="Search users"
        />
        <select value={role} onChange={e => { setRole(e.target.value); setPage(1); }}>
          <option value="">All roles</option>
          <option value="BUYER">Buyer</option>
          <option value="SELLER">Seller</option>
          <option value="ADMIN">Admin</option>
        </select>
        <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All account statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
        <button type="button" onClick={loadUsers}>Refresh</button>
      </section>

      {error && <p className="admin-message admin-error">{error}</p>}
      {notice && <p className="admin-message admin-success">{notice}</p>}

      <section className="admin-module-panel">
        <div className="admin-panel-heading">
          <div><h2>Platform accounts</h2><p>{total} accounts found</p></div>
          <span>{busy ? "Updating…" : `Page ${page} of ${totalPages}`}</span>
        </div>

        <div className="admin-table-wrap">
          <table className="admin-users-table">
            <thead>
              <tr>
                <th>User</th><th>Role</th><th>Status</th><th>Auctions</th><th>Bids</th><th>Joined</th><th>Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map(item => (
                <tr key={item.id}>
                  <td><strong>{item.name}</strong><small>{item.email}</small></td>
                  <td><span className="admin-role">{item.role}</span></td>
                  <td><span className={item.isSuspended ? "admin-status suspended" : "admin-status active"}>{item.isSuspended ? "Suspended" : "Active"}</span></td>
                  <td>{item._count.auctions}</td>
                  <td>{item._count.bids}</td>
                  <td>{new Date(item.createdAt).toLocaleDateString()}</td>
                  <td>
                    {item.role === "ADMIN" ? <span className="admin-protected">Protected</span> : (
                      <button
                        className={item.isSuspended ? "admin-action reactivate" : "admin-action suspend"}
                        disabled={busyId === item.id}
                        onClick={() => changeStatus(item)}
                      >
                        {busyId === item.id ? "Saving…" : item.isSuspended ? "Reactivate" : "Suspend"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!users.length && <tr><td colSpan={7} className="admin-empty">{busy ? "Loading accounts…" : "No matching accounts found."}</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="admin-pagination">
          <button disabled={page <= 1 || busy} onClick={() => setPage(p => p - 1)}>Previous</button>
          <span>{page} / {totalPages}</span>
          <button disabled={page >= totalPages || busy} onClick={() => setPage(p => p + 1)}>Next</button>
        </div>
      </section>
    </main>
  );
}
